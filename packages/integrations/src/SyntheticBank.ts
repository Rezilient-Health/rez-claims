import type { BankPort, BankRecord, Payout } from '@rez-claims/domain';
const uuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);

// This sandbox has a closed response format. Unknown fields may contradict
// the apparent success, so leave the original authorization pending.
function exactFields(row: unknown, fields: string[]): row is Record<string, unknown> {
  return (
    !!row &&
    typeof row === 'object' &&
    !Array.isArray(row) &&
    Object.keys(row).length === fields.length &&
    fields.every((k) => Object.hasOwn(row, k))
  );
}

// Single fictional USD account and fixed payee. No account or routing data accepted.
export class SyntheticBank implements BankPort {
  readonly kind = 'loopback-claims-bank' as const;
  constructor(
    private readonly port: number,
    private readonly token: string,
    private readonly send: typeof fetch = fetch,
  ) {
    if (!Number.isInteger(port) || port < 1024 || port > 65535 || !/^[a-f0-9]{64}$/.test(token))
      throw Error('INVALID_TEST_BANK');
  }
  private async request(path: string, payment?: Payout) {
    const headers = new Headers({ authorization: 'Bearer ' + this.token });
    if (payment) {
      headers.set('Idempotency-Key', payment.clientReference);
      headers.set('Content-Type', 'application/json');
    }
    return this.send('http://127.0.0.1:' + this.port + '/rez-claims-demo/bank/' + path, {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
      headers,
      ...(payment
        ? {
            method: 'POST',
            body: JSON.stringify({
              clientReference: payment.clientReference,
              amountCents: payment.amountCents,
            }),
          }
        : {}),
    });
  }
  async availableCents(): Promise<number> {
    const response = await this.request('funding/');
    if (response.status !== 200) throw Error('BANK_UNAVAILABLE');
    const row = await response.json();
    if (!exactFields(row, ['currency', 'availableCents'])) throw Error('INVALID_BALANCE');
    const { availableCents, currency } = row;
    if (
      currency !== 'USD' ||
      typeof availableCents !== 'number' ||
      !Number.isSafeInteger(availableCents) ||
      availableCents < 0
    )
      throw Error('INVALID_BALANCE');
    return availableCents;
  }
  private async transfer(p: Payout, create: boolean): Promise<BankRecord | null> {
    const { clientReference, amountCents } = p;
    if (!uuid(clientReference) || !Number.isSafeInteger(amountCents) || amountCents <= 0)
      throw Error('INVALID_PAYOUT');
    const response = create
      ? await this.request('payout/', p)
      : await this.request('status/' + clientReference);
    if (!create && response.status === 404) {
      // A missing route, generic error or stale response cannot prove absence.
      const missing = await response.json().catch(() => null);
      if (
        missing?.state !== 'NOT_FOUND' ||
        missing.clientReference !== clientReference ||
        Object.keys(missing).length !== 2
      )
        throw Error('BANK_OUTCOME_UNKNOWN');
      return null;
    }
    if (response.status !== 200) throw Error('BANK_UNAVAILABLE');
    const row = await response.json();
    const fields = ['clientReference', 'amountCents', 'bankReference', 'currency', 'state'];
    if (row?.state === 'RETURNED') fields.push('returnReference');
    if (
      !exactFields(row, fields) ||
      row.clientReference !== clientReference ||
      row.amountCents !== amountCents ||
      row.currency !== 'USD' ||
      !uuid(row.bankReference)
    )
      throw Error('BANK_MISMATCH');
    const base = { clientReference, amountCents, bankReference: row.bankReference };
    if (
      row.state === 'RETURNED' &&
      uuid(row.returnReference) &&
      row.returnReference !== row.bankReference
    )
      return { ...base, state: 'RETURNED', returnReference: row.returnReference };
    if (row.state === 'ACCEPTED' || row.state === 'SETTLED' || row.state === 'REJECTED')
      return { ...base, state: row.state };
    throw Error('INVALID_BANK_STATE');
  }
  lookup(payment: Payout) {
    return this.transfer(payment, false);
  }
  async submit(payment: Payout) {
    const record = await this.transfer(payment, true);
    if (!record) throw Error('BANK_OUTCOME_UNKNOWN');
    return record;
  }
}
