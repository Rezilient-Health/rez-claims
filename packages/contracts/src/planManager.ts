import { z } from 'zod';
import { ClarificationRequest, PlanReason, PlanReference, PlanStep, PolicyAbsence, WrittenReply, writtenSummary } from './planRule.js';

const scope = z.string().regex(/^SYN-[A-Z0-9][A-Z0-9-]{0,30}$/);
const id = z.uuid();
export const PlanLine = z.strictObject({
  group: scope,
  service: z.string().regex(/^[A-Z0-9-]{1,24}$/),
  reference: PlanReference,
});
export type PlanLine = z.infer<typeof PlanLine>;
export const PlanCorrection = z.enum(['SOURCE', 'DATES', 'PROVISION']);
export const correctionLabels = {
  SOURCE: 'Verify the written source and reference',
  DATES: 'Correct the effective dates',
  PROVISION: 'Check the provision and document section',
} as const;
export const PlanChange = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('propose'),
    written: WrittenReply,
    confirmed: z.literal(true),
    line: PlanLine,
    base: z.int().nonnegative(),
  }),
  z.strictObject({
    action: z.literal('link'),
    group: scope,
    base: z.int().nonnegative(),
    confirmed: z.literal(true),
    claim: id,
    revision: z.int().nonnegative(),
    target: id.optional(),
  }),
  z.strictObject({
    action: z.literal('reject'),
    correction: PlanCorrection.optional(),
    target: id,
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    confirmed: z.literal(true),
  }),
  z.strictObject({
    action: z.literal('publish'),
    target: id,
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    confirmed: z.literal(true),
  }),
]);
export type PlanChange = z.infer<typeof PlanChange>;
export const PlanEvent = z.object({
  correction: PlanCorrection.nullish(),
  confirmed_base: z.int().nonnegative().nullish(),
  hasImpact: z.boolean().optional(),
  written: WrittenReply.nullish(),
  id,
  at: z.iso.datetime(),
  actor: z.enum(['admin', 'sandbox', 'reviewer', 'benefits']),
  action: z.enum(['propose', 'link', 'publish', 'reject']),
  request: id,
  version: z.int().positive(),
  line: PlanLine,
  claim: id.nullable(),
  batch: id.nullable(),
  revision: z.int().nonnegative().nullable(),
});
export type PlanEvent = z.infer<typeof PlanEvent>;
export const PlanLibrary = z.object({
  comparisonReviewer: z.boolean().optional(),
  events: z.array(PlanEvent),
  scopes: z.array(z.object({ group: scope, plan: scope })),
});
export type PlanLibrary = z.infer<typeof PlanLibrary>;
export function samePlan(a: PlanLine, b: PlanLine) {
  return a.group === b.group && a.reference.plan === b.reference.plan && a.service === b.service;
}
export function planRequests(events: PlanEvent[]) {
  return events
    .filter((e) => e.action === 'propose')
    .map((e) => {
      const history = events.filter((r) => r.request === e.id);
      const decision = history.find((r) => r.action === 'publish' || r.action === 'reject');
      return { ...e, decision, links: history.filter((r) => r.claim) };
    });
}
export function pendingCorrection(
  previous: ReturnType<typeof planRequests>,
  line: PlanLine | undefined,
  written: PlanEvent['written'],
) {
  const last = Math.max(0, ...previous.map((r) => r.version));
  const latest = previous.find((r) => r.version === last);
  return latest?.decision?.correction &&
    JSON.stringify(latest.line) === JSON.stringify(line) &&
    JSON.stringify(latest.written) === JSON.stringify(written)
    ? latest.decision.correction
    : undefined;
}
export const PlanFinding = z.object({
  correction: PlanCorrection.optional(),
  routing: z
    .union([
      z.object({ status: z.enum(['Group conflict', 'Claim type conflict', 'Missing route']) }),
      z.object({
        status: z.literal('Competing routes'),
        candidates: z.array(z.object({
          system: scope,
          location: scope,
          schedule: scope,
          start: z.iso.date(),
          end: z.iso.date(),
        })).min(2),
      }),
      z.object({
        status: z.enum([
          'Missing schedule',
          'Unsigned schedule',
          'Outside effective dates',
          'Signed schedule',
        ]),
        system: scope,
        location: scope,
        contract: scope,
        schedule: scope,
        effectiveFrom: z.iso.date().optional(),
        effectiveThrough: z.iso.date().optional(),
      }),
    ])
    .optional(),
  status: z.string(),
  publicationMismatch: z.literal(true).optional(),
  conflicts: z.array(z.strictObject({
    revision: z.int().positive(),
    kind: PlanReference.shape.kind,
    section: PlanReference.shape.section,
    document: PlanReference.shape.version,
    start: z.iso.date(),
    end: z.iso.date(),
  })).min(2).optional(),
  group: scope.optional(),
  plan: scope.optional(),
  request: id.optional(),
  version: z.int().positive().optional(),
  reference: PlanReference.optional(),
  claim: id,
  revision: z.int(),
  service: z.string(),
  date: z.iso.date(),
  asOf: z.iso.datetime(),
  pending: z.object({
    version: z.int().positive(),
    reference: PlanReference,
    matches: z.boolean(),
  }).optional(),
  candidate: id.optional(),
  linked: id.optional(),
  canLink: z.boolean(),
  linkBase: z.int().nonnegative().optional(),
  draftBase: z.int().nonnegative().optional(),
  linkedVersion: z.int().positive().optional(),
  linkedStatus: z.enum(['Pending approval', 'Approved for comparison', 'Historical comparison']).optional(),
});
export type PlanFinding = z.infer<typeof PlanFinding>;
export const PlanImpactRow = z.object({
  // Historical snapshots predate service evidence binding.
  enrollmentDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  pricingDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  serviceDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  claim: id,
  batch: id,
  revision: z.int(),
  linked: z.boolean(),
  lineNo: z.int().optional(),
  date: z.iso.date().nullable(),
  service: z.string().nullable(),
  group: scope.optional(),
  plan: scope.optional(),
  enrollment: z.string().optional(),
  current: PlanReference.optional(),
  currentVersion: z.int().optional(),
  status: z.enum(['held', 'historical', 'other', 'excluded', 'unresolved']),
  reason: z.string(),
  payableCents: z.int().nullable(),
  // Absent on legacy decisions. Never rebuild their projections from current policy.
  comparison: z
    .object({
      afterCents: z.int().nonnegative().nullable(),
      payment: z.string(),
      // Earlier reviews captured only the original payment state.
      financial: z.object({
        claim: z.string(),
        remit: z.string(),
        returned: z.boolean(),
      }).optional(),
      nextCheck: z.string(),
    })
    .optional(),
});
export type PlanImpactRow = z.infer<typeof PlanImpactRow>;
export const PlanImpact = z.object({
  sources: z.array(z.object({ event: id, claim: id.nullable(), confirmedBase: z.int().nonnegative().optional(), written: WrittenReply })).optional(),
  target: id,
  version: z.int(),
  line: PlanLine,
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  rows: z.array(PlanImpactRow),
  conflicts: z.array(z.string()),
});
export type PlanImpact = z.infer<typeof PlanImpact>;
// Decision access belongs to the current session, never to the historical snapshot.
export const PlanPreview = PlanImpact.extend({
  decisionAccess: z.enum(['eligible','contributor','session','unverified']),
});
export type PlanPreview = z.infer<typeof PlanPreview>;
function recheckKey(row: { claim: string; revision: number; lineNo: number }) {
  return [row.claim, row.revision, row.lineNo].join('/');
}

// Use the same publication boundary in claim history, current holds and export.
export function matchesDecision(decision: Pick<PlanEvent,'request'|'version'|'line'|'action'>, impact: PlanImpact) {
  return decision.request === impact.target && decision.version === impact.version &&
    JSON.stringify(decision.line) === JSON.stringify(impact.line) &&
    (decision.action === 'reject' || (decision.action === 'publish' && !impact.conflicts.length));
}

export const PlanDecisionEvidence = z
  .object({
    decision: PlanEvent,
    auditId: id,
    employeeId: id.nullable(),
    impact: PlanImpact,
    rechecks: z.array(
      z.object({
        claim: id,
        revision: z.int(),
        lineNo: z.int(),
        finding: z.enum(['BUNDLE', 'EXCLUSION', 'COST_SHARE']),
      }),
    ),
  })
  .refine(({ decision, impact, rechecks }) => {
    if (!matchesDecision(decision, impact)) return false;
    if (decision.action === 'reject') return rechecks.length === 0;
    const expected = new Set<string>();
    for (const row of impact.rows) {
      if (row.status !== 'held') continue;
      if (
        !row.lineNo ||
        row.lineNo < 1 ||
        row.service !== impact.line.service ||
        row.group !== impact.line.group ||
        row.plan !== impact.line.reference.plan ||
        !row.date ||
        row.date < impact.line.reference.start ||
        row.date > impact.line.reference.end ||
        (row.comparison && row.comparison.payment !== 'NONE') ||
        (row.comparison?.financial &&
          (row.comparison.financial.returned ||
            row.comparison.financial.claim !== 'HELD' ||
            row.comparison.financial.remit !== 'NONE'))
      )
        return false;
      const key = recheckKey({ ...row, lineNo: row.lineNo });
      if (expected.has(key)) return false;
      expected.add(key);
    }
    return (
      rechecks.every(
        (r) => r.finding === impact.line.reference.kind && expected.delete(recheckKey(r)),
      ) && expected.size === 0
    );
  }, 'Decision and held service findings do not match the reviewed impact.');
export type PlanDecisionEvidence = z.infer<typeof PlanDecisionEvidence>;

// Export the recorded comparison, never a reconstruction using today's enrollment.
export function planDecisionCsv(evidence: PlanDecisionEvidence) {
  const { decision, impact, rechecks, auditId, employeeId } = PlanDecisionEvidence.parse(evidence);
  const findings = new Map(rechecks.map((r) => [recheckKey(r), r.finding]));
  const quote = (value: unknown) => {
    const raw = String(value ?? '');
    return '"' + (/^\s*[+=@-]/.test(raw) ? "'" : '') + raw.replaceAll('"', '""') + '"';
  };
  const common = [
    auditId,
    decision.id,
    decision.request,
    decision.at,
    decision.actor,
    employeeId ?? 'unsigned sandbox',
    decision.correction ? 'request_changes' : decision.action,
    decision.correction,
    decision.version,
    impact.digest,
    impact.line.group,
    impact.line.service,
    impact.line.reference.plan,
    impact.line.reference.section,
    impact.line.reference.version,
    impact.line.reference.kind,
    impact.line.reference.start,
    impact.line.reference.end,
    impact.conflicts.join(' | '),
    impact.sources
      ?.map((s) => [s.event, s.claim ?? 'Plan', writtenSummary(s.written),
        ...(s.confirmedBase === undefined ? [] : ['Shared request confirmed against v'+s.confirmedBase])].join(' · '))
      .join(' | '),
  ];
  const rows = impact.rows.length ? impact.rows : [null];
  return (
    [
      [
        'audit_id',
        'decision_id',
        'request_id',
        'decided_utc',
        'role',
        'employee',
        'decision',
        'correction_requested',
        'revision',
        'confirmed_impact_digest',
        'group',
        'service',
        'plan',
        'section',
        'source_version',
        'proposed_rule',
        'effective_from',
        'effective_to',
        'conflicts',
        'written_sources',
        'claim_id',
        'claim_revision',
        'line',
        'service_date',
        'linked',
        'status',
        'reason',
        'prior_version',
        'prior_rule',
        'recorded_payable_cents',
        'after_comparison_cents',
        'payment_state',
        'next_check',
        'recheck',
        'claim_state',
        'remittance_state',
        'bank_return_recorded',
      ],
      ...rows.map((row) => [
        ...common,
        row?.claim,
        row?.revision,
        row?.lineNo,
        row?.date,
        row?.linked,
        row?.status,
        row?.reason,
        row?.currentVersion,
        row?.current?.kind,
        row?.payableCents,
        row?.comparison?.afterCents,
        row?.comparison?.payment,
        row?.comparison?.nextCheck,
        row?.status === 'held' && row.lineNo
          ? findings.get(recheckKey({ ...row, lineNo: row.lineNo }))
          : undefined,
        row?.comparison?.financial?.claim,
        row?.comparison?.financial?.remit,
        row?.comparison?.financial?.returned,
      ]),
    ]
      .map((row) => row.map(quote).join(','))
      .join('\r\n') + '\r\n'
  );
}

// Read-only routing of reviewed comparisons. Decisions still use the claim workflow.
export const PlanReassessments = z.array(
  z.object({
    claim: id,
    batch: id,
    revision: z.int(),
    lineNo: z.int(),
    version: z.int().positive(),
    date: z.iso.date(),
    service: z.string(),
    current: PlanReference,
    previous: PlanReference.optional(),
    team: z.enum(['Claims Review', 'Benefits', 'Pricing']),
    otherHolds: z.boolean(),
    nextCheck: z.string().optional(),
  }),
);
export type PlanReassessments = z.infer<typeof PlanReassessments>;

export const ClaimPlanHistory = z.object({
  claim: id,
  correspondence: z.array(
    z.object({
      event: id,
      revision: z.int().positive(),
      at: z.iso.datetime(),
      team: z.enum(['BENEFITS', 'REVIEWER']),
      step: PlanStep,
      ruleId: id.optional(),
      reason: PlanReason.optional(),
      clarification: ClarificationRequest.optional(),
      reference: PlanReference.optional(),
      written: WrittenReply.optional(),
      absence: PolicyAbsence.optional(),
    }),
  ),
  verified: z.array(
    z.object({
      event: id,
      publication: z.object({
        request: id,
        decision: id,
        version: z.int().positive(),
        at: z.iso.datetime(),
      }).optional(),
      revision: z.int(),
      at: z.iso.datetime(),
      reference: PlanReference,
      written: WrittenReply.optional(),
    }),
  ),
  comparisons: z.array(
    z.object({
      decision: id,
      request: id,
      at: z.iso.datetime(),
      revision: z.int(),
      lineNo: z.int(),
      version: z.int(),
      date: z.iso.date(),
      service: z.string(),
      reference: PlanReference,
      prior: PlanReference.optional(),
      priorVersion: z.int().positive().optional(),
      reviewedEnrollment: z.object({group:scope, period:z.string(), bound:z.boolean()}).optional(),
      proposalSource: WrittenReply.optional(),
      nextCheck: z.string().optional(),
      recordedCents: z.int().nullable(),
      linked: z.boolean(),
      digest: z.string(),
    }),
  ),
});
export type ClaimPlanHistory = z.infer<typeof ClaimPlanHistory>;
