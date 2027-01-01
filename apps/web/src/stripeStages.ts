import type { CaseRow, PaymentSetupBoard, Transaction } from '@rez-claims/contracts';

export const paymentLabels = {
  waiting: 'Awaiting transfer',
  transferred: 'Transferred',
  paid: 'Paid out',
  settled: 'Settled',
  review: 'Needs review',
} as const;

type Stage = keyof typeof paymentLabels;
type Placement = { stage: Stage; reason: string };
type Route = PaymentSetupBoard[number];

function classify(row: CaseRow, routes: Route[], entries: Transaction[]): Placement {
  const review = (reason: string): Placement => ({ stage: 'review', reason });
  const route = routes[0];
  const stripe = route?.stripe;
  if (routes.length !== 1 || !stripe || stripe.offline || !route)
    return review('Verify payment connection');
  if (
    row.amount !== stripe.amount ||
    row.patientLinkProblems?.length ||
    row.submissionIssue ||
    (row.financeGroup && row.financeGroup.id !== route.provisionedGroup)
  )
    return review('Check claim amount and organization');
  if (row.returned || entries.some((e) => e.kind === 'PAYMENT_RETURNED'))
    return review('Payment returned');
  if (
    row.bankIssue ||
    row.ledgerIssue ||
    row.reservationIssue ||
    row.approvalAuditIssue ||
    entries.some(
      (e) =>
        e.discrepancy ||
        e.cents !== stripe.amount ||
        e.adapter !== 'stripe-connect-test' ||
        e.connection !== route.id ||
        e.schedule !== stripe.schedule ||
        e.organization !== route.organization ||
        e.groupId !== route.provisionedGroup ||
        e.payer !== stripe.payer,
    )
  )
    return review('Verify claim and ledger evidence');
  const events = stripe.events;
  if (stripe.recovery && !events.length) return review('Check payment history');
  if (
    events.some((e) => e.stage === 'failed' || e.stage === 'canceled') ||
    row.dispatchOutcome === 'REJECTED'
  )
    return review('Investigate failed payment');
  if (
    !events.length &&
    ['NONE', 'AWAITING_FUNDS'].includes(row.payment) &&
    !entries.length &&
    !row.dispatchOutcome
  )
    return { stage: 'waiting', reason: 'Awaiting reservation' };
  if (!stripe.bound || !entries.some((e) => e.kind === 'PAYMENT_RESERVED'))
    return review('Verify reservation');
  if (!events.length && entries.length === 1 && row.payment === 'RESERVED' && !row.dispatchOutcome)
    return { stage: 'waiting', reason: 'Reserved' };
  if (
    new Set(events.map((e) => e.stage)).size !== events.length ||
    new Set(entries.map((e) => e.kind)).size !== entries.length ||
    new Set(events.flatMap((e) => (e.reference?.startsWith('po_') ? [e.reference] : []))).size > 1 ||
    entries.some((e) => e.kind === 'PAYMENT_INITIATED') !==
      ['INITIATED', 'SETTLED', 'RECONCILED'].includes(row.payment)
  )
    return review('Check payment history');
  if (stripe.recovery) {
    if (events.length !== 1 || events[0]?.stage !== 'sending' || row.payment !== 'RESERVED' ||
        entries.length !== 1 || row.dispatchOutcome)
      return review('Check payment history');
    const reasons = {
      review: 'Finance · Match the Stripe rejection to the original transfer',
      rejected: 'Transfer rejected · Verify recipient and funding before a new authorization',
      retrying: 'Replacement unconfirmed · Check Stripe status without resending',
      retry_rejected: 'Replacement rejected · Integration must reconcile both attempts',
    };
    return review(reasons[stripe.recovery.stage]);
  }
  const transfer = events.find((e) => e.stage === 'transferred');
  if (!transfer?.reference?.startsWith('tr_') || !events.some((e) => e.stage === 'sending'))
    return review('Transfer unconfirmed · Verify the original request');
  const paid = events.find((e) => e.stage === 'paid');
  const settled = entries.find((e) => e.kind === 'PAYMENT_SETTLED');
  if (!paid && !settled && ['RESERVED', 'INITIATED'].includes(row.payment))
    return {
      stage: 'transferred',
      reason:
        transfer.reference +
        ' · ' +
        (events.some((e) => e.stage === 'paying') ? 'Awaiting bank confirmation' : 'Awaiting payout'),
    };
  if (!paid?.reference?.startsWith('po_') || !events.some((e) => e.stage === 'paying'))
    return review('Verify payout confirmation');
  if (!settled && ['RESERVED', 'INITIATED'].includes(row.payment))
    return { stage: 'paid', reason: paid.reference + ' · Awaiting ledger settlement' };
  if (
    row.dispatchOutcome !== 'ACCEPTED' ||
    !settled?.bankReference ||
    !entries.some((e) => e.kind === 'PAYMENT_INITIATED') ||
    !['RECONCILED', 'SETTLED'].includes(row.payment)
  )
    return review('Check settlement evidence');
  return {
    stage: 'settled',
    reason:
      paid.reference + ' · ' + (row.payment === 'RECONCILED' ? 'Reconciled' : 'Awaiting reconciliation'),
  };
}

// Each approved claim appears once. Never infer a Stripe movement from a
// reservation, the platform balance, a different run or an offline adapter.
export function stripeStages(rows: CaseRow[], board: PaymentSetupBoard, entries: Transaction[]) {
  const routes = groupBy(
    board.filter(
      (r) =>
        r.provider === 'stripe-connect-test' &&
        r.stripe &&
        (r.current || r.stripe.bound || r.stripe.events.length),
    ),
    (r) => r.account + '/' + r.stripe!.claim,
  );
  const postings = groupBy(entries, (t) => t.batch + '/' + t.claim);
  return rows.flatMap((row) => {
    const key = row.batch + '/' + row.id;
    const matches = routes.get(key);
    if (row.claim !== 'APPROVED' || !matches?.some((r) => r.stripe?.offline === false)) return [];
    return [{ row, ...classify(row, matches, postings.get(key) ?? []) }];
  });
}

function groupBy<T>(rows: T[], key: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    const group = groups.get(id);
    if (group) group.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}

// The claims journal includes historical local runs. These stages describe
// ledger postings only and cannot stand in for provider transfer evidence.
export const journalLabels = {
  waiting: 'Approved',
  reserved: 'Reserved',
  initiated: 'Initiated',
  settled: 'Settled',
  review: 'Needs review',
} as const;

export function journalStages(rows: CaseRow[], entries: Transaction[]) {
  const postings = groupBy(entries, (t) => t.batch + '/' + t.claim);
  return rows
    .filter((row) => row.claim === 'APPROVED')
    .map((row) => {
      const records = postings.get(row.batch + '/' + row.id) ?? [];
      const review = (reason: string) => ({ row, stage: 'review' as const, reason });
      if (row.returned || records.some((r) => r.kind === 'PAYMENT_RETURNED'))
        return review('Returned payment');
      if (
        row.amount === null ||
        row.bankIssue ||
        row.reservationIssue ||
        row.approvalAuditIssue ||
        row.ledgerIssue ||
        row.dispatchOutcome === 'REJECTED' ||
        row.dispatchOutcome === 'PENDING' ||
        records.some((r) => r.discrepancy || r.cents !== row.amount)
      )
        return review('Check payment evidence');
      const count = ['NONE', 'AWAITING_FUNDS'].includes(row.payment)
        ? 0
        : row.payment === 'RESERVED'
          ? 1
          : row.payment === 'INITIATED'
            ? 2
            : ['SETTLED', 'RECONCILED'].includes(row.payment)
              ? 3
              : -1;
      const kinds = ['PAYMENT_RESERVED', 'PAYMENT_INITIATED', 'PAYMENT_SETTLED'];
      if (
        count !== records.length ||
        kinds.slice(0, count).some((k) => !records.some((r) => r.kind === k))
      )
        return review('Check posting history');
      if (count === 3)
        return {
          row,
          stage: 'settled' as const,
          reason: row.payment === 'RECONCILED' ? 'Reconciled' : 'Settlement recorded',
        };
      if (count === 2) return { row, stage: 'initiated' as const, reason: 'Awaiting settlement' };
      if (count === 1) return { row, stage: 'reserved' as const, reason: 'Funds reserved' };
      return {
        row,
        stage: 'waiting' as const,
        reason: row.payment === 'AWAITING_FUNDS' ? 'Funding needed' : 'Awaiting reservation',
      };
    });
}
