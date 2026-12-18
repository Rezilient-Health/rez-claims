import {
  demoDelivery,
  demoPayout,
  disputedDelivery,
  rejectionKind,
  rejectionStages,
  type Action,
  type Claim,
  type DemoStage,
} from './preview.js';

type Steps = Partial<Record<DemoStage, Partial<Record<Action, DemoStage>>>>;
export const demoPaymentTransitions = {
  approved: { 'Prepare payment run': 'funding' },
  funding: { 'Confirm funding': 'approval', 'Report shortfall': 'shortfall' },
  shortfall: { 'Restore funding': 'funding' },
  approval: { 'Approve payment': 'initiation' },
  initiation: { 'Record initiation': 'remittance' },
  remittance: { 'Send remittance': 'acknowledgment' },
  acknowledgment: {
    'Match 999': 'settlement',
    'Simulate unmatched 999': 'replyMismatch',
    'Simulate TA1 rejection': 'rejected835',
    'Simulate 999 rejection': 'rejected835',
  },
  // Bank settlement and review of a negative response are independent.
  rejected835: {
    'Record 835 rejection review': 'reviewed835',
    'Confirm settlement': 'settledRejected835',
  },
  reviewed835: { 'Confirm settlement': 'awaitingCorrection' },
  settledRejected835: { 'Record 835 rejection review': 'awaitingCorrection' },
  awaitingCorrection: {},
  replyMismatch: { 'Verify replacement 999': 'settlement' },
  settlement: { 'Confirm settlement': 'reconciliation', 'Simulate bank mismatch': 'bankMismatch' },
  bankMismatch: { 'Request corrected confirmation': 'bankCorrection' },
  bankCorrection: { 'Confirm corrected settlement': 'reconciliation' },
  reconciliation: { 'Reconcile payment': 'complete', 'Simulate bank return': 'returned' },
  complete: { 'Simulate bank return': 'returned' },
  returned: { 'Record return review': 'returnReviewed' },
  returnReviewed: { 'Resolve bank return': 'returnResolved' },
  returnResolved: {},
} satisfies Steps;

// A complete payment sequence ends in reconciliation, a reviewed rejection
// with settlement, or a resolved return. An open 835 correction stays visible.
export function demoPaymentAudit(c: Claim, run: number) {
  if (!Number.isSafeInteger(run) || run < 1 || run > c.run) return null;
  if (
    !c.lines.length ||
    c.lines.length !== c.pricedLines.length ||
    c.lines.some((line, i) => {
      const price = c.pricedLines[i]!;
      return (
        line.label !== price.label ||
        line.billed !== price.billed ||
        price.allowed + price.adjustment !== line.billed
      );
    })
  )
    return null;

  const steps: Steps = demoPaymentTransitions;
  const delivery = demoDelivery(c, run);
  let current = 1;
  let stage: DemoStage = 'review';
  const events: Array<{
    revision: number;
    at: string;
    action: Action;
    before: DemoStage;
    after: DemoStage;
    replyDelivery: string | undefined;
  }> = [];
  let recorded: Claim['history'][number]['payout'];
  for (const [index, event] of c.history.entries()) {
    const t = event.transition;
    if (event.action === 'Restart demo' || event.action === 'Resubmit correction') current++;
    if (current !== run) continue;
    if (!t || t.run !== run || event.id !== c.id || event.revision !== index) return null;
    const prior = c.history[index - 1]?.transition;
    if (index && (!prior || prior.after !== t.before || prior.status !== t.previousStatus))
      return null;
    if (!events.length && event.action !== 'Approve claim') {
      if (event.payout || event.replyDelivery || steps[t.after]) return null;
      continue;
    }
    if (!events.length && (!prior || t.previousStatus !== 'In review')) return null;
    const action = event.action;
    const next: DemoStage | undefined = events.length ? steps[stage]?.[action] : 'approved';
    if (!next || stage !== t.before || next !== t.after || event.assisted || event.generated)
      return null;
    const escalated =
      rejectionStages.includes(next) ||
      [
        'shortfall',
        'replyMismatch',
        'bankMismatch',
        'bankCorrection',
        'returned',
        'returnReviewed',
      ].includes(next);
    if (t.status !== (escalated ? 'Escalated' : 'Reviewed')) return null;
    if (action === 'Prepare payment run') {
      const amount = c.pricedLines.reduce((sum, l) => sum + l.allowed, 0);
      if (!Number.isSafeInteger(amount) || amount <= 0) return null;
      const expected = demoPayout(c, run);
      const saved = event.payout;
      if (
        !expected ||
        !saved ||
        (Object.keys(expected) as (keyof typeof expected)[]).some((k) => saved[k] !== expected[k])
      )
        return null;
      recorded = expected;
    } else if (event.payout) return null;
    const reply =
      action === 'Simulate unmatched 999'
        ? disputedDelivery({ id: c.id, run })
        : rejectionKind(action) ||
            action === 'Record 835 rejection review' ||
            action === 'Verify replacement 999'
          ? delivery
          : undefined;
    if (event.replyDelivery !== reply) return null;
    events.push({
      revision: index,
      at: event.at,
      action,
      before: stage,
      after: next,
      replyDelivery: reply,
    });
    stage = next;
  }
  if (
    !recorded ||
    current !== c.run ||
    !['complete', 'awaitingCorrection', 'returnResolved'].includes(stage)
  )
    return null;
  if (run === c.run && (stage !== c.stage || c.status !== c.history.at(-1)?.transition?.status))
    return null;
  return {
    claim: c.id,
    run,
    stage,
    currency: 'USD',
    amountUnit: 'cents',
    payout: recorded,
    netPaid: stage === 'returnResolved' ? 0 : recorded.amount,
    delivery,
    events,
  };
}
