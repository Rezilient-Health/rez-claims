import { RosterWork } from './rosterReply.js';
import { beyondRoster } from './investigation.js';
import { PlanStep, SupportStep } from './planRule.js';
import { EmployerGroupName, employerChanges } from './employers.js';
import { Connections, initialRoutes } from './connections.js';
import { z } from 'zod';
import { LedgerGap, ExchangeReferral, serviceWorkKinds, PriorComparison, ComparisonStatus, ReplayIssue, ResponseProblem, ArchivedReply, PatientLinkProblem, ReferenceIssue, CoverageLabel, scenarios, type LocalRuns } from './localRun.js';
export const Operator = z.enum([
  'sandbox',
  'reviewer',
  'pricing',
  'benefits',
  'finance',
  'admin',
  'observer',
]);
export type Operator = z.infer<typeof Operator>;
// A stale-screen guard only. Authorization always comes from the verified session.
export function commandWorkspace(role: Operator, key?: string) {
  return role + ':' + (key ?? 'local');
}
export const ManagedEmployee = z.strictObject({
  role: Operator.exclude(['sandbox']),
  expiresAt: z.int().positive(),
  workspaceKey: z.uuidv4(),
});
export type ManagedEmployee = z.infer<typeof ManagedEmployee>;
export const VerifiedEmployee = ManagedEmployee.extend({ employeeId: z.uuidv4() });
export type VerifiedEmployee = z.infer<typeof VerifiedEmployee>;
export type EmployeeAudit = Pick<VerifiedEmployee, 'employeeId' | 'role'>;
export function ownsEscalation(role: Operator, owner: string | null) {
  return (
    (owner === 'PRICING' || owner === 'BENEFITS') &&
    (role === 'sandbox' || role === owner.toLowerCase())
  );
}
export function allowed(role: Operator, action: string) {
  if (action === 'review_payout' || action === 'flag_audit') return role === 'finance';
  if (role === 'pricing' || role === 'benefits') return action === 'review_update' || action === 'investigation_step';
  const permission = ['approve', 'resolve', 'review_update', 'investigation_step', 'propose_line'].includes(action)
    ? 'reviewer'
    : [
          'reserve',
          'initiate',
          'settle',
          'reconcile',
          'replenish',
          'group',
          'select_payments',
          'release_payments',
          'return_payment',
          'review_return',
        ].includes(action)
      ? 'finance'
      : [
            'start',
            'retry',
            'acknowledge',
            'review_rejection',
            'review_services',
            'refer_exchange',
            'retry_exchange',
            'reference',
            'register_employer',
            'add_route',
            'add_coverage',
            'configure',
            'schedule',
            'access',
          ].includes(action)
        ? 'admin'
        : null;
  return !!permission && (role === 'sandbox' || role === permission);
}
const baseSettings = z.strictObject({
  partner: z.string().regex(/^SYN-[A-Z0-9-]{1,20}$/),
  environment: z.enum(['local', 'test-preview']),
  interval: z.int().min(5).max(300),
  trigger: z.enum(['INITIATION', 'SETTLEMENT']),
  empty: z.boolean(),
});
const legacySettings = baseSettings.extend({
  inbound: z.string().regex(/^rez-claims-demo\/[a-z0-9_-]+\/inbound\/$/),
  outbound: z.string().regex(/^rez-claims-demo\/[a-z0-9_-]+\/outbound\/$/),
  archive: z.string().regex(/^rez-claims-demo\/[a-z0-9_-]+\/raw\/$/),
});
export const Settings = z.union([
  baseSettings.extend({ connections: Connections }),
  legacySettings.transform(({ inbound, outbound, archive, ...profile }) => ({
    ...profile,
    connections: initialRoutes({ inbound, outbound, archive }),
  })),
]);
export const defaults = Settings.parse({
  partner: 'SYN-TEST',
  environment: 'local',
  inbound: 'rez-claims-demo/exchange/inbound/',
  outbound: 'rez-claims-demo/exchange/outbound/',
  archive: 'rez-claims-demo/archive/raw/',
  interval: 15,
  trigger: 'INITIATION',
  empty: false,
});
export const OpsCommand = z.discriminatedUnion('action', [
  ...employerChanges,
  z.strictObject({
    action: z.literal('schedule'),
    revision: z.int().nonnegative(),
    minutes: z.int().min(1).max(1440),
    remaining: z.int().min(0).max(10),
  }),
  z.strictObject({
    action: z.literal('configure'),
    version: z.int().nonnegative(),
    settings: Settings,
  }),
  z.strictObject({
    action: z.literal('access'),
    batch: z.uuid(),
    role: z.enum(['reviewer', 'payment_approver']),
    revoked: z.boolean(),
  }),
  z.strictObject({
    action: z.literal('select_payments'),
    batch:z.uuid(), total:z.int().positive(), confirmed:z.literal(true),
    connector:z.union([z.enum(['local','loopback-claims-bank']), z.uuidv4()]),
    routeRevision:z.int().positive().optional(), currency:z.literal('USD'),
    employer:z.string().min(1),payer:z.string().min(1),limitCents:z.int().positive(),
    items:z.array(z.strictObject({id:z.uuid(),version:z.int().nonnegative(),amount:z.int().positive(),
      payee:z.string().min(1),destination:z.string().min(1),approvalRevision:z.int().positive()})).min(1).max(14)
  }),
  z.strictObject({
    action:z.literal('release_payments'), batch:z.uuid(), trace:z.uuid(), total:z.int().positive(),confirmed:z.literal(true)
  }),
  z.strictObject({
    action: z.literal('group'),
    reportShortfall: z.literal(true).optional(),
    batch: z.uuid(),
    total: z.int().positive(),
    items: z
      .array(z.strictObject({ id: z.uuid(), version: z.int().nonnegative() }))
      .min(1)
      .max(14),
  }),
  z.strictObject({
    action: z.literal('review_services'),
    id: z.uuid(),
    version: z.int().nonnegative(),
    evidenceKey: z.string().regex(/^[0-9a-f]{64}$/),
    confirmed: z.literal(true),
  }),
  z.strictObject({
    action: z.literal('review_rejection'),
    id: z.uuid(),
    version: z.int().nonnegative(),
    documentId: z.uuid(),
    digest: z.string().regex(/^[0-9a-f]{64}$/),
    response: z.enum(['TA1_REJECTED', '999_REJECTED']),
  }),
  z.strictObject({
    action: z.literal('review_return'),
    id: z.uuid(),
    version: z.int().nonnegative(),
    settlementReference: z.uuid(),
    returnReference: z.uuid(),
    amount: z.int().positive(),
  }),
  z.strictObject({
    action: z.literal('return_payment'),
    id: z.uuid(),
    version: z.int().nonnegative(),
    reference: z.uuid(),
  }),
]);
export type OpsCommand = z.infer<typeof OpsCommand>;
export const ReplayFinding = z.enum([
  'SOURCE', 'RECEIPT', 'ORIGINAL_VERSION', 'REPLAY_VERSION', 'START', 'OPERATOR',
]);
export type ReplayFinding = z.infer<typeof ReplayFinding>;

export const Overview = z.object({
  financeEmployers: z.array(z.object({
    id: z.string().regex(/^SYN-[A-Z0-9][A-Z0-9-]{0,30}$/),
    name: EmployerGroupName.optional(),
  })).optional(),
  transactions: z.array(z.object({
    id: z.uuid(), claim: z.uuid(), batch: z.uuid(), processedAt: z.iso.datetime(),
    kind: z.enum(['PAYMENT_RESERVED','PAYMENT_INITIATED','PAYMENT_SETTLED','PAYMENT_RETURNED']),
    adapter:z.string().nullable(), receipt:z.uuid().nullable(), schedule:z.uuid().nullable(), connection:z.uuid().nullable(), remittance:z.uuid().nullable(),
    cents: z.int().positive(), bankReference: z.uuid().nullable(), reconstructed: z.boolean(),
    gaps: z.array(LedgerGap).optional(),
    discrepancy: z.boolean(), attribution: z.enum(['route','historical-route','coverage','unknown','legacy']),
    organization: z.string().nullable(), groupId: z.string().nullable(),
    groupName: z.string().nullable(), payer: z.string().nullable(),
  })).optional(),
  processing: z
    .object({
      revision: z.int(),
      minutes: z.int(),
      remaining: z.int(),
      next: z.string().nullable(),
      heartbeat: z.string().nullable(),
      last: z.uuid().nullable(),
    })
    .optional(),
  role: Operator,
  version: z.int(),
  settings: Settings,
  runs: z.array(
    z.object({
      id: z.uuid(),
      at: z.string(),
      s3: z.boolean(),
      ready: z.boolean(),
      problem: z.string().nullable(),
      replay: z.uuid().nullable(),
      replayIssue: ReplayIssue.optional(),
      replayFindings: z.array(ReplayFinding).min(1).max(ReplayFinding.options.length)
        .refine((items) => new Set(items).size === items.length).optional(),
      revoked: z.array(z.string()),
    }).refine((run) => (!run.replayIssue || !run.replay) &&
      (!run.replayFindings || run.replayIssue === 'CONFLICT')),
  ),
  activity: z
    .array(z.object({ claim: z.uuid(), at: z.string(), action: z.string(), actor: z.string() }))
    .default([]),
  rows: z.array(
    z.object({
      id: z.uuid(),
      batch: z.uuid(),
      receipt: z.uuid(),
      version: z.int().nonnegative().optional(),
      scenario: z.enum(scenarios),
      at: z.string(),
      reference: z.string(),
      billed: z.int().nullable(),
      type: z.string().nullable(),
      member: z.string(),
      reportFacts: z.object({
        provider: z.string().regex(/^\d{10}$/),
        services: z.array(z.string()),
        firstService: z.iso.date(),
      }).optional(),
      coverageLabel: CoverageLabel.optional(),
      financeGroup: z.object({
        id: z.string().regex(/^SYN-[A-Z0-9][A-Z0-9-]{0,30}$/),
        name: EmployerGroupName.optional(),
      }).optional(),
      groupName: EmployerGroupName.optional(),
      owner: z.string().nullable(),
      escalated: z.boolean(),
      milestones: z.strictObject({
        initiated: z.iso.datetime().optional(),
        settled: z.iso.datetime().optional(),
        published: z.iso.datetime().optional(),
        responded: z.iso.datetime().optional(),
      }).optional(),
      approvedAt: z.string().nullable().optional(),
      escalatedAt: z.string().nullable().optional(),
      reviewStartedAt: z.iso.datetime().optional(),
      estimatedReviewStart: z.literal(true).optional(),
      reviewerReturnedAt: z.iso.datetime().nullish(),
      teamSince: z.string().nullable().optional(),
      claim: z.string(),
      payment: z.string(),
      remit: z.string(),
      referenceIssues: z.array(ReferenceIssue).optional(),
      patientLinkProblems: z.array(PatientLinkProblem).min(1).optional(),
      reservationIssue: z.boolean().optional(),
      missingBatchApproval: z.literal(true).optional(),
      missingPaymentActor: z.literal(true).optional(),
      submissionIssue: z.boolean().optional(),
      allowanceMismatch: z.boolean().optional(),
      supportStep: SupportStep.optional(),
      planStep: PlanStep.optional(),
      rosterWork: RosterWork.optional(),
      reassessmentPending: z.boolean().optional(),
      comparisonIssue: z.boolean().optional(),
      approvalAuditIssue: z.boolean().optional(),
      duplicateOf: z.uuid().optional(),
      exchangeReferrals: z.array(ExchangeReferral).optional(),
      auditReferredAt: z.iso.datetime().optional(),
      ledgerIssue: z.boolean().optional(),
      ledgerWait: z.boolean().optional(),
      bankIssue: z.boolean().optional(),
      responseIssue: z.boolean().optional(),
      responseProblem: ResponseProblem.optional(),
      serviceWork: z.enum(serviceWorkKinds).optional(),
      missingAcceptance: z.literal(true).optional(),
      pendingReply: ArchivedReply.optional(),
      acknowledgmentIssue: z.boolean().optional(),
      reasons: z.array(z.string()),
      amount: z.int().nullable(),
      bank: z.array(z.string()),
      detachedReferences: z.array(z.uuid()).optional(),
      payoutReviewed: z.boolean().optional(),
      unmatchedReference: z.uuid().optional(),
      dispatchReference: z.uuid().optional(),
      dispatchOutcome: z.enum(['PENDING', 'ACCEPTED', 'REJECTED']).optional(),
      returnReference: z.uuid().nullish(),
      rejectionReviewed: z.boolean().optional(),
      returned: z.boolean(),
      docs: z.array(
        z.object({
          id: z.uuid(),
          kind: z.string(),
          state: z.string(),
          requested: z.boolean().optional(),
        }),
      ),
    }),
  ),
});
export type Overview = z.infer<typeof Overview>;
export type CaseRow = Overview['rows'][number];
type ReferenceFields = Pick<CaseRow, 'bank' | 'detachedReferences' | 'returnReference' | 'dispatchReference' | 'unmatchedReference'>;
export function postedReferences(row: ReferenceFields) {
  const used = row.returnReference ? [...row.bank, row.returnReference] : row.bank;
  return row.detachedReferences ? [...new Set([...used, ...row.detachedReferences])] : used;
}
export function bankReferences(row: ReferenceFields) {
  const references = new Set(postedReferences(row));
  if (row.dispatchReference) references.add(row.dispatchReference);
  if (row.unmatchedReference) references.add(row.unmatchedReference);
  return [...references];
}
// A dispatch and its settlement may share a reference on one claim.
// Keep the first conflicting reference for each affected claim for Finance review.
export function bankReferenceConflicts(rows: readonly (ReferenceFields & { id: string })[]) {
  const owners = new Map<string, string>();
  const conflicts = new Map<string, string>();
  for (const row of rows) {
    for (const value of bankReferences(row)) {
      const reference = value.toLowerCase();
      const owner = owners.get(reference);
      if (!owner) owners.set(reference, row.id);
      else if (owner !== row.id) {
        if (!conflicts.has(owner)) conflicts.set(owner, reference);
        if (!conflicts.has(row.id)) conflicts.set(row.id, reference);
      }
    }
  }
  return conflicts;
}
export function exception(c: CaseRow) {
  if (c.dispatchOutcome === 'PENDING') return 'BANK_CONFIRMATION_PENDING';
  if (c.dispatchOutcome === 'REJECTED')
    return c.payoutReviewed ? 'BANK_PAYOUT_REVIEWED' : 'BANK_PAYOUT_REJECTED';
  if (c.returned) return 'Bank return';
  if (c.docs.some((d) => d.state === 'Failed')) return 'Delivery failed';
  if (c.remit === 'REJECTED') return 'Gateway rejected';
  if (c.escalated) return 'Escalated';
  if (c.payment === 'AWAITING_FUNDS') return 'Funding wait';
  if (c.payment === 'INITIATED' && c.bank.length) return 'Bank mismatch';
  return c.reasons.join(', ') || (['HELD', 'REJECTED'].includes(c.claim) ? c.claim : '');
}
const expected: Record<(typeof scenarios)[number], number | string> = {
  professional: 12500,
  facility: 40000,
  'multi-line': 15000,
  'multi-unit': 25000,
  modifier: 15000,
  unlisted: 'CODE_NOT_ON_SCHEDULE',
  'possible-duplicate': 'POTENTIAL_DUPLICATE',
  'unknown-provider': 'PROVIDER_NOT_ON_LIST',
  ineligible: 'NOT_ELIGIBLE_ON_DOS',
  'below-rate': 'BILLED_LESS_THAN_ALLOWED',
  'zero-pay': 'ZERO_PAY_REVIEW',
  'bad-isa': 'INVALID_ISA',
  'reused-control': 'REUSED_CONTROL',
  'exact-duplicate': 'EXACT_DUPLICATE',
};
// Compare evidence independently from the employee's approval and the bank outcome.
export function reviewEvidenceIssues(c: LocalRuns[number]['claims'][number]) {
  const issues: string[] = [];
  if (c.submissionIssue) issues.push('Check original 837');
  if (c.patientLinkProblems?.length) issues.push('Check patient link');
  if (c.comparisonIssue) issues.push('Verify prior comparison');
  if (c.reassessmentPending && c.claim !== 'HELD') issues.push('Complete reassessment');
  const lines = c.submission?.lines;
  if (lines && (lines.some(l => l.lineNo < 1) ||
      new Set(lines.map(l => l.lineNo)).size !== lines.length))
    issues.push('Check service line numbers');
  if (c.review?.eligible && c.review.evidence?.some(beyondRoster))
    issues.push('Verify roster through service date');
  return issues;
}

export function assess(run: LocalRuns[number]) {
  return scenarios.map((scenario) => {
    const c = run.claims.find((c) => c.scenario === scenario);
    const target = expected[scenario];
    const rejected = ['bad-isa', 'reused-control', 'exact-duplicate'].includes(scenario);
    const recorded = (action: string) =>
      c?.events.some((e) => e.actor === 'worker' && e.action === action);
    const reviewed =
      c?.claim === 'REVIEW' ||
      (c?.claim === 'APPROVED' &&
        c.events.some((e) => e.action === 'APPROVE' && e.amount === c.review?.total));
    const resolved =
      scenario === 'possible-duplicate' &&
      reviewed &&
      c?.events.some(
        (e) =>
          e.action === 'RESOLVE' &&
          e.resolution === 'DISTINCT_SYNTHETIC_ENCOUNTER' &&
          e.evidence_ref === c.receipt,
      );
    const valid =
      typeof target === 'number'
        ? reviewed &&
          recorded('REVIEW_REQUIRED') &&
          c?.review?.eligible &&
          c.review.total === target
        : rejected
          ? c?.claim === 'REJECTED' && c.reasons.includes(target)
          : recorded('REVIEW_HELD') &&
            ((c?.claim === 'HELD' && c.reasons.includes(target)) || resolved);
    const kinds = ['bad-isa', 'reused-control'].includes(scenario) ? ['TA1'] : ['999', '277CA'];
    const docs = c?.documents.filter((d) => d.kind !== '835') ?? [];
    const badResponse = docs.some((d) => {
      const ack = d.acknowledgment;
      return (
        !kinds.includes(d.kind) ||
        d.failed ||
        !ack ||
        ack.kind !== d.kind ||
        ack.receipt !== c?.receipt ||
        ack.accepted !== (d.kind === '999' || !rejected) ||
        (ack.accepted ? ack.errors.length > 0 : !ack.errors.includes(String(target))) ||
        (d.sent && (!d.sentAt || !d.sha256 || !/^[a-f0-9]{64}$/.test(d.sha256)))
      );
    });
    const status = run.problem
      ? 'Failed'
      : !run.ready
        ? 'Pending'
        : !c ||
            !valid ||
            run.claims.filter((row) => row.scenario === scenario).length !== 1 ||
            !recorded(rejected ? 'INTAKE_REJECTED' : 'ACCEPTED_AND_QUEUED') ||
            c.approvalAuditIssue ||
            reviewEvidenceIssues(c).length ||
            c.acknowledgmentIssue ||
            c.referenceIssues?.length ||
            badResponse ||
            new Set(docs.map((d) => d.kind)).size !== docs.length
          ? 'Failed'
          : kinds.every((kind) => docs.some((d) => d.kind === kind && d.sent))
            ? 'Passed'
            : 'Pending';
    return { scenario, target, status, c };
  });
}

export const AuditFilter = z.strictObject({
  entity: z.literal('payment_connection').optional(),
  search: z.string().trim().max(80).default(''),
  cursor: z.uuid().optional(),
});
export type AuditFilter = z.infer<typeof AuditFilter>;
export const ReportReceipt = z.strictObject({
  report: z.string().min(1).max(240),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  recipient: z.string().min(1).max(80),
  purpose: z.string().min(1).max(100),
  scope: z.string().min(1).max(512),
  bytes: z.int().positive(),
});
export type ReportReceipt = z.infer<typeof ReportReceipt>;
export const AuditPage = z.object({
  rows: z.array(
    z.object({
      id: z.uuid(),
      entity: z.string(),
      entity_id: z.uuid(),
      actor: z.string(),
      employee_id: z.uuidv4().nullish(),
      employee_role: Operator.exclude(['sandbox']).nullish(),
      action: z.string(),
      report_receipt: ReportReceipt.nullish(),
      comparisonStatus: ComparisonStatus.optional(),
      comparison: PriorComparison.optional(),
      replay: z
        .strictObject({
          original: z.uuid(),
          replacement: z.uuid().nullable(),
          originalVersion: z.string().nullable(),
          replayVersion: z.string().nullable(),
        })
        .optional(),
      at: z.string(),
    }),
  ),
  next: z.uuid().nullable(),
});
export type AuditPage = z.infer<typeof AuditPage>;
// A conflicting bank record takes precedence over any apparent dispatch status.
// A reviewed rejection remains reserved until an approved disposition exists.
type BankPosition = Pick<
  CaseRow,
  | 'approvalAuditIssue'
  | 'reservationIssue'
  | 'bankIssue'
  | 'unmatchedReference'
  | 'dispatchOutcome'
  | 'payoutReviewed'
  | 'amount'
  | 'payment'
>;
export function bankHold(row: BankPosition) {
  if (row.unmatchedReference) return 'Missing local authorization';
  if (row.approvalAuditIssue) return 'Approval audit conflict';
  if (row.bankIssue) return 'Bank history conflict';
  if (row.dispatchOutcome === 'PENDING') return 'Awaiting bank confirmation';
  if (row.dispatchOutcome === 'REJECTED')
    return row.payoutReviewed ? 'Reviewed rejection' : 'Rejected instruction';
}
export function bankHoldSummary<T extends BankPosition>(rows: T[]) {
  const holds = rows.flatMap((row) => {
    const reason = bankHold(row);
    if (!reason) return [];
    const disputed = !!(
      row.reservationIssue ||
      row.bankIssue ||
      row.unmatchedReference ||
      row.payment !== 'RESERVED' ||
      !row.amount ||
      row.amount < 0
    );
    return [{ row, reason, disputed }];
  });
  const conflicts = holds.filter((h) => h.disputed).length;
  return {
    holds,
    conflicts,
    reserved: holds.reduce((sum, h) => (h.disputed ? sum : sum + (h.row.amount ?? 0)), 0),
  };
}

export function claimTotals(rows: CaseRow[]) {
  const approved = rows.filter((r) => r.claim === 'APPROVED');
  const sum = (items: CaseRow[], key: 'amount' | 'billed' = 'amount') =>
    items.reduce((n, r) => n + (r[key] ?? 0), 0);
  const paid = approved.filter((r) => ['SETTLED', 'RECONCILED'].includes(r.payment) && !r.returned);
  const priced = approved.filter((r) => r.billed !== null && r.amount !== null);
  const durations = approved.map(r => Date.parse(r.approvedAt ?? '') - Date.parse(r.at));
  return {
    received: rows.length,
    approved: approved.length,
    held: rows.filter((r) => r.claim === 'HELD').length,
    escalated: rows.filter((r) => r.escalated).length,
    billed: sum(rows, 'billed'),
    approvedCents: sum(approved),
    paid: sum(paid),
    outstanding: sum(approved) - sum(paid),
    returned: sum(approved.filter((r) => r.returned)),
    adjustment: sum(priced, 'billed') - sum(priced),
    averageMinutes: durations.length && durations.every(ms => Number.isFinite(ms) && ms >= 0)
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length / 60000)
      : null,
    repliesToConfirm: rows.filter((r) => r.remit === 'SENT' && r.pendingReply && !r.responseIssue).length,
    acknowledged: rows.filter((r) => r.remit === 'ACKNOWLEDGED').length,
  };
}
