import { z } from 'zod';

export const ReviewStatus = z.enum(['Pending', 'In review', 'Escalated', 'Reviewed']);
export const DemoStage = z.enum([
  'receipt',
  'gateway',
  'intake',
  'eligibility',
  'pricing',
  'review',
  'approved',
  'funding',
  'approval',
  'initiation',
  'remittance',
  'acknowledgment',
  'replyMismatch',
  'rejected835',
  'reviewed835',
  'settledRejected835',
  'awaitingCorrection',
  'settlement',
  'bankMismatch',
  'bankCorrection',
  'reconciliation',
  'complete',
  'returned',
  'returnReviewed',
  'returnResolved',
  'quarantine',
  'rejected',
  'duplicateClosed',
  'shortfall',
  'held',
]);
export type DemoStage = z.infer<typeof DemoStage>;
export const ReviewAction = z.enum([
  'Start review',
  'Escalate',
  'Mark reviewed',
  'Reopen',
  'Archive file',
  'Accept interchange',
  'Reject interchange',
  'Accept claim',
  'Reject exact duplicate',
  'Close confirmed duplicate',
  'Resubmit correction',
  'Check eligibility',
  'Price claim',
  'Resolve hold',
  'Request updated provider roster',
  'Confirm provider match',
  'Reject provider match',
  'Request coverage history',
  'Confirm active coverage',
  'Reject coverage match',
  'Request fee schedule entry',
  'Confirm schedule entry',
  'Reject schedule entry',
  'Escalate review',
  'Simulate missing 837',
  'Restore earlier 837',
  'Simulate patient mismatch',
  'Compare 837 and registry',
  'Confirm original patient link',
  'Approve claim',
  'Prepare payment run',
  'Confirm funding',
  'Report shortfall',
  'Restore funding',
  'Approve payment',
  'Record initiation',
  'Send remittance',
  'Match 999',
  'Simulate unmatched 999',
  'Simulate TA1 rejection',
  'Simulate 999 rejection',
  'Record 835 rejection review',
  'Verify replacement 999',
  'Confirm settlement',
  'Simulate bank mismatch',
  'Request corrected confirmation',
  'Confirm corrected settlement',
  'Reconcile payment',
  'Simulate bank return',
  'Record return review',
  'Resolve bank return',
  'Restart demo',
]);
export type Action = z.infer<typeof ReviewAction>;
export const ReviewCommand = z.strictObject({
  id: z.string().regex(/^WM-\d{5}$/),
  revision: z.int().nonnegative(),
  action: ReviewAction,
  assisted: z.literal(true).optional(),
  replyDelivery: z
    .string()
    .regex(/^835-WM-\d{5}-[1-9]\d{0,9}$/)
    .optional(),
});
export type Command = z.infer<typeof ReviewCommand>;
const DemoReferenceKey = z.strictObject({
  subject: z.string().min(1).max(80),
  context: z.string().min(1).max(80),
});
export function demoClinician(c: Claim) {
  return c.type === 'Professional'
    ? {role:'Rendering' as const, reference:'DEMO-CLINICIAN-P'}
    : {role:'Attending' as const, reference:'DEMO-CLINICIAN-I'};
}
export const DemoReferenceSnapshot = z.strictObject({
  version: z.union([z.literal(1), z.literal(2)]),
  claim: ReviewCommand.shape.id,
  run: z.int().positive(),
  requestRevision: ReviewCommand.shape.revision,
  record: z.enum(['provider roster', 'coverage history', 'fee schedule']),
  submitted: DemoReferenceKey,
  serviceDate: z.iso.date(),
  original: z.string().min(1).max(160),
  response: DemoReferenceKey.extend({
    clinician: z.strictObject({
      role:z.enum(['Rendering','Attending']),
      reference:z.string().regex(/^DEMO-CLINICIAN-[IP]$/),
    }).optional(),
    from: z.iso.date(),
    through: z.iso.date(),
    allowedCents: z.int().positive().nullable(),
  }),
});
export type DemoReferenceSnapshot = z.infer<typeof DemoReferenceSnapshot>;

const DemoPayout = z.strictObject({
  run: z.int().positive(),
  trace: z.string(),
  employer: z.literal('WakeMed'),
  administrator: z.literal('Rezilient'),
  clearinghouse: z.literal('FinThrive'),
  billingProvider: z.string(),
  payee: z.string(),
  amount: z.int().positive(),
});

// Commands cannot supply provenance or override the transition projected by the server.
export const ReviewEvent = ReviewCommand.extend({
  at: z.iso.datetime(),
  generated: z.literal(true).optional(),
  snapshot: DemoReferenceSnapshot.optional(),
  payout: DemoPayout.optional(),
});
const RecordedStep = ReviewEvent.extend({
  transition: z
    .object({
      run: z.int().positive(),
      before: DemoStage,
      after: DemoStage,
      previousStatus: ReviewStatus,
      status: ReviewStatus,
      reason: z.string(),
    })
    .optional(),
});
export const PreviewClaim = z.object({
  id: ReviewCommand.shape.id,
  patient: z.strictObject({
    id: z.string().regex(/^DEMO-PT-[0-9]+$/),
    name: z.string().regex(/^[A-Za-z]+ Example$/),
  }),
  submittedPayerId: z.literal('SYN-P'),
  member: z.string(),
  employer: z.string(),
  facility: z.string(),
  type: z.enum(['Professional', 'Institutional']),
  received: z.iso.date(),
  serviceDate: z.iso.date(),
  reason: z.string(),
  evidence: z.string(),
  lines: z.array(z.object({ label: z.string(), billed: z.int().positive() })),
  stage: DemoStage,
  flowActions: z.array(ReviewAction),
  run: z.int().positive(),
  resolved: z.boolean(),
  pricedLines: z.array(
    z.object({
      label: z.string(),
      billed: z.int().positive(),
      allowed: z.int().nonnegative(),
      adjustment: z.int().nonnegative(),
    }),
  ),
  status: ReviewStatus,
  actions: z.array(ReviewAction),
  history: z.array(RecordedStep),
});
export type Claim = z.infer<typeof PreviewClaim>;
// Synthetic delivery keys are scoped to a single claim and walkthrough run.
export function demoDelivery(c: Pick<Claim, 'id' | 'run'>, run = c.run) {
  return '835-' + c.id + '-' + run;
}
export function rejectionKind(action: Action) {
  return action === 'Simulate TA1 rejection'
    ? 'TA1'
    : action === 'Simulate 999 rejection'
      ? '999'
      : null;
}
export const rejectionStages: readonly DemoStage[] = [
  'rejected835',
  'reviewed835',
  'settledRejected835',
  'awaitingCorrection',
];
export function disputedDelivery(c: Pick<Claim, 'id' | 'run'>) {
  return demoDelivery(c, c.run === 1 ? 2 : c.run - 1);
}
export const PreviewQueue = z.array(PreviewClaim);

// The walkthrough has exactly two encounters per generated person. This is
// evidence for a scripted exercise only, never a patient matching algorithm.
export function demoCompanionVisit(claim: Claim, claims: Claim[]) {
  const visits = claims.filter(
    (other) => other.id !== claim.id && other.patient.id === claim.patient.id,
  );
  const other = visits[0];
  return visits.length === 1 &&
    other &&
    other.patient.name === claim.patient.name &&
    other.member === claim.member &&
    other.submittedPayerId === claim.submittedPayerId &&
    other.serviceDate !== claim.serviceDate
    ? other
    : undefined;
}

// These commands only apply to the synthetic walkthrough. A returned record must
// be compared with the 837 before a reviewer can confirm the specific correction.
const resolutions = {
  'Provider unmatched': {
    team: 'Benefits',
    request: 'Request updated provider roster',
    confirm: 'Confirm provider match',
    reject: 'Reject provider match',
  },
  'Eligibility gap': {
    team: 'Benefits',
    request: 'Request coverage history',
    confirm: 'Confirm active coverage',
    reject: 'Reject coverage match',
  },
  'Rate missing': {
    team: 'Pricing',
    request: 'Request fee schedule entry',
    confirm: 'Confirm schedule entry',
    reject: 'Reject schedule entry',
  },
} as const;

export function demoResolution(c: Claim) {
  if (c.stage !== 'held' || c.resolved || !Object.hasOwn(resolutions, c.reason)) return null;
  const issue = resolutions[c.reason as keyof typeof resolutions];
  const last = c.history.at(-1)?.action;
  if (
    last !== 'Check eligibility' &&
    last !== 'Price claim' &&
    last !== issue.request &&
    last !== issue.reject
  )
    return null;
  const snapshot = last === issue.request ? c.history.at(-1)?.snapshot : undefined;
  return {
    ...issue,
    snapshot,
    received: !!snapshot,
    missing: last === issue.request && !snapshot,
    rejected: last === issue.reject,
  };
}

export function demoBillingProvider(c: Claim) {
  return 'DEMO-' + c.facility.toUpperCase().replaceAll(' ', '-');
}

// Explicit fictional pay-to mappings for the walkthrough only. Never use these
// to select a real bank account, or infer a recipient from the employer.
const demoPayees = new Map([
  [
    'DEMO-RALEIGH-CAMPUS',
    { Professional: 'Example Medical Group', Institutional: 'Example Regional Hospital' },
  ],
  [
    'DEMO-CARY-HOSPITAL',
    { Professional: 'Example Physician Partners', Institutional: 'Example Community Hospital' },
  ],
  [
    'DEMO-NORTH-HOSPITAL',
    { Professional: 'Example Specialty Group', Institutional: 'Example North Medical Center' },
  ],
]);
export function demoPayout(c: Claim, run = c.run) {
  const billingProvider = demoBillingProvider(c);
  const payee = demoPayees.get(billingProvider)?.[c.type];
  if (!payee || c.employer !== 'WakeMed') return null;
  return DemoPayout.parse({
    run,
    trace: 'DEMO-' + c.id + '-' + run,
    employer: c.employer,
    administrator: 'Rezilient',
    clearinghouse: 'FinThrive',
    billingProvider,
    payee,
    amount: c.pricedLines.reduce((sum, line) => sum + line.allowed, 0),
  });
}

export function demoReferenceInput(c: Claim) {
  const provider = c.reason === 'Provider unmatched';
  const coverage = c.reason === 'Eligibility gap';
  return {
    record: provider
      ? ('provider roster' as const)
      : coverage
        ? ('coverage history' as const)
        : ('fee schedule' as const),
    submitted: {
      subject: provider ? demoBillingProvider(c) : coverage ? c.member : c.lines[0]!.label,
      context: provider ? c.facility : coverage ? c.employer : c.type,
    },
    original: provider
      ? 'No active provider entry for this facility.'
      : coverage
        ? 'Coverage ended November 30, 2026, before this visit.'
        : 'No effective entry for the submitted service.',
    serviceDate: c.serviceDate,
  };
}

export function matchesDemoReference(c: Claim, s: DemoReferenceSnapshot) {
  const input = demoReferenceInput(c);
  return (
    (s.version === 1
      ? !s.response.clinician
      : s.record === 'provider roster' &&
        s.response.clinician?.role === demoClinician(c).role &&
        s.response.clinician.reference === demoClinician(c).reference) &&
    s.claim === c.id &&
    s.run === c.run &&
    s.record === input.record &&
    s.requestRevision === c.history.at(-1)?.revision &&
    s.serviceDate === input.serviceDate &&
    s.response.from <= s.serviceDate &&
    s.response.through >= s.serviceDate &&
    s.submitted.subject === input.submitted.subject &&
    s.submitted.context === input.submitted.context &&
    s.response.subject === s.submitted.subject &&
    s.response.context === s.submitted.context &&
    s.response.allowedCents === (s.record === 'fee schedule' ? c.pricedLines[0]?.allowed : null)
  );
}

export function isDemoReferenceAction(action: Action) {
  return Object.values(resolutions).some(
    (issue) => issue.request === action || issue.confirm === action || issue.reject === action,
  );
}

// Older walkthroughs allowed a reviewer to reopen an exception at receipt.
// Offer only the outstanding simulated checks, stopping before any decision.
export function demoRemainingChecks(c: Claim): Action[] {
  if (c.resolved || c.reason === 'Manual review') return [];
  const lastReset = c.history.reduce(
    (start, e, i) =>
      e.action === 'Restart demo' || e.action === 'Resubmit correction' ? i + 1 : start,
    0,
  );
  if (
    !c.history.slice(lastReset).some((e) => e.action === 'Reopen' || e.action === 'Escalate') &&
    c.status !== 'Escalated'
  )
    return [];
  const checks: [DemoStage, Action][] = [
    ['receipt', 'Archive file'],
    ['gateway', 'Accept interchange'],
    ['intake', 'Accept claim'],
    ['eligibility', 'Check eligibility'],
  ];
  if (c.reason === 'Rate missing' || c.reason === 'Potential duplicate')
    checks.push(['pricing', 'Price claim']);
  const start = checks.findIndex(([stage]) => stage === c.stage);
  return start < 0 ? [] : checks.slice(start).map(([, action]) => action);
}
