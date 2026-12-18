import { payoutReview } from '@rez-claims/contracts';
import { rejectionReview, assess, type LocalRuns } from '@rez-claims/contracts';
import { reservationEvidence } from './reservationEvidence.js';

type Run = LocalRuns[number];
type Claim = Run['claims'][number];
export function pilotFollowUp(c: Claim, trigger: string) {
  const event = (action: string) => c.events.find((e) => e.action === action);
  const docs = c.documents.filter((d) => d.kind === '835');
  const doc = docs[0];
  const amount = c.review?.total;
  const problems: string[] = [];
  if (c.bankDispatch?.state === 'PENDING') problems.push('Check bank confirmation');
  if (c.bankDispatch?.state === 'REJECTED')
    problems.push(payoutReview(c) ? 'Keep rejected payout on hold' : 'Review rejected payout');
  if (c.bankIssue) problems.push('Check bank evidence');
  const pending = c.pendingReply;
  if (
    c.responseIssue || doc?.responseFailed ||
    (pending && (c.claim !== 'APPROVED' || c.remit !== 'SENT' || docs.length !== 1 ||
      !doc?.sent || doc.id !== pending.documentId || doc.requested || doc.response || doc.respondedAt))
  ) problems.push('Verify the 835 response');
  if (c.claim !== 'APPROVED') {
    if (
      c.payment !== 'NONE' ||
      c.remit !== 'NONE' ||
      docs.length ||
      c.events.some((e) =>
        ['APPROVE', 'RESERVE', 'INITIATE', 'SETTLE', 'RECONCILE', 'PAYMENT_RETURNED'].includes(
          e.action,
        ),
      )
    )
      problems.push('Payment activity before approval');
    return {
      problems,
      next: c.escalated
        ? 'Await specialist review'
        : c.claim === 'REJECTED'
          ? 'Review rejection'
          : c.claim === 'HELD'
            ? 'Investigate hold'
            : c.claim === 'QUEUED'
              ? 'Await processing'
              : 'Review price',
    };
  }
  const evidence = reservationEvidence(c.payment, amount ?? null, c.events);
  if (!evidence.valid || !amount || event('APPROVE')?.amount !== amount)
    problems.push('Verify approval and reservation');
  const started = ['INITIATED', 'SETTLED', 'RECONCILED'].includes(c.payment);
  const settled = ['SETTLED', 'RECONCILED'].includes(c.payment);
  const reconciled = c.payment === 'RECONCILED';
  const returned = event('PAYMENT_RETURNED');
  for (const [action, expected] of [
    ['INITIATE', started],
    ['SETTLE', settled],
  ] as const) {
    const entries = c.events.filter((e) => e.action === action);
    if (entries.length !== Number(expected) || (expected && entries[0]?.amount !== amount))
      problems.push(action === 'SETTLE' ? 'Verify settlement' : 'Verify transfer');
  }
  if (returned) {
    const review = event('RETURN_REVIEWED');
    problems.push(!c.bankIssue && review && review.evidence_ref === returned.evidence_ref &&
      review.amount === returned.amount && review.actor === 'simulated finance'
      ? 'Return reviewed · Unpaid · Finance follow-up required'
      : 'Review bank return');
  }
  if (event('BANK_MISMATCH') && !settled) problems.push('Resolve bank mismatch');
  const due = trigger === 'INITIATION' ? started : settled;
  if (!due) {
    if (c.remit !== 'NONE' || docs.length) problems.push('Check early remittance');
  } else if (
    docs.length !== 1 ||
    !doc?.summary ||
    doc.summary.amount !== amount ||
    doc.summary.trace !== c.id ||
    doc.summary.claim !== c.submission?.claimReference ||
    JSON.stringify(doc.summary.lines) !== JSON.stringify(c.review?.lines) ||
    doc.failed ||
    doc.sent !== (c.remit !== 'READY') ||
    (doc.sent && (!doc.sentAt || !doc.sha256 || !/^[a-f0-9]{64}$/.test(doc.sha256)))
  ) {
    problems.push('Check 835 delivery and totals');
  } else if (c.remit === 'REJECTED' || (doc.response && doc.response !== '999_ACCEPTED')) {
    problems.push(rejectionReview(c) ? 'Await 835 correction instructions' : 'Review rejected 835');
  } else if (
    (c.remit === 'ACKNOWLEDGED') !== (doc.response === '999_ACCEPTED') ||
    (c.remit === 'ACKNOWLEDGED' && (!doc.respondedAt || !event('999_ACCEPTED')))
  ) {
    problems.push('Match 835 acknowledgment');
  }
  if (reconciled !== !!event('RECONCILE') || (reconciled && c.remit !== 'ACKNOWLEDGED'))
    problems.push('Verify reconciliation');
  if (pending && !problems.length) {
    const reply = pending.response === '999_ACCEPTED' ? '999 acceptance'
      : pending.response === '999_REJECTED' ? '999 rejection' : 'TA1 rejection';
    const next = 'Operations · Confirm archived ' + reply +
      (settled ? '' : ' · Finance · Confirm settlement');
    return { problems, next };
  }
  const next = reconciled
    ? 'Reconciled'
    : c.payment === 'NONE'
      ? 'Reserve funds'
      : c.payment === 'AWAITING_FUNDS'
        ? 'Request funds'
        : c.payment === 'RESERVED'
          ? 'Initiate payment'
          : c.remit === 'READY'
            ? 'Await 835 publication'
            : !settled
              ? 'Confirm settlement'
              : c.remit === 'SENT'
                ? 'Await 835 response'
                : 'Reconcile payment';
  return { problems, next };
}
export function pilotEvidence(run: Run) {
  return assess(run).map((row) => {
    const current = row.c
      ? pilotFollowUp(row.c, run.trigger)
      : { problems: [], next: 'Await intake' };
    const issues = [...current.problems];
    if (row.status === 'Failed') issues.unshift('Verify scenario evidence');
    if (
      row.c &&
      run.reservationGroups?.some(
        (g) =>
          !g.verified &&
          (g.items.some((item) => item.id === row.c!.id) || g.observed.includes(row.c!.id)),
      )
    )
      issues.push('Check the payment batch');
    return {
      ...row,
      issues,
      next: issues.length
        ? issues.join(' · ')
        : row.status === 'Pending'
          ? 'Await processing'
          : current.next,
    };
  });
}
