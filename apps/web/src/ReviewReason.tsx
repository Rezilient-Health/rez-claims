import { PatientLinkEvidence, patientLinkSummary } from './PatientLinkEvidence.js';
import { ledgerHold, reservationHold } from './claimTasks.js';
import { remittanceGuidance } from './remittanceProblem.js';
import { QueueNavigation } from './queueNavigation.js';
import { useContext, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { exception, type CaseRow } from '@rez-claims/contracts';

type Note = [label: string, description: string, next: string];
// Display hints only. They never auto-assign a claim or grant access.
export function suggestedRoles(reasons: readonly string[]) {
  const options = new Set<'Benefits' | 'Pricing'>();
  for (const code of reasons) {
    if (
      [
        'MEMBER_NOT_FOUND',
        'NOT_ELIGIBLE_ON_DOS',
        'PROVIDER_NOT_ON_LIST',
        'ROSTER_MISMATCH',
      ].includes(code)
    )
      options.add('Benefits');
    if (
      [
        'SCHEDULE_MISMATCH',
        'CODE_NOT_ON_SCHEDULE',
        'AMBIGUOUS_CODE_MATCH',
        'BILLED_LESS_THAN_ALLOWED',
        'INPATIENT_METHOD_UNSET',
        'SCHEDULE_NOT_SIGNED',
        'UNSUPPORTED_BILL_TYPE',
        'BALANCE_ERROR',
        'SCHEDULE_NOT_EFFECTIVE',
        'UNSUPPORTED_RATE_OR_UNITS',
        'ZERO_PAY_REVIEW',
      ].includes(code)
    )
      options.add('Pricing');
  }
  return [...options];
}
export const notes: Record<string, Note> = {
  BANK_CONFIRMATION_PENDING: [
    'Check bank confirmation',
    'The payment instruction was authorized but the bank result is unknown.',
    'Finance can look up the existing instruction. Keep funds reserved and do not send another payment.',
  ],
  BANK_PAYOUT_REVIEWED: [
    'Keep rejected payout on hold',
    'Finance reviewed the rejected bank instruction. Funds remain reserved.',
    'Wait for an approved disposition. No payment or 835 was issued.',
  ],
  BANK_PAYOUT_REJECTED: [
    'Review rejected payout',
    'The bank rejected the payment instruction. The amount remains reserved.',
    'Finance should compare the original instruction and rejection. No payout or 835 was issued.',
  ],
  MISSING_BATCH_APPROVAL: [
    'Batch approval missing',
    'The original list of claims approved for this reservation is unavailable.',
    'Finance should compare the saved batch approval with each claim and the reserved total. Keep payment paused.',
  ],
  MISSING_PAYMENT_ACTOR: [
    'Posting identity missing',
    'The approval or reservation is missing the identity of the person who recorded it.',
    'Finance should check the original posting and audit trail. Keep payment paused until the identity is verified.',
  ],
  RESERVATION_MISMATCH: [
    'Reservation mismatch',
    'The reserved funds could not be verified against the approval and payment history.',
    'Finance should compare the original approval, amount and trace before releasing any funds.',
  ],
  APPROVAL_AUDIT_CONFLICT: [
    'Check approval audit',
    'The approval or reservation could not be verified against the audit trail.',
    'Finance should compare the reviewer approval, reservation and any payout authorization. Ask Operations to verify the signed records before continuing.',
  ],
  LEDGER_CONFLICT: [
    'Check run ledger',
    'The run ledger could not verify this payment or its funding.',
    'Finance should compare the original postings with claim history before continuing.',
  ],
  LEDGER_WAIT: [
    'Run funding paused',
    'Another posting in this run needs verification. This claim has no posting discrepancy of its own.',
    'Review the affected posting with Finance, then refresh this run before continuing.',
  ],
  BANK_HISTORY_CONFLICT: [
    'Check bank history',
    'The payment sequence, amount or bank reference conflicts with the recorded history.',
    'Ask Finance to compare the original bank statement with the settlement and any return. Keep reconciliation paused and do not repeat the payout.',
  ],
  REMITTANCE_MISMATCH: [
    'Check 835 response',
    'The remittance file, delivery record or gateway reply could not be verified.',
    'Ask Operations to match the 835 to its delivery and gateway history. Keep reconciliation paused and do not repeat the payment.',
  ],
  ACKNOWLEDGMENT_MISMATCH: [
    'Check acknowledgments',
    'An intake response is missing or conflicts with the receipt, claim outcome or delivery history.',
    'Ask Operations to compare the 837 receipt with the TA1 or the 999 and 277CA pair. Confirm delivery before retrying.',
  ],
  INVALID_SUBMISSION: [
    'Check original 837',
    'The saved claim could not be read. Its patient and service details are hidden.',
    'Ask Operations to verify the archived 837 before continuing.',
  ],
  PRIOR_STATUS_CHANGED: [
    'Prior claim changed',
    'The earlier claim or payment status changed after comparison.',
    'Review the previous finding alongside the current status. Saving a reassessment keeps the hold in place.',
  ],
  COMPARISON_UNVERIFIED: [
    'Comparison unverified',
    'The saved finding could not be verified against the claims and review history.',
    'Ask Operations to compare both archived claims with the signed review before using this finding.',
  ],
  DUPLICATE_EVIDENCE_MISMATCH: [
    'Check duplicate evidence',
    'The earlier claim, intake responses or separate encounter decision could not be verified.',
    'Ask Operations to compare both 837 receipts and acknowledgments with the recorded decision. Keep approval and payment paused.',
  ],
  SUBMISSION_MISMATCH: [
    'Verify original 837',
    'The stored claim could not be verified against the original submission. A corrected submission may be missing its link to the original run.',
    'Ask Operations to compare the receipt, service lines and any corrected submission. Keep approval and payment paused.',
  ],
  PATIENT_LINK_MISMATCH: [
    'Check patient link',
    'The patient, payer or receipt reference does not match the original submission.',
    'Ask Operations to compare the archived 837 with the patient registry. Keep approval and payment paused. Never use a shared subscriber ID to relink a patient.',
  ],
  ROSTER_MISMATCH: [
    'Eligibility needs verification',
    'The original eligibility roster or its link to this claim could not be verified.',
    'Ask Benefits to check the original roster and service dates.',
  ],
  SCHEDULE_MISMATCH: [
    'Fee schedule needs verification',
    'The stored rates or schedule link differ from the original import.',
    'Ask Pricing to verify the imported version and service rates.',
  ],
  REFERENCE_MISMATCH: [
    'Reference version needs verification',
    'The saved reference version could not be verified.',
    'Ask an administrator to check the original reference import.',
  ],
  INPATIENT_METHOD_UNSET: [
    'Inpatient pricing pending',
    'The claim requires an inpatient pricing method that has not been confirmed.',
    'Ask Pricing to verify the inpatient terms. Keep payment on hold until the method is approved.',
  ],
  SCHEDULE_NOT_SIGNED: [
    'Unsigned schedule',
    'The applicable fee schedule lacks the required sign-off.',
    'Ask Pricing to verify the signed version and its effective dates before repricing.',
  ],
  UNSUPPORTED_BILL_TYPE: [
    'Bill type needs review',
    'The facility bill type does not identify a supported pricing setting.',
    'Compare the bill type with the incoming 837 and confirm the setting with Pricing.',
  ],
  AI_DISAGREES: [
    'Pricing check differs',
    'The advisory check flagged a difference from the calculated result.',
    'Compare every flagged line with the rate and adjustment evidence. A reviewer must decide.',
  ],
  AI_LOW_CONFIDENCE: [
    'Manual verification needed',
    'The advisory check could not provide a reliable result.',
    'Use the original submission and pricing evidence to complete an independent review.',
  ],
  REFERENCE_UNAVAILABLE: [
    'Schedule unavailable',
    'The assigned schedule could not be verified.',
    'Confirm the imported version and its audit record with Admin.',
  ],
  SCHEDULE_NOT_EFFECTIVE: [
    'Rate dates differ',
    'The schedule does not cover the service date.',
    'Check the date on the service line and locate the applicable schedule with Pricing.',
  ],
  UNSUPPORTED_RATE_OR_UNITS: [
    'Rate or units need review',
    'The submitted units or rate basis cannot be priced using the current rules.',
    'Compare units and modifiers on the 837 with the schedule entry.',
  ],
  PAYER_MISMATCH: [
    'Different payer',
    'The payer on the claim differs from the configured destination.',
    'Verify the payer identifier and routing with the submitting partner.',
  ],
  INVALID_FILING_INDICATOR: [
    'Filing indicator issue',
    'The claim uses an unexpected filing indicator.',
    'Check the submitted indicator against the agreed submission requirements.',
  ],
  INVALID_CLAIM: [
    'Incomplete claim',
    'The submitted claim could not be validated.',
    'Review the received file and confirm the required fields with the submitting partner.',
  ],
  EXACT_DUPLICATE: [
    'Duplicate',
    'This is an exact duplicate. The claim reference, member, billing provider, dated services and charges match a prior submission.',
    'Compare the original receipt. A confirmed duplicate stays rejected with no payment or resubmission.',
  ],
  POTENTIAL_DUPLICATE: [
    'Possible duplicate',
    'An earlier submission for this member and billing provider shares the claim reference or the same dated services.',
    'Compare dates, services and correction references before confirming a separate visit.',
  ],
  REUSED_CONTROL: [
    'Control number reused',
    'A different file used the same interchange control number (ISA13) as an earlier submission.',
    'Compare both envelopes. Request a unique control number before resubmission.',
  ],
  INVALID_ISA: [
    'Invalid envelope',
    'The interchange header could not be validated.',
    'Inspect the 837 envelope and request a corrected file.',
  ],
  CHARGE_MISMATCH: [
    'Charges differ',
    'The amount billed differs from the sum of the service lines.',
    'Compare each service charge to the claim total.',
  ],
  INVALID_NPI_CHECKSUM: [
    'Invalid NPI',
    'The billing provider identifier failed its check digit validation.',
    'Verify the submitted digits and request a corrected identifier before checking the provider roster.',
  ],
  PROVIDER_NOT_ON_LIST: [
    'Provider missing',
    'The provider was not found on the applicable roster.',
    'Verify the billing NPI and roster effective dates.',
  ],
  NOT_ELIGIBLE_ON_DOS: [
    'Eligibility issue',
    'Eligibility requirements were not met on the service date.',
    'Check the coverage dates, employer and eligibility evidence.',
  ],
  MEMBER_NOT_FOUND: [
    'Member missing',
    'The submitted member could not be matched.',
    'Verify the member ID against the roster.',
  ],
  BILLED_LESS_THAN_ALLOWED: [
    'Below rate',
    'The billed charge is below the scheduled rate.',
    'Send to pricing for confirmation of the applicable contract rule.',
  ],
  AMBIGUOUS_CODE_MATCH: [
    'Multiple rates',
    'More than one schedule entry matches.',
    'Check the code, modifiers and service setting with pricing.',
  ],
  CODE_NOT_ON_SCHEDULE: [
    'Rate missing',
    'No applicable fee schedule entry was found.',
    'Verify the code, modifier and effective dates with pricing.',
  ],
  PRICING_REQUIRED: [
    'Pricing needed',
    'A final amount is unavailable.',
    'Resolve the open pricing issues before approval.',
  ],
  ZERO_PAY_REVIEW: [
    'Zero payment',
    'At least one service priced at zero.',
    'Confirm the zero-payment policy before proceeding.',
  ],
  JOB_EXHAUSTED: [
    'Pricing stopped',
    'The worker used all pricing attempts without recording a price.',
    'Operations should review the failed attempts with Engineering. Keep payment on hold and compare any linked runs before replaying.',
  ],
  BALANCE_ERROR: [
    'Out of balance',
    'The amounts do not balance.',
    'Verify billed, allowed and adjustment amounts.',
  ],
  'Bank return': [
    'Payment returned',
    'The bank returned a settled payment.',
    'Send the bank reference to finance for reconciliation.',
  ],
  'Delivery failed': [
    'Delivery failed',
    'A file transfer or response failed.',
    'Inspect the document and confirm delivery status before retrying.',
  ],
  'Gateway rejected': [
    'Response rejected',
    'The receiving gateway rejected the outbound submission.',
    'Inspect the acknowledgment with the integration team.',
  ],
  'Funding wait': [
    'Awaiting funds',
    'The funding account has insufficient funds.',
    'Confirm funding with finance before reserving again.',
  ],
  'Bank mismatch': [
    'Bank mismatch',
    'The bank amount differs from the approved amount.',
    'Verify the bank confirmation before recording a correction.',
  ],
  Escalated: [
    'Escalated',
    'A reviewer requested specialist review.',
    'Check the assigned team and internal notes.',
  ],
};
const red = new Set([
  'BANK_PAYOUT_REVIEWED',
  'BANK_PAYOUT_REJECTED',
  'APPROVAL_AUDIT_CONFLICT',
  'BANK_HISTORY_CONFLICT',
  'LEDGER_CONFLICT',
  'REMITTANCE_MISMATCH',
  'ACKNOWLEDGMENT_MISMATCH',
  'PATIENT_LINK_MISMATCH',
  'SUBMISSION_MISMATCH',
  'DUPLICATE_EVIDENCE_MISMATCH',
  'ROSTER_MISMATCH',
  'SCHEDULE_MISMATCH',
  'REFERENCE_MISMATCH',
  'EXACT_DUPLICATE',
  'REUSED_CONTROL',
  'INVALID_ISA',
  'Bank return',
  'Delivery failed',
  'Gateway rejected',
  'Bank mismatch',
  'JOB_EXHAUSTED',
  'BALANCE_ERROR',
]);
export const human = (value: string) =>
  value === 'NONE'
    ? 'Not started'
    : value.includes('_') || /^[A-Z]+$/.test(value)
      ? value.charAt(0) + value.slice(1).toLowerCase().replaceAll('_', ' ')
      : value;
export const label = (key: string) => notes[key]?.[0] ?? human(key);
export function reasons(row: CaseRow) {
  const primary = exception(row);
  return [
    ...new Set([
      ...(row.missingBatchApproval ? ['MISSING_BATCH_APPROVAL'] : []),
      ...(row.missingPaymentActor ? ['MISSING_PAYMENT_ACTOR'] : []),
      ...(row.reservationIssue && !row.missingBatchApproval && !row.missingPaymentActor
        ? ['RESERVATION_MISMATCH'] : []),
      ...(row.approvalAuditIssue
        ? ['APPROVAL_AUDIT_CONFLICT']
        : row.bankIssue
          ? ['BANK_HISTORY_CONFLICT']
          : []),
      ...(ledgerHold(row) ? [row.ledgerIssue ? 'LEDGER_CONFLICT' : 'LEDGER_WAIT'] : []),
      ...(row.responseIssue ? ['REMITTANCE_MISMATCH'] : []),
      ...(row.acknowledgmentIssue ? ['ACKNOWLEDGMENT_MISMATCH'] : []),
      ...(row.referenceIssues ?? []),
      ...(row.submissionIssue ? ['INVALID_SUBMISSION'] : []),
      ...(row.reassessmentPending ? ['PRIOR_STATUS_CHANGED'] : []),
      ...(row.comparisonIssue ? ['COMPARISON_UNVERIFIED'] : []),
      ...(primary && primary !== row.reasons.join(', ') ? [primary] : []),
      ...(row.remit === 'REJECTED' ? ['Gateway rejected'] : []),
      ...row.reasons,
    ]),
  ];
}
export function ReviewBadge({ row, open }: { row: CaseRow; open: () => void }) {
  const { origin, claimOrigin } = useContext(QueueNavigation);
  if (
    row.escalated &&
    !row.submissionIssue &&
    !row.comparisonIssue &&
    !reservationHold(row) &&
    !row.approvalAuditIssue &&
    !row.bankIssue &&
    !row.responseIssue &&
    !row.acknowledgmentIssue &&
    !row.referenceIssues?.length
  )
    return (
      <Link
        className="review-badge escalation-link"
        state={claimOrigin ?? origin}
        to={'/runs?batch=' + row.batch + '&claim=' + row.id}
      >
        Review escalation · {human(row.owner ?? 'Specialist')} ›
      </Link>
    );
  const codes = reasons(row);
  const first = codes[0];
  if (!first)
    return (
      <Link state={claimOrigin ?? origin} to={'/runs?batch=' + row.batch + '&claim=' + row.id}>
        {row.claim === 'REVIEW' ? 'Ready for review' : 'View claim'}
      </Link>
    );
  return (
    <button
      className={
        'review-badge ' + (row.claim === 'REJECTED' || red.has(first) ? 'critical' : 'attention')
      }
      onClick={open}
    >
      {first === 'PATIENT_LINK_MISMATCH' ? patientLinkSummary(row) : label(first)}
      {codes.length > 1 && <span> +{codes.length - 1}</span>}
      <span aria-hidden="true"> ›</span>
    </button>
  );
}
export function ReviewNote({ row, close }: { row: CaseRow; close: () => void }) {
  const { origin, claimOrigin } = useContext(QueueNavigation);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="received-file reviewer-note"
      aria-labelledby="review-note-title"
      onCancel={close}
    >
      <div className="popup-heading">
        <h2 id="review-note-title">Review reason</h2>
        <button type="button" className="claim-button" onClick={() => {
          ref.current?.close();
          close();
        }}>Close</button>
      </div>
      <p>{row.reference || row.receipt}</p>
      {reasons(row).map((code) => {
        if (code === 'PATIENT_LINK_MISMATCH' && row.patientLinkProblems?.length)
          return <PatientLinkEvidence key={code} claim={row} />;
        const note = code === 'REMITTANCE_MISMATCH'
          ? [label(code), ...remittanceGuidance(row.responseProblem)]
          : notes[code];
        return (
          <section key={code}>
            <h3>{label(code)}</h3>
            <p>{note?.[1] ?? 'This issue needs manual review.'}</p>
            <p>
              <strong>Next step</strong> ·{' '}
              {note?.[2] ?? 'Check the claim history and supporting evidence.'}
              {code === 'REMITTANCE_MISMATCH' && ' Keep reconciliation paused and do not repeat the payment.'}
            </p>
            <small>
              Internal code · <code>{code}</code>
            </small>
          </section>
        );
      })}
      {ledgerHold(row) && (
        <Link className="claim-button" state={{ fromReviewQueue: !!origin }}
          to={'/operations?tab=Payments&run=' + row.batch}>
          Review run ledger
        </Link>
      )}{' '}
      {(reservationHold(row) || row.approvalAuditIssue) && (
        <Link
          className="claim-button"
          state={{ fromReviewQueue: !!origin }}
          to={'/operations?tab=Payments&run=' + row.batch + '&claim=' + row.id}
        >
          Review payment evidence
        </Link>
      )}{' '}
      <Link className="claim-button" state={claimOrigin ?? origin} to={'/runs?batch=' + row.batch + '&claim=' + row.id}>
        Open claim history →
      </Link>
    </dialog>
  );
}
