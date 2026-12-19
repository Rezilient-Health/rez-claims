import { payoutReview, pendingRemittanceReply } from '@rez-claims/contracts';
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
  const pending = pendingRemittanceReply(c);
  if (c.responseIssue || doc?.responseFailed || (c.pendingReply && !pending))
    problems.push('Verify the 835 response');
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
  const confirmReply = pending && !problems.length;
  if (returned) {
    const review = event('RETURN_REVIEWED');
    const verified = !c.bankIssue && review && review.evidence_ref === returned.evidence_ref &&
      review.amount === returned.amount && review.actor === 'simulated finance';
    problems.unshift(verified
      ? 'Return reviewed · Unpaid · Finance follow-up required'
      : 'Review bank return');
  }
  if (confirmReply) {
    const reply = pending.response === '999_ACCEPTED' ? '999 acceptance'
      : pending.response === '999_REJECTED' ? '999 rejection' : 'TA1 rejection';
    const next = 'Operations · Confirm archived ' + reply +
      (settled ? '' : ' · Finance · Confirm settlement');
    if (returned) problems.push(next);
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
// Report-local numbers let reviewers compare members without exporting bank traces.
function reservationBatch(run: Run, claim: Claim) {
  const reserve = claim.events.find((e) => e.action === 'RESERVE');
  const groups = run.reservationGroups ?? [];
  const matches = groups.filter((group) =>
    group.trace === reserve?.evidence_ref || group.observed.includes(claim.id) ||
    group.items.some((item) => item.id === claim.id));
  const group = matches[0];
  if (!group && !reserve?.evidence_ref) return null;
  if (!group || matches.length !== 1 || !group.verified || group.trace !== reserve?.evidence_ref ||
      !group.observed.includes(claim.id) ||
      !group.items.some((item) => item.id === claim.id && item.amount === reserve.amount &&
        item.amount === claim.review?.total) ||
      group.items.reduce((sum, item) => sum + item.amount, 0) !== group.total)
    return { verified: false } as const;
  return {
    verified: true, number: groups.indexOf(group) + 1,
    claims: group.items.length, approvedCents: group.total,
  } as const;
}

export function pilotEvidence(run: Run) {
  return assess(run).map((row) => {
    const current = row.c
      ? pilotFollowUp(row.c, run.trigger)
      : { problems: [], next: 'Await intake' };
    const issues = [...current.problems];
    if (row.status === 'Failed') issues.unshift('Verify scenario evidence');
    const reservation = row.c ? reservationBatch(run, row.c) : null;
    if (reservation && !reservation.verified) issues.push('Check the payment batch');
    const files = row.c?.documents.filter((doc) => doc.kind === '835') ?? [];
    const file = files[0];
    const code = file?.response;
    const reply = files.length === 1 && file?.sent && file.respondedAt &&
      !row.c?.responseIssue && !file.responseFailed && file.summary?.trace === row.c?.id &&
      (code === '999_ACCEPTED' ? row.c?.remit === 'ACKNOWLEDGED'
        : (code === '999_REJECTED' || code === 'TA1_REJECTED') && row.c?.remit === 'REJECTED') &&
      row.c?.events.filter((event) => event.action === code).length === 1 ? code : null;
    if (code && !reply && !issues.includes('Verify the 835 response'))
      issues.push('Verify the 835 response');
    return {
      ...row,
      reservation,
      reply,
      issues,
      next: issues.length
        ? issues.join(' · ')
        : row.status === 'Pending'
          ? 'Await processing'
          : current.next,
    };
  });
}
