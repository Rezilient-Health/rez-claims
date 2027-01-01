import { patientLinkGuidance } from './PatientLinkEvidence.js';
import { localLedgerHold, exchangeReview, duplicateClosed } from './claimTasks.js';
import { payoutReview, pendingRemittanceReply } from '@rez-claims/contracts';
import { rejectionReview } from '@rez-claims/contracts';
import { traceBlocked } from './ReservationGroups.js';
import { type LocalRuns } from '@rez-claims/contracts';
import { label, notes, human } from './ReviewReason.js';
import { money } from './demoModel.js';
type Batch = LocalRuns[number];
type Claim = Batch['claims'][number];
export function journey(c: Claim, b: Batch) {
  const rejected = c.claim === 'REJECTED',
    approved = c.claim === 'APPROVED',
    held = c.claim === 'HELD';
  const returned = c.events.some((e) => e.action === 'PAYMENT_RETURNED');
  const ledgerHold = !!localLedgerHold(c, b);
  const settled = ['SETTLED', 'RECONCILED'].includes(c.payment);
  const blocked = traceBlocked(b, c.id);
  const missingComparison =
    c.referenceIssues?.includes('DUPLICATE_EVIDENCE_MISMATCH') ||
    (c.scenario === 'possible-duplicate' && !c.duplicateOf);
  const issues = c.referenceIssues ?? [];
  const eligibilityIssue =
    issues.includes('PATIENT_LINK_MISMATCH') ||
    issues.includes('ROSTER_MISMATCH') ||
    issues.includes('REFERENCE_MISMATCH');
  const rateIssue = issues.includes('SCHEDULE_MISMATCH') || issues.includes('REFERENCE_MISMATCH');
  const finished =
    !ledgerHold &&
    !missingComparison &&
    !c.bankIssue &&
    !c.responseIssue &&
    !c.acknowledgmentIssue &&
    !issues.length &&
    !blocked &&
    c.payment === 'RECONCILED' &&
    !returned;
  const reserved = settled || ['INITIATED', 'RESERVED'].includes(c.payment);
  const sent = ['SENT', 'ACKNOWLEDGED', 'REJECTED'].includes(c.remit);
  const failed = c.documents.find((d) => d.failed || d.responseFailed);
  const bankHold =
    c.bankDispatch?.state === 'REJECTED'
      ? payoutReview(c)
        ? 'BANK_PAYOUT_REVIEWED'
        : 'BANK_PAYOUT_REJECTED'
      : c.bankDispatch?.state === 'PENDING'
        ? 'BANK_CONFIRMATION_PENDING'
        : undefined;
  const paused =
    ledgerHold ||
    !!bankHold ||
    c.bankIssue ||
    missingComparison ||
    c.responseIssue ||
    c.acknowledgmentIssue ||
    issues.length > 0 ||
    blocked ||
    c.escalated ||
    held ||
    rejected ||
    returned ||
    failed ||
    c.payment === 'AWAITING_FUNDS' ||
    c.remit === 'REJECTED';
  const badFile = c.reasons.some((r) => ['INVALID_ISA', 'REUSED_CONTROL'].includes(r));
  const settle = ['Settle funds', settled] as const;
  const steps: (readonly [string, boolean])[] = [
    ['Receive 837', true],
    ['Validate file', !badFile && !issues.includes('SUBMISSION_MISMATCH') && !c.acknowledgmentIssue],
    ['Accept claim', !rejected],
    ['Verify eligibility', !eligibilityIssue && !!c.review?.eligible],
    ['Price services', !rateIssue && c.review?.total != null],
    ['Review claim', approved && !missingComparison],
    ['Reserve funds', reserved],
    [bankHold ? notes[bankHold]![0] : 'Initiate payout', settled || c.payment === 'INITIATED'],
    ...(b.trigger === 'SETTLEMENT' ? [settle] : []),
    ['Send 835', sent],
    ['Match response', !c.responseIssue && c.remit === 'ACKNOWLEDGED'],
    ...(b.trigger === 'SETTLEMENT' ? [] : [settle]),
    ['Reconcile', finished],
  ];
  if (duplicateClosed(c) && !blocked && !failed && !c.bankIssue && !c.approvalAuditIssue)
    return {steps:[...steps.slice(0,2),['Duplicate confirmed',true] as const],current:-1,
      title:'Duplicate review complete',next:'The duplicate remains rejected. No payment or 835 is due for this submission.',
      finished:true,paused:false};
  const current = steps.findIndex((x) => !x[1]);
  const reason = c.reasons[0] ?? '';
  function guide(): [string, string] {
    if (issues.includes('PATIENT_LINK_MISMATCH')) {
      const [title, , step] = notes.PATIENT_LINK_MISMATCH!;
      return [title, patientLinkGuidance(c) ?? step];
    }
    if (issues.includes('SUBMISSION_MISMATCH')) {
      const [title, , step] = notes.SUBMISSION_MISMATCH!;
      return [title, step];
    }
    if (c.acknowledgmentIssue) {
      const [title, , step] = notes.ACKNOWLEDGMENT_MISMATCH!;
      return [title, [step, ...issues.map((reason) => notes[reason]?.[2])].join(' ')];
    }
    if (missingComparison)
      return ['Check duplicate evidence', notes.DUPLICATE_EVIDENCE_MISMATCH![2]];
    if (c.approvalAuditIssue) {
      const [title, , next] = notes.APPROVAL_AUDIT_CONFLICT!;
      return [title, next];
    }
    if (c.bankIssue) return [notes.BANK_HISTORY_CONFLICT![0], notes.BANK_HISTORY_CONFLICT![2]];
    if (bankHold) return [notes[bankHold]![0], notes[bankHold]![2]];
    if (c.responseIssue)
      return [
        'Check 835 response',
        'Ask Operations to compare the original 835 with the delivery journal and gateway reply. Reconciliation is paused.',
      ];
    if (issues.length)
      return [
        issues.length > 1 ? 'Reference data needs verification' : label(issues[0]!),
        issues.map((reason) => notes[reason]?.[2]).join(' '),
      ];
    if (blocked && exchangeReview(c,'Verify reservation evidence')?.current)
      return ['Check reservation evidence', 'Operations must verify the original batch before Finance can continue.'];
    if (blocked)
      return [
        'Finance review required',
        'Payment actions are paused. Ask Finance to verify this batch against the original approval.',
      ];
    if (returned && pendingRemittanceReply(c))
      return [
        'Payment returned · 835 reply pending',
        'Operations must confirm the archived reply against the sent 835. Finance follows up on the unpaid claim separately.',
      ];
    if (returned && c.remit === 'REJECTED')
      return [
        'Payment returned · 835 rejected',
        (c.events.some((event) => event.action === 'RETURN_REVIEWED')
          ? 'Finance verified the return. The claim remains unpaid. '
          : 'Finance must verify the return. ') +
          (rejectionReview(c)
            ? 'Operations is awaiting correction instructions from FinThrive.'
            : 'Operations must review the rejected 835 separately.'),
      ];
    if (returned)
      return [
        'Payment returned',
        c.events.some((e) => e.action === 'RETURN_REVIEWED') && !c.bankIssue
          ? 'Finance matched the full return. The claim is unpaid. No replacement payment has been authorized.'
          : 'Review the settlement and return with Finance before considering another payment.',
      ];
    if (failed)
      return [
        'Delivery needs attention',
        'Check the failed document under Files and history before retrying.',
      ];
    if (c.escalated)
      return [
        'Escalated to ' + human(c.owner ?? 'specialist'),
        'Approval paused. Review the request and record your findings before returning this claim.',
      ];
    if (rejected)
      return [label(reason), notes[reason]?.[2] ?? 'Review the source file before resubmission.'];
    if (c.documents.some((d) => !d.sent && d.kind !== '835'))
      return [
        'Sending acknowledgments',
        'Review becomes available once the intake responses have been delivered.',
      ];
    if (held)
      return [
        label(reason),
        notes[reason]?.[2] ?? 'Check the supporting evidence and assign a reviewer below.',
      ];
    if (c.claim === 'REVIEW')
      return [
        'Confirm pricing',
        'Verify eligibility and the service amounts below. Approve the price or use Review team to escalate.',
      ];
    if (ledgerHold)
      return [
        'Payment on hold',
        'Ask Finance to verify the run ledger before continuing. The original claim and payment history are available below.',
      ];
    if (finished)
      return ['Reconciled', 'The payment and remittance match. No further action is needed.'];
    if (c.payment === 'NONE')
      return [
        'Reserve funds',
        'The price is approved. Check the payer balance before reserving the payable amount.',
      ];
    if (c.payment === 'AWAITING_FUNDS')
      return [
        'Funding needed',
        b.funded
          ? 'Recheck the available balance.'
          : 'Fund the payer account before reserving funds.',
      ];
    if (c.payment === 'RESERVED')
      return [
        'Initiate payout',
        'Funds are reserved. Start the transfer to the approved payee on the employer’s behalf.',
      ];
    if (c.remit === 'REJECTED')
      return [
        'Remittance rejected',
        rejectionReview(c)
          ? 'Operations reviewed the rejection. Await correction instructions. Reconciliation remains blocked.'
          : 'Review the response with the exchange team. Reconciliation is blocked.',
      ];
    if (c.payment === 'INITIATED' && c.events.some((e) => e.action === 'BANK_MISMATCH'))
      return ['Check settlement', 'Verify the bank reference and confirm the corrected amount.'];
    if (c.remit === 'SENT')
      return [
        'Match the 835 response',
        'Check the remittance and record the acknowledgment. A rejected response blocks reconciliation.',
      ];
    if (c.payment === 'INITIATED')
      return ['Confirm settlement', 'Record the bank confirmation for this payout.'];
    if (c.remit === 'ACKNOWLEDGED')
      return [
        'Reconcile payment',
        'Match the bank settlement to the accepted 835 to close this claim.',
      ];
    return [
      'Sending remittance',
      'The worker will publish the 835. The next action appears when delivery is confirmed.',
    ];
  }
  const [title, next] = guide();
  return { steps, current, title, next, finished, paused };
}
export function JourneySteps({ claim, batch }: { claim: Claim; batch: Batch }) {
  const { steps, current } = journey(claim, batch);
  const list = (
    <ol>
      {steps.map(([name, done], i) => (
        <li
          key={name}
          aria-current={current === i ? 'step' : undefined}
          className={done ? 'done' : current === i ? 'current' : ''}
        >
          <span>{done ? '✓' : i + 1}</span>
          {name}
        </li>
      ))}
    </ol>
  );
  return (
    <section className="panel flow-steps">
      <h2>Claim flow</h2>
      {list}
      <details className="compact-flow">
        <summary>
          {current === -1
            ? 'Claim flow complete'
            : 'Step ' + (current + 1) + ' of ' + steps.length + ' · ' + steps[current]?.[0]}
        </summary>
        {list}
      </details>
    </section>
  );
}
export function JourneyHeader({ claim: c, batch, children }: { claim: Claim; batch: Batch; children: React.ReactNode }) {
  const { title, finished, paused } = journey(c, batch);
  const amount = c.review?.total;
  const kind = c.submission?.type === '837I' ? 'Institutional' : c.submission ? 'Professional' : 'File intake';
  const scenario = c.scenario.replaceAll('-', ' ');
  return (
    <>
      <div className="claim-id-tools">
        <div>
          <span className="eyebrow">Claim {c.id.slice(0, 8).toUpperCase()} · {c.submission?.type ?? '837'}</span>
          <div className="claim-origin">
            {kind}{scenario !== kind.toLowerCase() && ' · ' + scenario} · Received{' '}
            {new Date(c.events[0]?.at ?? batch.createdAt).toLocaleDateString('en-US', {
              month: 'short', day: 'numeric', year: 'numeric',
            })}
          </div>
        </div>
      </div>
      <div className="case-caption">
        <h2 aria-live="polite">{title}</h2>
        <span className={'badge ' + (paused ? 'tone0' : finished ? 'tone3' : 'tone1')}>
          <i />
          {finished
            ? 'Complete'
            : c.escalated
              ? 'Escalated'
              : paused
                ? 'Needs attention'
                : c.claim === 'REVIEW'
                  ? 'Ready for review'
                  : 'In progress'}
        </span>
      </div>
      {children}
      <div className={c.owner && !c.approvalAuditIssue ? 'case-facts' : 'case-facts no-assignee'}>
        <div>
          Billed<b>{c.submission ? money(c.submission.billedCents) : '—'}</b>
        </div>
        <div>
          {c.referenceIssues?.length ? 'Recorded payable' : 'Payable'}
          <b>{amount == null ? 'Pending' : money(amount)}</b>
        </div>
        <div>
          Eligibility
          <b>
            {c.referenceIssues?.some((issue) => issue !== 'SCHEDULE_MISMATCH')
              ? 'Check required'
              : !c.review
                ? 'Not verified'
                : c.review.eligible
                  ? 'Verified'
                  : 'Check required'}
          </b>
        </div>
        {c.owner && !c.approvalAuditIssue && <div>Assigned to<b>{human(c.owner)}</b></div>}
      </div>
    </>
  );
}
