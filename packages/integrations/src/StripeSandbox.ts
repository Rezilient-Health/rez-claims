import { parseSyntheticObject, type BankPort, type BankRecord, type Payout } from '@rez-claims/domain';

type Settings = { key: string; account: string; email: string; reference: string };

// One test transfer to a preconfigured connected account. No card, bank, or claim inputs.
export function stripeSandbox(config: Settings, send: typeof fetch = fetch) {
  const { key, account, email, reference } = config;
  if (
    !/^sk_test_[a-zA-Z0-9]{12,}$/.test(key) ||
    !/^acct_[a-zA-Z0-9]{8,}$/.test(account) ||
    !/^[a-z0-9._+-]+@rezilienthealth\.com$/i.test(email) ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(reference)
  )
    throw Error('INVALID_TEST_CONFIGURATION');
  const group = 'rez-claims-demo-' + reference;
  async function request(path: string, body?: URLSearchParams) {
    const headers = new Headers({ authorization: 'Bearer ' + key });
    if (body) headers.set('Idempotency-Key', group);
    const response = await send('https://api.stripe.com/v1/' + path, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
      ...(body ? { method: 'POST', body } : {}),
    });
    if (!response.ok) throw Error('TEST_PROVIDER_UNAVAILABLE');
    // Parse the wire tokens before trusting an empty list, recipient or amount.
    // Ambiguous evidence must never authorize a new test transfer.
    return parseSyntheticObject(new Uint8Array(await response.arrayBuffer()), 'signed');
  }
  function validate(payment: Payout) {
    if (payment.amountCents !== 100 || payment.clientReference !== reference)
      throw Error('INVALID_TEST_TRANSFER');
  }
  function verify(row: Record<string, unknown>): BankRecord {
    if (
      row.object !== 'transfer' ||
      row.livemode !== false ||
      row.destination !== account ||
      row.amount !== 100 ||
      row.currency !== 'usd' ||
      row.transfer_group !== group ||
      row.reversed !== false ||
      row.amount_reversed !== 0 ||
      typeof row.id !== 'string' ||
      !/^tr_[a-zA-Z0-9]+$/.test(row.id)
    )
      throw Error('UNVERIFIED_TEST_TRANSFER');
    return {
      clientReference: reference,
      amountCents: 100,
      bankReference: row.id,
      state: 'ACCEPTED',
    };
  }
  async function availableCents() {
    const recipient = await request('accounts/' + account);
    if (
      recipient.object !== 'account' ||
      recipient.id !== account ||
      typeof recipient.email !== 'string' ||
      recipient.email.toLowerCase() !== email.toLowerCase() ||
      (recipient.livemode !== undefined && recipient.livemode !== false) ||
      !recipient.capabilities ||
      typeof recipient.capabilities !== 'object' ||
      !('transfers' in recipient.capabilities) ||
      recipient.capabilities.transfers !== 'active'
    )
      throw Error('CHECK_TEST_RECIPIENT');
    const balance = await request('balance');
    if (
      balance.object !== 'balance' ||
      balance.livemode !== false ||
      !Array.isArray(balance.available)
    )
      throw Error('INVALID_TEST_BALANCE');
    const usd = balance.available.filter((r: { currency: string }) => r.currency === 'usd');
    if (!usd.length) return 0;
    if (usd.length !== 1 || !Number.isSafeInteger(usd[0].amount))
      throw Error('INVALID_TEST_BALANCE');
    return Math.max(0, usd[0].amount);
  }
  const bank: BankPort = {
    availableCents,
    async lookup(payment) {
      validate(payment);
      const list = await request('transfers?limit=2&transfer_group=' + group);
      if (
        list.object !== 'list' ||
        list.has_more !== false ||
        !Array.isArray(list.data) ||
        list.data.length > 1
      )
        throw Error('UNVERIFIED_TEST_TRANSFER');
      return list.data.length ? verify(list.data[0]) : null;
    },
    async submit(payment) {
      validate(payment);
      if ((await availableCents()) < 100) throw Error('AWAITING_FUNDS');
      return verify(
        await request(
          'transfers',
          new URLSearchParams({
            currency: 'usd',
            amount: '100',
            destination: account,
            transfer_group: group,
          }),
        ),
      );
    },
  };
  return { bank, reference, recipient: 'Rezilient · acct …' + account.slice(-4) };
}
