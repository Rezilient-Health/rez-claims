// Provider cash is a point-in-time available balance. Posted transfers and
// cleared deposits are already reflected in it. Never add a deposit to cash.
export type FundingPolicy = {
  initial: number;
  target: number;
  threshold: number;
  reserve?: number;
  formula: 'shortfall' | 'restore';
  maxAgeMs: number;
  noticeMs: number;
  recipients: readonly string[];
  approvals: number;
};

export type PayerObligation = {
  account: string;
  claim: string;
  cents: number;
  state: 'reserved' | 'committed' | 'settled' | 'returned' | 'unknown';
};

function cents(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw Error('INVALID_FUNDING_EVIDENCE');
  return n;
}

export function payerPosition(input: {
  account: string; cash: number; observed: number; now: number;
  obligations: readonly PayerObligation[];
  pending: number; demand: number; firstDeposit: boolean;
  policy: FundingPolicy;
}) {
  const { account, policy, obligations, observed, now } = input;
  const cash = cents(input.cash);
  const demand = cents(input.demand);
  const pending = cents(input.pending);
  const { target, initial, threshold, reserve = 0, maxAgeMs, noticeMs, approvals, recipients } = policy;
  if (!account || !cents(observed) || cents(now) < observed || !cents(maxAgeMs) ||
      cents(reserve) > threshold || (reserve > 0 && reserve >= target) || cents(threshold) > cents(target) || !cents(approvals) ||
      !['restore','shortfall'].includes(policy.formula) ||
      !recipients.length || recipients.some(r => !r.trim()) ||
      new Set(recipients).size !== recipients.length) throw Error('INVALID_FUNDING_POLICY');
  cents(noticeMs);
  cents(initial);
  const seen = new Set<string>();
  const amounts = {reserved:0, committed:0, settled:0, returned:0, unknown:0};
  for (const item of obligations) {
    if (item.account !== account || !item.claim || seen.has(item.claim) ||
        !Object.hasOwn(amounts,item.state) || !cents(item.cents)) throw Error('INVALID_OBLIGATION');
    seen.add(item.claim);
    amounts[item.state] = cents(amounts[item.state] + item.cents);
  }
  const fresh = now - observed <= maxAgeMs;
  const usable = fresh && !amounts.unknown;
  const net = cash - amounts.reserved;
  const projected = net - demand;
  const shortage = cents(Math.max(0,reserve-projected));
  const minimum = input.firstDeposit && cash === 0 ? initial : 0;
  const restore = policy.formula === 'restore' && (net < threshold || shortage > 0) ? target : 0;
  const requested = cents(Math.max(shortage, Math.max(minimum,restore) - net));
  return {
    ...amounts, cash, pending, fresh,
    available: usable ? Math.max(0,net-reserve) : null,
    shortage: usable ? shortage : null,
    request: usable && !pending ? requested : null,
    due: usable && !pending && requested ? cents(now+noticeMs) : null,
  };
}
