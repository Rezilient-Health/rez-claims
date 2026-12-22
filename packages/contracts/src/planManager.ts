import { z } from 'zod';
import { PlanReason, PlanReference, PlanStep, PolicyAbsence, WrittenReply, writtenSummary } from './planRule.js';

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
      z.object({ status: z.enum(['Group conflict', 'Claim type conflict', 'Missing route', 'Competing routes']) }),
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
      }),
    ])
    .optional(),
  status: z.string(),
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
  candidate: id.optional(),
  linked: id.optional(),
  canLink: z.boolean(),
  draftBase: z.int().nonnegative().optional(),
  linkedStatus: z.enum(['Pending approval', 'Approved for comparison']).optional(),
});
export type PlanFinding = z.infer<typeof PlanFinding>;
export const PlanImpactRow = z.object({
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
  sources: z.array(z.object({ event: id, claim: id.nullable(), written: WrittenReply })).optional(),
  target: id,
  version: z.int(),
  line: PlanLine,
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  rows: z.array(PlanImpactRow),
  conflicts: z.array(z.string()),
});
export type PlanImpact = z.infer<typeof PlanImpact>;
export const PlanDecisionEvidence = z.object({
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
});
export type PlanDecisionEvidence = z.infer<typeof PlanDecisionEvidence>;

// Export the recorded comparison, never a reconstruction using today's enrollment.
export function planDecisionCsv(evidence: PlanDecisionEvidence) {
  const { decision, impact, rechecks, auditId, employeeId } = PlanDecisionEvidence.parse(evidence);
  if (
    decision.request !== impact.target ||
    decision.version !== impact.version ||
    !['publish', 'reject'].includes(decision.action)
  )
    throw Error('DECISION_MISMATCH');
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
      ?.map((s) => [s.event, s.claim ?? 'Plan', writtenSummary(s.written)].join(' · '))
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
        rechecks.find(
          (r) => r.claim === row?.claim && r.revision === row.revision && r.lineNo === row.lineNo,
        )?.finding,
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
      reason: PlanReason.optional(),
      reference: PlanReference.optional(),
      written: WrittenReply.optional(),
      absence: PolicyAbsence.optional(),
    }),
  ),
  verified: z.array(
    z.object({
      event: id,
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
      recordedCents: z.int().nullable(),
      linked: z.boolean(),
      digest: z.string(),
    }),
  ),
});
export type ClaimPlanHistory = z.infer<typeof ClaimPlanHistory>;
