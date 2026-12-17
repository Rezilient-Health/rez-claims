type Service = { billed: number; paid: number; adjustments: readonly number[] };
type RemittedClaim = { id: string; billed: number; paid: number; lines: readonly Service[] };
type Payment = {
  amount: number;
  claims: readonly RemittedClaim[];
  providerAdjustments?: readonly number[];
};

function cents(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('INVALID_CENTS');
  return BigInt(value);
}

// Validate amounts supplied by the caller. Never infer a rate or insert a balancing adjustment.
export function assertBalanced(payment: Payment): void {
  const ids = new Set<string>();
  if (!payment.claims.length) throw new Error('EMPTY_PAYMENT');
  if (payment.providerAdjustments?.length) throw new Error('PROVIDER_ADJUSTMENTS_UNAPPROVED');
  let total = 0n;
  for (const claim of payment.claims) {
    if (!claim.id.trim() || ids.has(claim.id)) throw new Error('INVALID_CLAIM_REFERENCE');
    ids.add(claim.id);
    if (!claim.lines.length) throw new Error('EMPTY_CLAIM');
    let billed = 0n,
      paid = 0n;
    for (const line of claim.lines) {
      const adjustments = line.adjustments.reduce((sum, a) => sum + cents(a), 0n);
      if (cents(line.billed) !== cents(line.paid) + adjustments)
        throw new Error('LINE_BALANCE_ERROR');
      billed += cents(line.billed);
      paid += cents(line.paid);
    }
    if (cents(claim.billed) !== billed || cents(claim.paid) !== paid)
      throw new Error('CLAIM_BALANCE_ERROR');
    total += paid;
  }
  if (cents(payment.amount) !== total) throw new Error('RUN_BALANCE_ERROR');
}
