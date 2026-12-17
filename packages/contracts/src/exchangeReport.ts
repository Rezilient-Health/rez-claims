import { exchangeScenarios, scenarios, type LocalRuns } from './localRun.js';

// Review recorded evidence only. No fresh reads of the bucket, credentials or raw files.
export function exchangeReport(batch: LocalRuns[number]) {
  if (!batch.s3Demo) throw Error('NOT_EXCHANGE_BATCH');
  const issues = new Set<string>();
  const expected =
    batch.expectedClaims === exchangeScenarios.length ? exchangeScenarios : scenarios;
  const objects = new Map(batch.objects.map((o) => [o.key, o]));
  if (!batch.ready || batch.problem) issues.add('RUN_INCOMPLETE');
  if (batch.objects.some((o) => !o.verified)) issues.add('UNVERIFIED_OBJECT');
  if (
    expected.some((s) => !batch.claims.some((c) => c.scenario === s)) ||
    batch.claims.length !== expected.length
  )
    issues.add('MISSING_SCENARIO');
  let reserved = 0,
    paid = 0,
    reconciled = 0;
  const rows = batch.claims.map((c) => {
    const checks = new Set<string>();
    function checkInput(name: string, sha?: string) {
      const input = objects.get('rez-claims-demo/exchange/inbound/' + batch.id + '/' + name);
      const work = 'rez-claims-demo/processing/' + batch.id + '/';
      const staged = objects.get(work + name);
      const raw = objects.get('rez-claims-demo/archive/raw/' + input?.sha256 + '.bin');
      if (
        !input?.verified ||
        !staged?.verified ||
        !raw?.verified ||
        !objects.get(work + name + '.receipt.json')?.verified ||
        raw.sha256 !== input.sha256 ||
        staged.sha256 !== input.sha256 ||
        (sha && sha !== input.sha256)
      )
        checks.add('INPUT_EVIDENCE');
    }
    checkInput(c.scenario + '.837', c.submission?.source.sha256);
    const envelopeError = c.scenario === 'bad-isa' || c.scenario === 'reused-control';
    for (const kind of envelopeError ? ['TA1'] : ['999', '277CA'])
      if (!c.documents.some((d) => d.kind === kind)) checks.add('MISSING_ACK');
    for (const doc of c.documents) {
      const out = objects.get(
        'rez-claims-demo/exchange/outbound/' + batch.id + '/' + doc.kind + '-' + doc.id + '.json',
      );
      if (!out?.verified || !doc.sent || out.sha256 !== doc.sha256) checks.add('PICKUP_PENDING');
      if (doc.response) checkInput('response-' + doc.id + '.json');
      if (doc.requested || doc.responseFailed) checks.add('REPLY_PENDING');
    }
    const event = (action: string) => c.events.find((e) => e.action === action);
    const approval = event('APPROVE'),
      reservation = event('RESERVE'),
      initiation = event('INITIATE'),
      settlement = event('SETTLE');
    const remit = c.documents.find((d) => d.kind === '835');
    const cents = c.review?.total;
    if (c.payment === 'AWAITING_FUNDS') checks.add('FUNDING_WAIT');
    if (c.payment === 'INITIATED' && event('BANK_MISMATCH')) checks.add('BANK_MISMATCH');
    if (c.remit === 'REJECTED') checks.add('NEGATIVE_RESPONSE');
    if (c.remit === 'SENT') checks.add('REPLY_PENDING');
    if (c.reasons.includes('JOB_EXHAUSTED')) checks.add('PRICING_EXHAUSTED');
    if (c.claim !== 'APPROVED' && (approval || reservation || initiation || settlement || remit))
      checks.add('UNAPPROVED_EFFECT');
    if (reservation) reserved += reservation.amount ?? 0;
    if (settlement) paid += settlement.amount ?? 0;
    if (c.payment === 'RECONCILED') reconciled += settlement?.amount ?? 0;
    if (
      !!approval !== (c.claim === 'APPROVED') ||
      !!reservation !== ['RESERVED', 'INITIATED', 'SETTLED', 'RECONCILED'].includes(c.payment) ||
      !!initiation !== ['INITIATED', 'SETTLED', 'RECONCILED'].includes(c.payment) ||
      !!settlement !== ['SETTLED', 'RECONCILED'].includes(c.payment) ||
      [approval, reservation, initiation, settlement].some(
        (e) => e && (!cents || e.amount !== cents),
      ) ||
      (settlement && !settlement.bank_reference)
    )
      checks.add('PAYMENT_EVIDENCE');
    if (
      !!remit !== !!(batch.trigger === 'INITIATION' ? initiation : settlement) ||
      (remit &&
        (remit.summary?.trace !== c.id ||
          remit.summary.amount !== cents ||
          remit.summary.claim !== c.submission?.claimReference ||
          remit.summary.lines.reduce((total, line) => total + (line.paid ?? 0), 0) !== cents))
    )
      checks.add('REMITTANCE_EVIDENCE');
    if (
      c.payment === 'RECONCILED' &&
      (!event('RECONCILE') || remit?.response !== '999_ACCEPTED' || c.remit !== 'ACKNOWLEDGED')
    )
      checks.add('RECONCILIATION_EVIDENCE');
    for (const issue of checks) issues.add(issue);
    return {
      scenario: c.scenario,
      claim: c.claim,
      payment: c.payment,
      remittance: c.remit,
      paidCents: settlement?.amount ?? 0,
      issues: [...checks],
    };
  });
  const availableCents = (batch.funded ? 500000 : 0) - reserved;
  if (availableCents < 0 || reserved < paid || paid < reconciled) issues.add('BALANCE_ERROR');
  return {
    synthetic: true,
    batch: batch.id,
    trigger: batch.trigger,
    objects: objects.size,
    verified: batch.objects.filter((o) => o.verified).length,
    availableCents,
    reservedCents: reserved - paid,
    paidCents: paid,
    reconciledCents: reconciled,
    issues: [...issues],
    rows,
  };
}
