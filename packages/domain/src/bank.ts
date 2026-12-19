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

export type SyntheticClaimBank = BankPort & { readonly kind: 'loopback-claims-bank' };
export type BankStep = 'inspect' | 'authorize' | BankRecord | { unmatched: BankRecord };
export type PreparedPayout = { payment: Payout; pending: boolean };

// Never keep a database lock across a connector call. Only the transaction
// that first records authorization can issue the single outbound POST.
export async function dispatchReserved(
  bank: SyntheticClaimBank,
  run: (step: BankStep) => Promise<PreparedPayout | undefined>,
) {
  if (bank.kind !== 'loopback-claims-bank') throw Error('INVALID_TEST_BANK');
  const prepared = await run('inspect');
  if (!prepared) throw Error('INVALID_RESULT');
  const payment = Object.freeze(prepared.payment);
  let result = await bank.lookup(payment);
  if (!prepared.pending) {
    if (result) {
      // A restored snapshot may predate a real authorization in the test bank.
      // Persist the hold under the claim lock before reporting a conflict.
      if (
        result.clientReference !== payment.clientReference ||
        result.amountCents !== payment.amountCents
      )
        throw Error('BANK_MISMATCH');
      await run({ unmatched: result });
      throw Error('BANK_AUTHORIZATION_MISSING');
    }
    const funds = await bank.availableCents();
    if (!Number.isSafeInteger(funds) || funds < 0) throw Error('INVALID_BALANCE');
    if (funds < payment.amountCents) throw Error('AWAITING_FUNDS');
    await run('authorize');
    try {
      result = await bank.submit(payment);
    } catch {
      result = await bank.lookup(payment).catch(() => null);
    }
  }
  if (!result) throw Error('BANK_OUTCOME_UNKNOWN');
  await run(result);
  if (result.state === 'REJECTED') throw Error('BANK_REJECTED');
}
