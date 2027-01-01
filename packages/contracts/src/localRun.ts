import { SupportCheck, SupportRecord, supportSummary, supportStatus } from './planRule.js';
import { RosterRecord, RosterStep, rosterNotes } from "./rosterReply.js";
import { WrittenReply, writtenSummary, validPolicyAbsence, PolicyAbsence, absenceSummary, PlanReason, planReasons, PlanStep, PlanReference, PlanRecord, planSummary } from './planRule.js';
import { z } from 'zod';
// First failed verification step. No raw errors, document bodies or actor IDs.
export const ResponseProblem = z.enum([
  'DOCUMENT', 'SERVICE_AUDIT', 'REJECTION_REVIEW', 'IDENTITY', 'RESERVATION', 'PAYMENT', 'CONTENTS',
  'PUBLICATION', 'REQUEST', 'ARCHIVE', 'REPLY', 'REPLY_AUDIT', 'RECONCILIATION',
]);
export type ResponseProblem = z.infer<typeof ResponseProblem>;

// Only local source positions and known check names can cross the API boundary.
export const ServiceFinding = z.strictObject({
  position: z.int().positive(),
  checks: z.array(z.enum([
    'SERVICE', 'DATE', 'UNITS', 'MODIFIERS', 'BILLED', 'ADJUSTMENT', 'PAYMENT', 'PRICING', 'FORMAT',
  ])).min(1).max(9),
});
export type ServiceFinding = z.infer<typeof ServiceFinding>;

export const serviceWorkKinds = [
  'SERVICE_REVIEW_REQUIRED', 'SERVICE_CORRECTION_PENDING', 'SERVICE_AUDIT_REQUIRED',
] as const;
export type ServiceWork = (typeof serviceWorkKinds)[number];

export function serviceWork(c: {
  serviceReviewKey?: string | undefined;
  serviceReviewIssue?: boolean | undefined;
  serviceReviews?: { current: boolean }[] | undefined;
}): ServiceWork | undefined {
  if (c.serviceReviewIssue) return 'SERVICE_AUDIT_REQUIRED';
  if (!c.serviceReviewKey) return;
  return c.serviceReviews?.some(r => r.current) ? 'SERVICE_CORRECTION_PENDING' : 'SERVICE_REVIEW_REQUIRED';
}

export function remittanceTeam(problem?: ResponseProblem, missingAcceptance = false) {
  return !missingAcceptance &&
    (problem === 'RESERVATION' || problem === 'PAYMENT' || problem === 'RECONCILIATION')
    ? 'Finance' : 'Operations';
}

export const ArchivedReply = z.strictObject({
  receiptId: z.uuid(),
  documentId: z.uuid(),
  response: z.enum(['999_ACCEPTED', '999_REJECTED', 'TA1_REJECTED']),
});

export const scenarios = [
  'professional',
  'facility',
  'multi-line',
  'multi-unit',
  'modifier',
  'unlisted',
  'exact-duplicate',
  'possible-duplicate',
  'unknown-provider',
  'ineligible',
  'below-rate',
  'zero-pay',
  'bad-isa',
  'reused-control',
] as const;
export const exchangeScenarios = [
  'professional',
  'facility',
  'possible-duplicate',
  'unlisted',
] as const;
export type Scenario = (typeof scenarios)[number];
export const reviewStatements = {
  SERVICE_RATE: 'I verified the service and rate against the schedule.',
  CLAIM_EVIDENCE: 'I reviewed the claim evidence and confirm my findings.',
} as const;
export const ReviewConfirmation = z.enum(['SERVICE_RATE', 'CLAIM_EVIDENCE']);

export const reviewTeams = ['REVIEWER', 'BENEFITS', 'PRICING'] as const;
export const LineProposal = z.strictObject({
  lineNo: z.int().positive(),
  code: z.string(),
  billed: z.int().positive(),
  original: z.int().nonnegative(),
  proposed: z.int().nonnegative(),
  adjustment: z.int().nonnegative(),
  originalTotal: z.int().positive(),
  proposedTotal: z.int().nonnegative(),
});
export type LineProposal = z.infer<typeof LineProposal>;
export const InvestigationEvidence = z.strictObject({
  source: z.string().regex(/^[a-f0-9]{64}$/),
  roster: z.uuid(),
  schedule: z.uuid(),
});
// A transfer changes responsibility but does not start another escalation.
// Both callers supply the selected claim's history in ascending revision order.
export function savedSpecialistFinding<T extends {
  action: string;
  owner: string;
  investigation?: unknown;
}>(
  updates: readonly T[],
  owner: string,
  evidence: z.infer<typeof InvestigationEvidence>,
): T | undefined {
  for (let i = updates.length - 1; i >= 0; i--) {
    const entry = updates[i]!;
    if (entry.action === 'RETURN' || entry.action === 'ESCALATE') break;
    if (entry.action !== 'NOTE' || entry.owner !== owner || !entry.investigation) continue;
    const prior = InvestigationEvidence.safeParse(entry.investigation);
    if (
      prior.success &&
      prior.data.source === evidence.source &&
      prior.data.roster === evidence.roster &&
      prior.data.schedule === evidence.schedule
    ) return entry;
  }
}

export const PriorSearch = z.strictObject({
  id: z.uuid(),
  search: z.string().trim().max(80).regex(/^[a-zA-Z0-9-]*$/),
});
export type PriorSearch = z.infer<typeof PriorSearch>;
const PriorSnapshot = z.strictObject({
  id: z.uuid(), batch: z.uuid(), receipt: z.uuid(),
  version: z.int().nonnegative(), received: z.iso.datetime(),
  reference: z.string(), provider: z.string(), payer: z.string(),
  billed: z.int().nonnegative(), state: z.string(), payment: z.string(),
  source: z.string().regex(/^[a-f0-9]{64}$/),
  services: z.array(z.string()).min(1),
});
export const PriorResults = z.strictObject({
  current: PriorSnapshot,
  candidates: z.array(PriorSnapshot).max(10),
  withheld: z.literal(true).optional(),
  more: z.boolean(),
});
export type PriorResults = z.infer<typeof PriorResults>;
const finding = z.enum(['RELATED', 'DISTINCT', 'UNCERTAIN']);
export const PriorComparison = z.strictObject({ current: PriorSnapshot, prior: PriorSnapshot, finding,
  reassesses: z.int().positive().optional(),
});
export const ComparisonStatus = z.enum(['VERIFIED', 'HISTORICAL', 'UNVERIFIED']);
export const priorNotes = {
  RELATED: 'Prior submission appears related. Verify the encounter before resolution.',
  DISTINCT: 'Prior submission appears distinct. Separate review is required to clear the hold.',
  UNCERTAIN: 'Prior submission needs further investigation. Keep the hold pending verification.',
};

export const reviewEvidenceText = 'I reviewed the evidence for this claim.';
export const pricingReturnEvidenceText = 'I reviewed the evidence for the saved zero-payment finding before returning it to Claims.';
type ZeroReview = Pick<LocalReview, 'eligible' | 'total' | 'lines'> | null | undefined;

// Plan evidence binds one service to one dated provision.
export function singleZeroService(review: ZeroReview) {
  return review?.eligible === true && review.total === 0 && review.lines.length === 1 &&
    review.lines[0]?.paid === 0 && !!review.lines[0].entryId;
}
export function canReviewPricingReturn(
  owner: string | null,
  reasons: readonly string[],
  review: ZeroReview,
) {
  return owner === 'PRICING' && reasons.length === 1 && reasons[0] === 'ZERO_PAY_REVIEW' &&
    singleZeroService(review);
}
const referralFields = {
  issue: z.enum(['SOURCE','INTAKE','ACCEPTANCE','APPROVAL','RESERVATION','REJECTION']),
  stage: z.enum(['OPERATIONS','INTEGRATION','REQUESTED','RECEIVED','LEAD','AUDIT_ADMIN','DUPLICATE_CONFIRMED']),
  priorClaim: z.uuid().optional(),
  receipt: z.uuid(),
  version: z.int().nonnegative(),
  document: z.uuid().nullable(),
  reference: z.string().regex(/^[A-Z0-9][A-Z0-9.-]{2,31}$/).optional(),
};
const replyFinding = z.enum(['MATCHED','UNVERIFIED']);
export const ExchangeReferral = z.strictObject({ ...referralFields, finding:replyFinding.optional(), audit: z.uuid(), at: z.iso.datetime() });
export type ExchangeReferral = z.infer<typeof ExchangeReferral>;
// Recording correspondence never reverses an intake rejection.
export function rejectionSteps(reasons: readonly string[], stage?: ExchangeReferral['stage']): ExchangeReferral['stage'][] {
  if (reasons.length===1 && reasons[0]==='EXACT_DUPLICATE') {
    if (stage==='DUPLICATE_CONFIRMED') return [];
    if (stage==='OPERATIONS') return ['DUPLICATE_CONFIRMED','LEAD'];
    if (stage==='LEAD') return ['INTEGRATION'];
    return ['DUPLICATE_CONFIRMED','OPERATIONS'];
  }
  const external = reasons.length === 1 && ['REUSED_CONTROL','INVALID_ISA'].includes(reasons[0]!);
  switch(stage) {
    case undefined: case 'INTEGRATION': return external ? ['REQUESTED','OPERATIONS'] : ['OPERATIONS'];
    case 'OPERATIONS': return ['INTEGRATION','LEAD'];
    case 'LEAD': return ['INTEGRATION'];
    case 'REQUESTED': return ['RECEIVED','LEAD'];
    case 'RECEIVED': return ['OPERATIONS','LEAD'];
    default: return [];
  }
}
export function referralSteps(stage?: ExchangeReferral['stage']): ExchangeReferral['stage'][] {
  switch(stage) {
    case 'DUPLICATE_CONFIRMED': case 'AUDIT_ADMIN': return [];
    case 'OPERATIONS': return ['INTEGRATION','LEAD'];
    case 'INTEGRATION': return ['REQUESTED','LEAD'];
    case 'REQUESTED': return ['RECEIVED','LEAD'];
    case 'RECEIVED': return ['OPERATIONS','LEAD'];
    case 'LEAD': return ['OPERATIONS','INTEGRATION'];
    default: return ['OPERATIONS'];
  }
}
export const LocalCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('refer_exchange'), id: z.uuid(), ...referralFields,
    replyReview:z.strictObject({request:z.uuid(),finding:replyFinding}).optional(),
    previous: z.uuid().nullable(), confirmed: z.literal(true),
  }),
  z.strictObject({
    action: z.literal('investigation_step'),
    id: z.uuid(), version: z.int().nonnegative(), reviewId: z.uuid(),
    step: z.enum(['REVIEWED', 'DECLINED']), evidence: InvestigationEvidence,
    purpose: z.literal('PRICING_RETURN').optional(),
  }),
  z.strictObject({
    action: z.literal('propose_line'),
    id: z.uuid(),
    version: z.int().nonnegative(),
    lineNo: z.int().positive(),
    amountCents: z.int().nonnegative(),
    reason: z
      .string()
      .trim()
      .min(3)
      .max(240)
      .regex(/^[a-zA-Z .,!?'-]+$/)
      .regex(/[a-zA-Z]/),
  }),
  z.strictObject({
    action: z.literal('review_update'),
    confirmedReview: ReviewConfirmation.optional(),
    rosterStep: RosterStep.optional(),
    supportCheck: SupportCheck.optional(),
    planCheck: z.strictObject({step:PlanStep,written:WrittenReply.optional(),absence:PolicyAbsence.required().optional(),
      submitRule: z.strictObject({group:z.string().min(1).max(34), base:z.int().nonnegative(), target:z.uuid().optional()}).optional(),
       reason:PlanReason.optional(), ruleId:z.uuid().optional(), reference:PlanReference.optional(), confirmed:z.literal(true)}).refine(validPolicyAbsence).optional(),
    prior: z.strictObject({ id: z.uuid(), version: z.int().nonnegative(), finding, reassesses: z.int().positive().optional() }).optional(),
    investigation: InvestigationEvidence.optional(),
    reviewId: z.uuid().optional(),
    id: z.uuid(),
    version: z.int().nonnegative(),
    operation: z.enum(['ASSIGN', 'NOTE', 'ESCALATE', 'RETURN']),
    owner: z.enum(reviewTeams),
    note: z
      .string()
      .trim()
      .min(3)
      .max(240)
      .regex(/^[a-zA-Z .,!?'-]+$/),
  }),
  z.strictObject({
    action: z.literal('retry_exchange'),
    id: z.uuid(),
    version: z.int().nonnegative(),
    documentId: z.uuid(),
    failedAt: z.iso.datetime(),
  }),
  z.strictObject({
    action: z.literal('flag_audit'),
    reservationReceipt: z.uuid().optional(),
    id: z.uuid(),
    version: z.int().nonnegative(),
    confirmed: z.literal(true),
  }),
  z.strictObject({
    action: z.literal('review_payout'),
    id: z.uuid(),
    version: z.int().nonnegative(),
    bankReference: z.uuid(),
    amount: z.int().positive(),
  }),
  z.strictObject({
    action: z.literal('settle'),
    id: z.uuid(),
    version: z.int().nonnegative(),
    bankReference: z.uuid(),
    confirmedCents: z.int().min(0).max(2147483647),
  }),
  z.strictObject({
    action: z.literal('acknowledge'),
    id: z.uuid(),
    version: z.int().nonnegative(),
    documentId: z.uuid(),
    receiptId: z.uuid().optional(),
    response: z.enum(['999_ACCEPTED', '999_REJECTED', 'TA1_REJECTED']),
  }),
  z.strictObject({ action: z.literal('retry'), id: z.uuid() }),
  z.strictObject({
    action: z.literal('start'),
    replayOf: z.uuid().optional(),
    disputeEvent: z.uuid().optional(),
    referenceVersion: z
      .string()
      .regex(/^SYN-LAB-[A-Z0-9_-]{1,30}$/)
      .optional(),
    empty: z.boolean().optional(),
    id: z.uuid(),
    trigger: z.enum(['INITIATION', 'SETTLEMENT']),
  }),
  z.strictObject({
    action: z.literal('initiate'),
    lookupOnly: z.literal(true).optional(),
    stripeAuthorization: z.strictObject({ leg: z.enum(['transfer','payout','review_rejection','retry_transfer']), connection: z.uuidv4(), confirmed: z.literal(true) }).optional(),
    id: z.uuid(),
    version: z.int().nonnegative(),
  }),
  z.strictObject({
    action: z.enum(['resolve', 'approve', 'reserve', 'replenish', 'reconcile']),
    id: z.uuid(),
    version: z.int().nonnegative(),
  }),
]).refine(c => c.action !== 'review_update' ||
  ((c.operation === 'RETURN') === (c.confirmedReview !== undefined) &&
    !!c.investigation === !!c.reviewId));
export type LocalCommand = z.infer<typeof LocalCommand>;
export const LocalReview = z.object({
  roster: z.uuid(),
  schedule: z.uuid(),
  eligible: z.boolean(),
  evidence: z
    .array(
      z.object({
        date: z.string(),
        verifiedThrough: z.iso.date().optional(),
        covered: z.boolean(),
        engaged: z.boolean(),
        raleigh: z.boolean(),
        employerActive: z.boolean(),
        providerListed: z.boolean(),
      }),
    )
    .optional(),
  lines: z.array(
    z.object({
      code: z.string(),
      units: z.string(),
      serviceDate: z.string().optional(),
      modifiers: z.array(z.string()).optional(),
      entryId: z.string().nullable().optional(),
      basis: z.string().nullable().optional(),
      rate: z.int().nullable().optional(),
      hold: z.string().nullable().optional(),
      billed: z.int().nonnegative(),
      paid: z.int().nonnegative().nullable(),
      adjustment: z.int().nonnegative().nullable(),
    }),
  ),
  total: z.int().nonnegative().nullable(),
});
export type LocalReview = z.infer<typeof LocalReview>;
export const IntakeStage = z.enum([
  'REPLAY_CHECK',
  'SOURCE_CHECK',
  'LIST_INPUT',
  'READ_INPUT',
  'WRITE_ARCHIVE',
  'VERIFY_ARCHIVE',
  'SAVE_RECEIPT',
  'READ_ARCHIVE',
  'LINK_CLAIM',
  'PRICE_BATCH',
  'EXCHANGE',
]);
export type IntakeStage = z.infer<typeof IntakeStage>;
export const CoverageLabel = z.union([
  z.string().regex(/^SYN-[A-Z0-9][A-Z0-9-]{0,30}$/),
  z.enum([
    'Missing identity',
    'No coverage',
    'Overlapping coverage',
    'Group or plan changed',
    'Outside local comparison',
    'Coverage needs verification',
  ]),
]);
const ReservationGroup = z.strictObject({
  release:z.enum(['REQUIRED','AUTHORIZED']).optional(),
  trace: z.uuid(),
  total: z.int().positive().nullable(),
  verified: z.boolean(),
  items: z.array(
    z.strictObject({ id: z.uuid(), amount: z.int().positive(), version: z.int().nonnegative(),
      terms:z.strictObject({connector:z.string(),limitCents:z.int().positive(),payee:z.string(),
        destination:z.string(),approvalRevision:z.int().positive(),employer:z.string(),payer:z.string(),currency:z.literal('USD')}).optional() }),
  ),
  observed: z.array(z.uuid()),
});
export const ReferenceIssue = z.enum([
  'PATIENT_LINK_MISMATCH',
  'SUBMISSION_MISMATCH',
  'DUPLICATE_EVIDENCE_MISMATCH',
  'REFERENCE_MISMATCH',
  'SCHEDULE_MISMATCH',
  'ROSTER_MISMATCH',
]);
export type ReferenceIssue = z.infer<typeof ReferenceIssue>;

export const AcknowledgmentProblem = z.strictObject({
  kind: z.enum(['Intake', 'TA1', '999', '277CA']),
  reason: z.enum(['INTAKE', 'MISSING', 'UNEXPECTED', 'RECEIPT', 'CONTENT', 'DIGEST', 'DELIVERY']),
});
export type AcknowledgmentProblem = z.infer<typeof AcknowledgmentProblem>;

export const ReplayIssue = z.enum(['UNVERIFIED', 'CONFLICT']);
const cents = z.int().nonnegative();
export const LedgerGap = z.enum(['SETTLEMENT_REFERENCE', 'SHORTFALL_ACTOR']);
export type LedgerGap = z.infer<typeof LedgerGap>;

export const LocalLedger = z.strictObject({
  entries: z.int().nonnegative(),
  reconstructed: z.int().nonnegative(),
  balances: z.strictObject({
    funded: cents, available: cents, reserved: cents,
    inFlight: cents, netPaid: cents, returned: cents,
  }).nullable(),
  issues: z.array(z.strictObject({
    kind: z.enum(['FUNDING_RECEIVED', 'PAYMENT_RESERVED', 'PAYMENT_INITIATED',
      'PAYMENT_SETTLED', 'PAYMENT_RETURNED']),
    claim: z.uuid().nullable(),
    gap: LedgerGap.optional(),
  })),
});
export type LocalLedger = z.infer<typeof LocalLedger>;

export function ledgerGaps(ledger: LocalLedger | null | undefined, id: string) {
  return [...new Set(ledger?.issues.flatMap(issue =>
    issue.gap && (!issue.claim || issue.claim === id) ? [issue.gap] : []))];
}

// Funding and unscoped discrepancies affect all claims. An identified posting
// dispute should not hide independent evidence for another claim.
export function claimLedgerIssue(ledger: LocalLedger | null | undefined, id: string) {
  return !ledger || ledger.reconstructed > ledger.entries ||
    (!ledger.balances && !ledger.issues.length) ||
    ledger.issues.some((issue) => !issue.claim || issue.claim === id);
}

// Only failed checks cross the API boundary. Never include candidate IDs or names.
export const PatientLinkProblem = z.enum([
  'MISSING_LINK', 'REGISTRY', 'MEMBER', 'PAYER', 'RECEIPT', 'DUPLICATE_RECEIPT', 'ARCHIVE',
]);
export type PatientLinkProblem = z.infer<typeof PatientLinkProblem>;

export const LocalRuns = z.array(
  z.object({
    id: z.uuid(),
    ledger: LocalLedger.nullish(),
    selectionConnector:z.enum(['local','loopback-claims-bank']).optional(),
    reservationGroups: z.array(ReservationGroup).optional(),
    createdAt: z.string(),
    replayOf: z.uuid().nullable().optional(),
    replayIssue: ReplayIssue.optional(),
    s3Demo: z.boolean(),
    referenceVersion: z.string().nullable(),
    expectedClaims: z.int().positive(),
    exchangeTick: z.string().nullable(),
    objects: z.array(z.object({ key: z.string(), verified: z.boolean(), sha256: z.string() })),
    trigger: z.string(),
    ready: z.boolean(),
    funded: z.boolean(),
    problem: z.string().nullable(),
    failureStage: IntakeStage.nullable().optional(),
    claims: z.array(
      z.object({
        id: z.uuid(),
        receipt: z.uuid(),
        receiptEvidence: z.strictObject({
          record: z.strictObject({ id: z.uuid(), at: z.iso.datetime() }).optional(),
          digest: z.string().regex(/^[a-f0-9]{64}$/),
          action: z.enum(['DUPLICATE_RECEIVED', 'FILE_ARCHIVED']),
        }).optional(),
        owner: z.enum(reviewTeams).nullable(),
        escalated: z.boolean(),
        investigationSteps: z.array(z.object({
          event_id: z.uuid(), review_id: z.uuid(), revision: z.int(), at: z.iso.datetime(),
          step: z.enum(['REVIEWED', 'DECLINED']), team: z.enum(reviewTeams),
          employee_id: z.uuid().nullable(), employee_role: z.string().nullable(), evidence: InvestigationEvidence, summary: z.string(),
        })).optional(),
        updates: z.array(
          z.object({
            at: z.string(),
            revision: z.int(),
            action: z.string(),
            owner: z.enum(reviewTeams),
            confirmation: z.object({
              event_id: z.uuid(),
              statement: z.string().max(160),
              event: z.object({ employee_id: z.uuid().nullable(), employee_role: z.string().nullable() }),
            }).nullable().optional(),
            acting_role: z.enum(reviewTeams).nullable().optional(),
            note: z.string(),
            audit_expected: z.boolean().optional(),
            comparisonStatus: ComparisonStatus.optional(),
            reassessedBy: z.int().positive().optional(),
            latestPrior: PriorSnapshot.pick({ state: true, payment: true, version: true }).optional(),
            comparison: PriorComparison.nullable().optional(),
            support_record: SupportRecord.nullable().optional(),
            plan_record: PlanRecord.nullable().optional(),
            roster_record: RosterRecord.nullable().optional(),
            review_id: z.uuid().nullable().optional(),
            investigation: InvestigationEvidence.nullable().optional(),
            proposal: LineProposal.nullable().optional(),
            actor_id: z.uuid(),
          }),
        ),
        personId: z.uuid().nullable(),
        coverageLabel: CoverageLabel.optional(),
        submission: z
          .object({
            type: z.enum(['837P', '837I']),
            claimReference: z.string(),
            billingNpi: z.string().regex(/^\d{10}$/).optional(),
            billedCents: z.int(),
            source: z.object({
              interchange: z.string(),
              group: z.string(),
              transaction: z.string(),
              sha256: z.string(),
            }),
            lines: z.array(
              z.object({
                lineNo: z.int(),
                serviceDate: z.string(),
                code: z.string().nullable(),
                revenueCode: z.string().nullable(),
                units: z.string(),
                modifiers: z.array(z.string()),
                billedCents: z.int(),
              }),
            ),
          })
          .nullable(),
        scenario: z.enum(scenarios),
        version: z.int(),
        claim: z.string(),
        payment: z.string(),
        setupOwner: z.enum(['Integration', 'Finance']).optional(),
        remit: z.string(),
        referenceIssues: z.array(ReferenceIssue).optional(),
        patientLinkProblems: z.array(PatientLinkProblem).min(1).optional(),
        bankDispatch: z
          .discriminatedUnion('state', [
            z.object({ state: z.literal('PENDING'), authorizedAt: z.iso.datetime() }),
            z.object({
              state: z.enum(['ACCEPTED', 'REJECTED']),
              rejectedAt: z.iso.datetime().optional(),
              authorizedAt: z.iso.datetime(),
              reference: z.uuid(),
            }),
          ])
          .optional(),
        submissionIssue: z.boolean().optional(),
        reassessmentPending: z.boolean().optional(),
        comparisonIssue: z.boolean().optional(),
        approvalAuditIssue: z.boolean().optional(),
        approvalChecks: z.object({reservation:z.boolean(), handoff:z.boolean(), signer:z.boolean()}).optional(),
        exchangeReferrals: z.array(ExchangeReferral).optional(),
        auditReferredAt: z.iso.datetime().optional(),
        bankIssue: z.boolean().optional(),
        responseIssue: z.boolean().optional(),
        responseProblem: ResponseProblem.optional(),
        serviceFindings: z.array(ServiceFinding).optional(),
        serviceReviewIssue: z.literal(true).optional(),
        serviceReviewKey: z.string().regex(/^[a-f0-9]{64}$/).optional(),
        serviceReviews: z.array(z.strictObject({
          at: z.iso.datetime(), revision: z.int().nonnegative(),
          documentId: z.uuid(), eventId: z.uuid(), current: z.boolean(),
          findings: z.array(ServiceFinding).min(1),
        })).optional(),
        missingAcceptance: z.literal(true).optional(),
        pendingReply: ArchivedReply.optional(),
        duplicateOf: z.uuid().optional(),
        acknowledgmentIssue: z.boolean().optional(),
        acknowledgmentProblems: z.array(AcknowledgmentProblem).optional(),
        reasons: z.array(z.string()),
        review: LocalReview.nullable(),
        documents: z.array(
          z.object({
            kind: z.string(),
            sha256: z.string().nullable(),
            acknowledgment: z
              .object({
                synthetic: z.literal(true),
                kind: z.string(),
                receipt: z.uuid(),
                accepted: z.boolean(),
                errors: z.array(z.string()),
              })
              .nullable()
              .optional(),
            summary: z
              .object({
                amount: z.int(),
                trace: z.uuid(),
                claim: z.string(),
                lines: LocalReview.shape.lines,
              })
              .nullable(),
            response: z.string().nullable(),
            requested: z.string().nullable(),
            responseFailed: z.boolean(),
            failedAt: z.iso.datetime().nullable(),
            sentAt: z.string().nullable(),
            respondedAt: z.iso.datetime().nullable().optional(),
            sent: z.boolean(),
            failed: z.boolean(),
            id: z.uuid(),
          }),
        ),
        events: z.array(
          z.object({
            action: z.string(),
            actor: z.string(),
            revision: z.int().optional(),
            consumedAt: z.iso.datetime().nullable(),
            bank_reference: z.uuid().nullable(),
            actor_id: z.uuid().nullable(),
            resolution: z.string().nullable(),
            evidence_ref: z.uuid().nullable(),
            amount: z.int().nullable(),
            at: z.string(),
          }),
        ),
      }),
    ),
  }),
);
export type LocalRuns = z.infer<typeof LocalRuns>;

type IntakeRow = LocalRuns[number]['claims'][number];
export function earlierControl(claim:IntakeRow,claims:readonly IntakeRow[]) {
  const source=claim.submission?.source;
  const received=claim.events[0]?.at;
  const candidates=claims.filter(c=>c.id!==claim.id && c.submission?.source.interchange===source?.interchange &&
    received && c.events[0]?.at && Date.parse(c.events[0].at)<Date.parse(received));
  const prior=candidates.length===1 ? candidates[0] : undefined;
  if (!source || !prior?.submission || prior.submissionIssue || prior.referenceIssues?.length ||
      prior.receipt===claim.receipt || prior.submission.source.sha256===source.sha256)
    return;
  return prior;
}

export const workKinds = [
  ...ReferenceIssue.options,
  'COMPARISON_UNVERIFIED',
  'ACKNOWLEDGMENT_MISMATCH',
  'APPROVAL_AUDIT_CONFLICT',
  'BANK_HISTORY_CONFLICT',
  'BANK_CONFIRMATION_PENDING',
  'BANK_PAYOUT_REJECTED',
  'BANK_PAYOUT_REVIEWED',
  'REMITTANCE_MISMATCH',
  ...serviceWorkKinds,
  'RESERVATION_MISMATCH',
  'ESCALATED',
  'UNASSIGNED',
  'RESPONSE_FAILED',
  'RUN_STOPPED',
  'PUBLICATION_FAILED',
  'PRICING_EXHAUSTED',
  'RESPONSE_REJECTED',
  'BANK_MISMATCH',
  'AWAITING_FUNDS',
  'RESPONSE_PENDING',
  'CONFIRM_835_REPLY',
  'RECONCILE',
  'BANK_RETURN',
  'HELD',
  'REVIEW',
  'RESERVE',
  'INITIATE',
  'CONFIRM_SETTLEMENT',
] as const;
export const WorkFilter = z.strictObject({
  kind: z.enum(['ALL', ...workKinds]).default('ALL'),
  hours: z
    .string()
    .regex(/^(0|[1-9][0-9]{0,4})$/)
    .default('0'),
  page: z
    .string()
    .regex(/^(0|[1-9][0-9]{0,5})$/)
    .default('0'),
});
export type WorkFilter = z.infer<typeof WorkFilter>;
export const WorkPage = z.object({
  total: z.int().nonnegative(),
  items: z
    .array(
      z.object({
        batch: z.uuid(),
        claim: z.uuid().nullable(),
        scenario: z.enum(scenarios).nullable(),
        since: z.iso.datetime(),
        flags: z.array(z.enum(workKinds)).nonempty(),
        patientLinkProblems: z.array(PatientLinkProblem).min(1).optional(),
      }),
    )
    .max(10),
});
export type WorkPage = z.infer<typeof WorkPage>;

// Keep legacy returns visible without implying a checkbox was selected.
// Exclude free-text notes, patient details and source file contents.
export function reviewAuditCsv(batch: LocalRuns[number], claimId: string) {
  const returns = batch.claims
    .filter(c => claimId === 'run' || c.id === claimId)
    .flatMap(claim => claim.updates.filter(u => u.action === 'RETURN').map(u => ({ claim, u })))
    .sort((a, b) => a.u.at.localeCompare(b.u.at) || a.claim.id.localeCompare(b.claim.id) ||
      a.u.revision - b.u.revision);
  const rows: (string | number)[][] = returns.map(({ claim, u }) => {
    const recorded = u.confirmation;
    return [batch.id, claim.id, u.revision, u.at, u.acting_role ?? '', u.owner,
      recorded ? 'Confirmed' : 'Not recorded', recorded?.statement ?? '',
      recorded?.event_id ?? '', recorded ? recorded.event.employee_id ? 'Employee' : 'Simulation' : '',
      recorded?.event.employee_id ?? '', recorded?.event.employee_role ?? '', u.actor_id, 'RETURN', '', '', '', ''];
  });
  for (const claim of batch.claims) {
    if (claimId !== 'run' && claim.id !== claimId) continue;
    for (const u of claim.updates) {
      const support = u.support_record;
      if (support) rows.push([batch.id,claim.id,u.revision,u.at,u.acting_role ?? '', '',
        supportStatus[support.step],supportSummary(support),support.event,
        support.employee ? 'Employee' : 'Simulation',support.employee ?? '',support.employee ? u.acting_role?.toLowerCase() ?? '' : '',
        u.actor_id,'PLAN_SUPPORT_'+support.step,support.request,'','','']);
      const plan = u.plan_record;
      if (plan) rows.push([batch.id, claim.id, u.revision, u.at, u.acting_role ?? '', '',
        'Confirmed', [plan.written && writtenSummary(plan.written),plan.absence && absenceSummary(plan.absence),plan.reference && planSummary(plan.reference),plan.ruleId,plan.clarification?.text ?? (plan.reason && planReasons[plan.reason])].filter(Boolean).join(' · ') || 'Plan evidence', plan.event,
        plan.employee ? 'Employee' : 'Simulation', plan.employee ?? '', plan.employee ? u.acting_role ?? '' : '',
        u.actor_id, 'PLAN_EVIDENCE_' + plan.step, '', '', '', '']);
      const record = u.roster_record;
      if (!record) continue;
      rows.push([batch.id,claim.id,u.revision,u.at,u.acting_role ?? '', '',
        record.step === 'CHECKED' ? 'Confirmed' : 'Received',
        record.version + ' · Line ' + record.line + ' · ' + rosterNotes[record.result],record.event,
        record.employee ? 'Employee' : 'Simulation',record.employee ?? '',record.employee ? 'benefits' : '',
        u.actor_id,'ROSTER_' + record.step,'',record.source,record.roster,'']);
    }
    for (const s of claim.investigationSteps ?? []) {
      rows.push([batch.id, claim.id, s.revision, s.at, s.team, '',
        s.step === 'REVIEWED' ? 'Confirmed' : 'Declined', s.summary, s.event_id,
        s.employee_id ? 'Employee' : 'Simulation', s.employee_id ?? '',
        s.employee_role ?? '', '', s.step, s.review_id,
        s.evidence.source, s.evidence.roster, s.evidence.schedule]);
    }
  }
  if (!rows.length) return;
  rows.sort((a, b) => String(a[3]).localeCompare(String(b[3])) || String(a[1]).localeCompare(String(b[1])));
  return [
    'batch_id,claim_id,revision,recorded_at_utc,acting_role,returned_to,review_status,statement,event_id,identity_type,employee_id,employee_role,actor_reference,action,review_id,source_sha256,roster_id,schedule_id',
    ...rows.map(row => row.map(value => {
      const text = String(value);
      if (/^\s*[=+@-]/.test(text)) throw Error('Invalid review field');
      return '"' + text.replaceAll('"', '""') + '"';
    }).join(',')),
  ].join('\r\n') + '\r\n';
}

export const TimelineRequest = z.strictObject({
  action: z.literal('EXPORT_REVIEW_HISTORY'),
  lifecycle: z.strictObject({
    events: z.int().positive(), serviceReviews: z.int().nonnegative(),
  }).optional(),
  batch: z.uuid(), claim: z.uuid(), version: z.int().nonnegative(),
  updates: z.int().nonnegative(), investigations: z.int().nonnegative(),
  confirmed: z.literal(true),
});
export type TimelineRequest = z.infer<typeof TimelineRequest>;

export function timelineHeader(full: boolean) {
  return 'claim,receipt,source_837_sha256,revision,at_utc,action,role,assigned_to,result,identity,employee,employee_role,event,review,evidence_source,roster,schedule,review_digest' +
      (full
        ? ',record_type,reason_code,amount_cents,ledger_entry,source_835_sha256,audit_at_utc'
        : '');
}
