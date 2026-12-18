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
  'settlement',
  'bankMismatch',
  'bankCorrection',
  'reconciliation',
  'complete',
  'quarantine',
  'rejected',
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
  'Resubmit correction',
  'Check eligibility',
  'Price claim',
  'Resolve hold',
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
  'Confirm settlement',
  'Simulate bank mismatch',
  'Request corrected confirmation',
  'Confirm corrected settlement',
  'Reconcile payment',
  'Restart demo',
]);
export type Action = z.infer<typeof ReviewAction>;
export const ReviewCommand = z.strictObject({
  id: z.string().regex(/^WM-\d{5}$/),
  revision: z.int().nonnegative(),
  action: ReviewAction,
});
export type Command = z.infer<typeof ReviewCommand>;
export const ReviewEvent = ReviewCommand.extend({ at: z.iso.datetime() });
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
  history: z.array(ReviewEvent),
});
export type Claim = z.infer<typeof PreviewClaim>;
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
