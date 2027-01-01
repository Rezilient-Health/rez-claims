import type { claimTasks } from './claimTasks.js';

type Task = ReturnType<typeof claimTasks>[number];
type Partner = 'FinThrive' | 'WakeMed' | 'Payer' | 'Bank';
export type Path = {
  evidence: string;
  next: string;
  escalation: string;
  partner?: Partner;
  request?: string;
};

const internal = (evidence: string, next: string, escalation: string): Path => ({evidence,next,escalation});
const external = (partner: Partner, evidence: string, next: string, escalation: string, request: string): Path =>
  ({partner,evidence,next,escalation,request});

// These are investigation routes, never permission to execute a command or transmit data.
export function recoveryPaths(t: Task, reasons: readonly string[]): Path[] {
  if (t.stage === 'Complete') return [];
  if (t.setup) return [internal('Payer mapping, provider enrollment and destination', 'Verify the connection for this payer only.', 'Integration must correct the binding before Finance can reserve funds.')];
  switch (t.title) {
    case 'Check original 837':
    case 'Verify original 837':
      return [internal('Archive digest, original receipt and parsed claim',
        'Compare the archived 837 against the receipt and the stored claim. Check the service codes, units and billed amounts.',
        'Operations must verify the original archive and restore the correct reference. Preserve the disputed copy and keep payment on hold.'),
        external('FinThrive','Original 837, archive digest and receipt','Compare the archived payload to the original receipt. Preserve both versions.',
        'Operations must investigate any internal archive change. Contact FinThrive only if the original is unavailable.',
        'Please confirm the original submission controls and provide the archived source through the agreed secure channel. Do not resubmit for payment.')];
    case 'Verify approval audit':
      return [internal('Review revisions, signed handoffs, approval and reservation','Recover matching signed records and recheck the original claim.',
        'If unavailable, keep the hold. Operations must obtain a re-review decision from the control owner. Do not replace missing signatures.')];
    case 'Verify reservation evidence':
    case 'Verify run ledger':
    case 'Verify payment history':
      return [internal('Approval, batch membership, posting actors and bank trace','Match the original posting to its own approval and ledger.',
        'Finance must escalate unmatched entries to Operations for signed-record recovery. Do not reserve or pay again.')];
    case 'Review rejection':
      if (reasons.includes('EXACT_DUPLICATE')) return [internal('Prior receipt, claim reference and service lines',
        'Keep a confirmed duplicate rejected. Compare both encounters if disputed.',
        'Claims Review must verify a distinct encounter before considering a linked correction.')];
      if (reasons.includes('REUSED_CONTROL')) return [external('FinThrive','Both receipt times and interchange control numbers',
        'Compare both envelopes. Preserve the first receipt.', 'Integration must confirm the correction route before replay.',
        'Please verify the reused interchange control number and confirm the corrected file will use a unique control number.')];
      if (reasons.includes('INVALID_ISA')) return [external('FinThrive','Interchange header and recorded validation error',
        'Verify the envelope failure and any acknowledgment already issued.', 'Integration must confirm the corrected envelope and link it to this receipt.',
        'Please review the interchange header rejection and confirm the corrected submission controls and expected delivery time.')];
      return [internal('Rejection codes and source receipt','Identify the failing transaction or claim edit.', 'Integration must determine whether the sender or internal mapping requires correction before replay.')];
    case 'Verify acknowledgment':
    case 'Verify 999 acceptance': {
      const reply = t.title === 'Verify 999 acceptance';
      return [internal(reply ? 'Published 835 and archived 999 acceptance' : 'Inbound 837 and acknowledgment history',
        reply ? 'Match the original 999 to this 835 by delivery reference and controls. Pickup alone cannot confirm acceptance.'
          : 'Compare the intake result with the archived acknowledgment, control numbers and delivery history.',
        'Operations must recover the signed delivery records. Keep reconciliation paused. Do not manufacture a reply or repeat payment.'),
        external('FinThrive','Exchange controls and delivery reference',
          'Only request external confirmation if internal records cannot establish delivery.',
          'Integration must confirm the original exchange before considering retransmission.',
          reply ? 'Please confirm the disposition of the referenced 835 and supply the original acknowledgment through the agreed secure channel. Do not retransmit the claim.'
            : 'Please confirm the original interchange controls and acknowledgment delivery status. Do not resubmit the claim.')];
    }
    case 'Review failed delivery':
    case 'Publish acknowledgments':
    case 'Publish 835':
    case 'Verify response':
    case 'Verify 835 delivery':
    case 'Confirm archived 835 reply':
    case 'Match 835 response':
    case 'Investigate rejected 835':
    case 'Await corrected 835 instructions':
    case 'Verify 835 history':
      return [external('FinThrive','Control numbers, delivery log, pickup evidence and latest response',
        'Match the archived acknowledgment to the delivery. For a rejection, isolate the reported error. For a missing reply, check the agreed response window.',
        'Integration must confirm receipt and retry eligibility before any replay. Route amount differences to Finance. Never retry the payment.',
        'Please confirm receipt, pickup time and acknowledgment status for the referenced exchange. If rejected, provide the reason and accepted correction procedure. Please do not retransmit yet.')];
    case 'Check funding':
      return [external('Payer','Funding account, cleared balance, reservations and request history',
        'Confirm the shortfall and look for an existing request. Count only cleared deposits.',
        'Finance must confirm the payer and funding authority. Keep the payment held.',
        'Please confirm the status of the referenced funding request and expected clearing date. This is a status inquiry only.')];
    case 'Verify settlement':
    case 'Check bank confirmation':
    case 'Keep rejected payout on hold':
    case 'Review rejected payout':
    case 'Follow up on return':
      return [external('Bank','Payment trace, original instruction and bank statement',
        'Look up the existing instruction. Compare the result to the ledger and any return.',
        'Finance must reconcile conflicting evidence before considering another instruction.',
        'Please confirm the final status, settlement or return date and reason for the existing instruction. Do not initiate a new payment.')];
  }
  if (t.stage === 'Review' || t.stage === 'Escalation') {
    if (t.team === 'admin') return [internal('Original receipt, job attempts and reference history',
      'Check the source and failed processing stage before retrying.', 'Operations must restore verified evidence or escalate the incident to the service owner.')];
    const paths: Path[] = [];
    if (reasons.some(r => ['PROVIDER_NOT_ON_LIST','NOT_ELIGIBLE_ON_DOS','MEMBER_NOT_FOUND','ROSTER_MISMATCH'].includes(r))) {
      const provider = reasons.includes('PROVIDER_NOT_ON_LIST');
      paths.push(external('Payer',provider ? 'Billing provider and dated roster' : 'Dated eligibility, dependent link and employer group',
        provider ? 'Compare provider participation on each service date.' : 'Check eligibility on each service date. A missing match does not prove noncoverage.',
        'Benefits must obtain dated confirmation from the authorized source. Keep the claim held until the evidence is verified.',
        provider ? 'Please confirm provider participation on the service date and supply the effective roster version.' :
          'Please confirm coverage, employer group and effective dates through the agreed eligibility channel.'));
    }
    if (reasons.includes('POTENTIAL_DUPLICATE')) paths.push(external('WakeMed','Prior and current encounters, dates and lines',
      'Compare both submissions and determine whether this is a correction or a separate encounter.',
      'Claims Review must obtain source confirmation if the encounters cannot be distinguished.',
      'Please confirm whether these submissions represent separate encounters, a correction or a duplicate.'));
    if (reasons.some(r => ['CODE_NOT_ON_SCHEDULE','AMBIGUOUS_CODE_MATCH','SCHEDULE_NOT_EFFECTIVE','UNSUPPORTED_RATE_OR_UNITS','ZERO_PAY_REVIEW','BILLED_LESS_THAN_ALLOWED','PRICING_REQUIRED'].includes(r)))
      paths.push(internal('Service code, modifiers, units, dated schedule and plan provision',
        'Compare the submitted service against the approved schedule and verify the applicable reimbursement rule.',
        'Finance · Pricing must obtain the signed rate or Benefits must confirm the plan provision. Missing rates never authorize a denial.'));
    if (reasons.some(r=>['CODE_NOT_ON_SCHEDULE','UNSUPPORTED_RATE_OR_UNITS','BALANCE_ERROR'].includes(r)))
      paths.push(external('WakeMed','Submitted line and source coding discrepancy',
        'Use only if the submitted coding itself is in question. Keep internal schedule gaps with Pricing.',
        'Claims Review coordinates a source correction with Revenue Integrity. Preserve the original 837.',
        'Please verify the submitted service code, modifiers and units. If a correction is required, confirm the linked correction reference.'));
    if (paths.length) return paths;
    return [internal('Claim lines, review history and effective reference versions','Verify the outstanding review finding against the source.',
      'Route coverage to Benefits and reimbursement to Finance · Pricing. Keep disputed findings held.')];
  }
  if (t.stage === 'Remittance') return [internal('Submitted service lines and archived 835','Verify service adjustments and linked review history.',
    'Integration must refer unresolved line differences to Finance before delivery.')];
  if (t.stage === 'Intake') return [internal('Receipt, file controls and processing history','Check worker progress and original source integrity.',
    'Integration must investigate missing or exhausted jobs before a controlled retry.')];
  return [internal('Approved amount, payer account, payee and ledger','Verify the current payment stage and reconcile prior instructions.',
    'Finance must investigate any discrepancy. Require human authorization for payment.')];
}
