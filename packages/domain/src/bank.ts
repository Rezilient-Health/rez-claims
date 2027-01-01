export type Payout = Readonly<{ clientReference: string; amountCents: number }>;
export type BankRecord = Payout & { bankReference: string } & (
    { state: 'ACCEPTED' | 'SETTLED' | 'REJECTED' } | { state: 'RETURNED'; returnReference: string }
  );
export interface BankPort {
  availableCents(): Promise<number>;
  submit(payment: Payout): Promise<BankRecord>;
  lookup(payment: Payout): Promise<BankRecord | null>;
}

// Only an explicit absence permits a new instruction. A malformed reply is
// never evidence that the provider has no record of the payment.
export function verifiedBankRecord(request: Payout, reply: BankRecord) {
  // Validate the same immutable values that will enter the transaction.
  const record = Object.freeze({ ...reply });
  if (
    Object.keys(record).length !== (record.state === 'RETURNED' ? 5 : 4) ||
    'unmatched' in record ||
    record.clientReference !== request.clientReference ||
    record.amountCents !== request.amountCents ||
    typeof record.bankReference !== 'string' ||
    !record.bankReference.trim() ||
    !['ACCEPTED', 'SETTLED', 'REJECTED', 'RETURNED'].includes(record.state) ||
    (record.state === 'RETURNED'
      ? typeof record.returnReference !== 'string' ||
        !record.returnReference.trim() ||
        record.returnReference === record.bankReference
      : 'returnReference' in record)
  )
    throw Error('BANK_MISMATCH');
  return record;
}

// A submission with an uncertain result is never retried by this operation.
export async function submitReserved(bank: BankPort, payment: Payout) {
  const request = Object.freeze({ ...payment });
  if (!Number.isSafeInteger(request.amountCents) || request.amountCents <= 0)
    throw Error('INVALID_AMOUNT');
  const existing = await bank.lookup(request);
  if (existing !== null) return verifiedBankRecord(request, existing);
  const available = await bank.availableCents();
  if (!Number.isSafeInteger(available) || available < 0) throw Error('INVALID_BALANCE');
  if (available < request.amountCents) throw Error('AWAITING_FUNDS');
  let result;
  try {
    result = await bank.submit(request);
  } catch {
    result = await bank.lookup(request).catch(() => null);
    if (!result) throw Error('BANK_OUTCOME_UNKNOWN');
  }
  return verifiedBankRecord(request, result);
}

export type SyntheticClaimBank = BankPort & { readonly kind: 'loopback-claims-bank' };
export class RecipientTransferRejected extends Error {
  constructor(readonly requestId:string) { super('RECIPIENT_TRANSFER_REJECTED'); }
}
export type LegApproval = Readonly<{leg:'transfer'|'payout'|'review_rejection'|'retry_transfer'; employeeId:string; active:()=>Promise<boolean>}>;
export type ClaimRoute = (SyntheticClaimBank | (BankPort & { readonly kind: 'stripe-connect-test' })) & {
  sendLeg?(payment:Payout, approval:LegApproval):Promise<BankRecord|null>;
};
export type BankStep = 'inspect' | 'authorize' | BankRecord | { unmatched: BankRecord };
export type PreparedPayout = { payment: Payout; pending: boolean };

// Never keep a database lock across a connector call. Only the transaction
// that first records authorization can issue the single outbound POST.
export async function dispatchReserved(
  bank: ClaimRoute,
  run: (step: BankStep) => Promise<PreparedPayout | undefined>,
  approval?: LegApproval,
) {
  if (bank.kind !== 'loopback-claims-bank' && bank.kind !== 'stripe-connect-test') throw Error('INVALID_TEST_BANK');
  const prepared = await run('inspect');
  if (!prepared) throw Error('INVALID_RESULT');
  // The adapter can yield while the caller refreshes its view. Pin the
  // instruction and lookup-only decision together before the first call.
  const { pending, payment: source } = prepared;
  const payment = Object.freeze({
    clientReference: source.clientReference,
    amountCents: source.amountCents,
  });
  if (
    typeof pending !== 'boolean' ||
    !Number.isSafeInteger(payment.amountCents) ||
    payment.amountCents <= 0 ||
    !payment.clientReference.trim()
  )
    throw Error('INVALID_RESULT');
  const stripe = bank.kind === 'stripe-connect-test';
  if (approval && (approval.leg==='review_rejection' || approval.leg==='retry_transfer')) {
    if (!stripe || !pending || !bank.sendLeg || !approval.employeeId) throw Error('BANK_MISMATCH');
    // Recovery rechecks the original transfer inside the adapter. Neither action can issue a payout.
    await bank.sendLeg(payment,approval);
    return;
  }
  if (approval && (!stripe || !bank.sendLeg || !approval.employeeId ||
      approval.leg !== (pending ? 'payout' : 'transfer'))) throw Error('BANK_MISMATCH');
  if (stripe && !pending && !approval) throw Error('BANK_AUTHORIZATION_MISSING');
  let result = await bank.lookup(payment);
  if (!pending) {
    if (result !== null) {
      // A restored snapshot may predate a real authorization in the test bank.
      // Persist the hold under the claim lock before reporting a conflict.
      await run({ unmatched: verifiedBankRecord(payment, result) });
      throw Error('BANK_AUTHORIZATION_MISSING');
    }
    const funds = await bank.availableCents();
    if (!Number.isSafeInteger(funds) || funds < 0) throw Error('INVALID_BALANCE');
    if (funds < payment.amountCents) throw Error('AWAITING_FUNDS');
    await run('authorize');
    if (approval) {
      // A transfer leaves the claim reserved until a separate payout decision.
      await bank.sendLeg!(payment,approval);
      return;
    }
    try {
      result = await bank.submit(payment);
    } catch {
      result = await bank.lookup(payment).catch(() => null);
    }
  }
  if (pending && !result && approval) {
    const checked = await run('inspect');
    if (!checked?.pending || checked.payment.clientReference !== payment.clientReference ||
        checked.payment.amountCents !== payment.amountCents) throw Error('BANK_MISMATCH');
    // A continuation can only finish a previously recorded transfer. The adapter
    // enforces a unique, durable send marker for each leg of the instruction.
    result = await bank.sendLeg!(payment,approval);
  }
  if (!result) throw Error('BANK_OUTCOME_UNKNOWN');
  const verified = verifiedBankRecord(payment, result);
  await run(verified);
  if (verified.state === 'REJECTED') throw Error('BANK_REJECTED');
}
