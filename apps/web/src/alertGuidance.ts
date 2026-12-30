import type { Alerts } from '@rez-claims/contracts';
import { remittanceGuidance } from './remittanceProblem.js';
const recovery: Record<Alerts['rows'][number]['kind'], string> = {
  'Review overdue': 'Check the hold reason and current owner before escalating.',
  '835 confirmation overdue':
    'An administrator needs to compare the archived reply with the sent 835 and record the result.',
  'Response overdue': 'Check the 835 controls and delivery receipt before contacting the exchange.',
  'Delivery overdue': 'Check the outbound queue and delivery log. The worker handles retries. Do not resend manually.',
  'Exchange offline': 'Check worker health and access to the test exchange.',
  'Replay evidence conflict':
    'Check the saved replay start and run audit. Preserve the original records.',
  'Run stopped': 'Inspect the run failure and preserve the archived submission.',
  'Job stalled': 'Verify the worker lease and prior activity before recovery.',
  'Dead letter': 'Review exhausted attempts and prior effects before any replay.',
  'Pickup failed': 'Compare the outbound record with the destination before retrying.',
  'Response failed': 'Check the response file and controls against the original delivery.',
  'Reservation mismatch': 'Pause release and verify the batch total and approval history.',
  'Bank confirmation pending': 'Check the original bank instruction. Do not issue another payout.',
  'Rejected payout on hold':
    'Finance reviewed the rejection. Keep the reservation on hold until a disposition is authorized.',
  'Bank payout rejected': 'Ask Finance to investigate the rejection. Keep the reservation on hold.',
  'Funding wait': 'Check available funds and the full reservation before retrying.',
  'Bank mismatch': 'Compare the bank amount and payment reference before settlement.',
  'Bank return': 'Verify the reversal and preserve the original payment history.',
  'Response rejected': 'Review the rejected 835 and its controls before any correction.',
  'Reconciliation overdue': 'Match the settlement, 835 total and acceptance before reconciling.',
  'Approval audit referral': 'Check signed specialist handoffs, approval and reservation. Keep payment and the 835 on hold until the records verify.',
  'Approval audit conflict':
    'Compare the approval and reservation with the signed records. Keep payment paused.',
  'Bank history conflict': 'Ask Finance to verify the payment and return against the statement.',
  'Remittance mismatch': 'Ask Operations to confirm the 835 and gateway reply.',
  'Acknowledgment mismatch': 'Ask Operations to compare the 837 receipt and intake responses.',
  'Comparison unverified':
    'Compare both archived claims with the signed review in the audit trail.',
  'Duplicate evidence mismatch':
    'Compare both 837 receipts, their acknowledgments and the reviewer decision before release.',
  '837 source unverified':
    'Compare the recorded claim with the original 837 and any corrected submission before resuming payment.',
  'Patient link mismatch':
    'Ask Operations to compare the original 837 with the patient registry before approval or payment.',
  'Reference mismatch': 'Ask the import owner to verify the original version.',
  'Schedule mismatch': 'Ask Pricing to verify the original rates.',
  'Roster mismatch': 'Ask Benefits to verify the original eligibility roster.',
};
export function nextStep(
  row: Pick<
    Alerts['rows'][number],
    'kind' | 'team' | 'sourceHold' | 'missingAcceptance' | 'responseProblem' | 'missingApproval'
  > & { missingActors?: unknown },
) {
  if (row.sourceHold)
    return 'Operations must verify the original 837 first. Keep the funds reserved and do not submit another payout.';
  if (row.missingAcceptance)
    return 'Locate the original 999. The recorded status lacks acceptance evidence.';
  if (row.responseProblem) return remittanceGuidance(row.responseProblem)[1];
  if (row.missingActors) return 'Check the original posting and audit trail. Keep payment paused.';
  if (row.missingApproval)
    return 'Keep payment paused. Ask Finance for the original approval list.';
  if (row.kind === 'Review overdue' && row.team !== 'Reviewer')
    return row.team === 'Operations'
      ? 'Check the failed pricing attempts with Engineering before replaying.'
      : 'Review the escalation and latest specialist note. Record the next step.';
  return recovery[row.kind];
}

export function jobEvidence(job: NonNullable<Alerts['rows'][number]['job']>) {
  const stage =
    job.status === 'READY'
      ? 'Waiting for a worker'
      : job.status === 'RUNNING'
        ? 'Worker has not finished'
        : 'Pricing stopped';
  const failure =
    job.lastFailure === 'LEASE_EXPIRED'
      ? 'Worker lease expired'
      : job.lastFailure === 'TRANSIENT'
        ? 'Temporary processing failure'
        : '';
  return stage + ' · Attempts used ' + job.attempts + ' of ' + job.limit +
    (failure ? ' · Last failure · ' + failure : '');
}
