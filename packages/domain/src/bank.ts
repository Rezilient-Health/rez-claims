export type Payout = Readonly<{ clientReference: string; amountCents: number }>;
export type BankRecord = Payout & { bankReference: string } & (
    { state: 'ACCEPTED' | 'SETTLED' | 'REJECTED' } | { state: 'RETURNED'; returnReference: string }
  );
export interface BankPort {
  availableCents(): Promise<number>;
  submit(payment: Payout): Promise<BankRecord>;
  lookup(payment: Payout): Promise<BankRecord | null>;
}

// A submission with an uncertain result is never retried by this operation.
export async function submitReserved(bank: BankPort, payment: Payout) {
  const request = Object.freeze({ ...payment });
  if (!Number.isSafeInteger(request.amountCents) || request.amountCents <= 0)
    throw Error('INVALID_AMOUNT');
  const existing = await bank.lookup(request);
  if (existing) return existing;
  const available = await bank.availableCents();
  if (!Number.isSafeInteger(available) || available < 0) throw Error('INVALID_BALANCE');
  if (available < request.amountCents) throw Error('AWAITING_FUNDS');
  try {
    return await bank.submit(request);
  } catch {
    const result = await bank.lookup(request).catch(() => null);
    if (!result) throw Error('BANK_OUTCOME_UNKNOWN');
    return result;
  }
}
