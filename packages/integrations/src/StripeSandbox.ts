import { RecipientTransferRejected, parseSyntheticObject, type BankPort, type BankRecord, type Payout } from '@rez-claims/domain';

type Settings = {
  key: string;
  account: string;
  email: string;
  reference: string;
  testBank?: string;
};

// Fixed sandbox transfer and optional payout. No claim or bank details from the browser.
export function stripeSandbox(config: Settings, send: typeof fetch = fetch) {
  return rehearsalTransport(config, send, 100);
}

// The scheduled-amount path is isolated from configured Stripe credentials.
// It requires a fixture transport and has no default network implementation.
export function stripeClaimFixture(payment: Payout, send: typeof fetch) {
  const { clientReference, amountCents } = payment;
  if (
    !Number.isSafeInteger(amountCents) ||
    amountCents <= 0 ||
    typeof send !== 'function' ||
    send === globalThis.fetch
  )
    throw Error('INVALID_TEST_TRANSFER');
  return rehearsalTransport(
    {
      key: 'sk_test_' + 'x'.repeat(24),
      account: 'acct_SyntheticOnly',
      email: 'fixture@rezilienthealth.com',
      testBank: 'ba_SyntheticOnly',
      reference: clientReference,
    },
    send,
    amountCents,
  );
}

function rehearsalTransport(config: Settings, send: typeof fetch, cents: number) {
  const { bank, reference, recipient, payout } = stripeTransport(config, send, cents);
  return { bank, reference, recipient, ...(payout ? { payout } : {}) };
}

// Only the managed Operations host supplies this immutable test instruction.
export function stripeOperations(config: Settings & { platform: string; testBank: string }, cents: number, send: typeof fetch = fetch) {
  if (!Number.isSafeInteger(cents) || cents <= 0 || !/^acct_[a-zA-Z0-9]{8,}$/.test(config.platform) ||
      config.account === config.platform || !config.testBank) throw Error('INVALID_TEST_CONFIGURATION');
  const route = stripeTransport(config, send, cents, config.platform);
  if (!route.payout) throw Error('INVALID_TEST_CONFIGURATION');
  return { bank: route.bank, payout: route.payout, fund: route.fund, lookupFunding: route.lookupFunding, readDeposit: route.readDeposit };
}

function stripeTransport(config: Settings, send: typeof fetch, cents: number, platform?: string) {
  const { key, account, email, reference, testBank } = config;
  if (
    typeof key !== 'string' ||
    typeof account !== 'string' ||
    typeof email !== 'string' ||
    typeof reference !== 'string' ||
    (testBank !== undefined &&
      (typeof testBank !== 'string' || !/^ba_[a-zA-Z0-9]{8,}$/.test(testBank))) ||
    !/^(sk|rk)_test_[a-zA-Z0-9]{12,}$/.test(key) ||
    !/^acct_[a-zA-Z0-9]{8,}$/.test(account) ||
    !(/^[a-z0-9._+-]+@rezilienthealth\.com$/i.test(email) ||
      (platform && /^[a-z0-9._+-]+@example\.com$/i.test(email))) ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(reference)
  )
    throw Error('INVALID_TEST_CONFIGURATION');
  const group = (platform ? 'operations-' : 'rez-claims-demo-') + reference;
  async function request(path: string, body?: URLSearchParams, connected = false, refresh?:string, retry?:true) {
    const headers = new Headers({ authorization: 'Bearer ' + key });
    if (connected) headers.set('Stripe-Account', account);
    if (body) headers.set('Idempotency-Key', connected ? group + '-payout' : path === 'payment_intents' ? (refresh ? 'refresh-' + refresh : group + '-fund') : retry ? group + '-retry-1' : group);
    const response = await send('https://api.stripe.com/v1/' + path, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
      ...(body ? { method: 'POST', body } : {}),
    });
    if (platform && body && path==='transfers' && response.status===400) {
      const id=response.headers.get('request-id');
      const failure=parseSyntheticObject(new Uint8Array(await response.arrayBuffer()),'signed');
      const detail=failure.error as {code?:unknown;type?:unknown}|undefined;
      if (id && /^req_[a-zA-Z0-9]{8,64}$/.test(id) && detail?.type==='invalid_request_error' &&
          detail.code==='insufficient_capabilities_for_transfer') throw new RecipientTransferRejected(id);
    }
    if (!response.ok) throw Error('TEST_PROVIDER_UNAVAILABLE');
    // Parse the wire tokens before trusting an empty list, recipient or amount.
    // Ambiguous evidence must never authorize a new test transfer.
    return parseSyntheticObject(new Uint8Array(await response.arrayBuffer()),
      platform && (path === 'account' || path === 'accounts/' + account) ? 'stripe-account' : 'signed');
  }
  function validate(payment: Payout) {
    if (payment.amountCents !== cents || payment.clientReference !== reference)
      throw Error('INVALID_TEST_TRANSFER');
  }
  function verify(row: Record<string, unknown>): BankRecord {
    if (
      row.object !== 'transfer' ||
      row.livemode !== false ||
      row.destination !== account ||
      row.amount !== cents ||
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
      amountCents: cents,
      bankReference: row.id,
      state: 'ACCEPTED',
    };
  }
  // A merchant can report active v1 transfers without being a Connect recipient.
  // Keep lookup and balance reads independent of new transfer eligibility.
  async function verifyRecipient() {
    if (!platform) return;
    const response = await send(
      'https://api.stripe.com/v2/core/accounts/' + account + '?include[0]=configuration.recipient',
      {
        headers: new Headers({ authorization: 'Bearer ' + key, 'Stripe-Version': '2026-12-16.endive' }),
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!response.ok) throw Error('TEST_PROVIDER_UNAVAILABLE');
    const row = parseSyntheticObject(new Uint8Array(await response.arrayBuffer()), 'stripe-account');
    const configuration = row.configuration as {
      recipient?: { applied?: boolean; capabilities?: { stripe_balance?: { stripe_transfers?: { status?: string } } } };
    } | null;
    if (
      row.object !== 'v2.core.account' || row.id !== account || row.livemode !== false || row.closed !== false ||
      !Array.isArray(row.applied_configurations) || !row.applied_configurations.includes('recipient') ||
      configuration?.recipient?.applied !== true ||
      configuration.recipient.capabilities?.stripe_balance?.stripe_transfers?.status !== 'active'
    ) throw Error('CHECK_TEST_RECIPIENT');
  }
  async function availableCents(connected = false) {
    if (platform) {
      const owner = await request('account');
      if (owner.object !== 'account' || owner.id !== platform || owner.livemode === true)
        throw Error('INVALID_TEST_CONFIGURATION');
    }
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
    if (platform && (recipient.settings as {payouts?: {schedule?: {interval?: string}}})?.payouts?.schedule?.interval !== 'manual')
      throw Error('MANUAL_PAYOUT_REQUIRED');
    if (connected && recipient.payouts_enabled !== true) throw Error('PAYOUTS_DISABLED');
    const balance = await request('balance', undefined, connected);
    if (balance.object !== 'balance' || balance.livemode !== false || !Array.isArray(balance.available))
      throw Error('INVALID_TEST_BALANCE');
    const usd = balance.available.filter((r: { currency: string }) => r.currency === 'usd');
    if (!usd.length) return 0;
    if (usd.length !== 1 || !Number.isSafeInteger(usd[0].amount)) throw Error('INVALID_TEST_BALANCE');
    return Math.max(0, usd[0].amount);
  }
  async function fund(amount: number, refresh?:{id:string; cash:number;correctRejected?:true}) {
    if (refresh && (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(refresh.id) ||
      !Number.isSafeInteger(refresh.cash) || refresh.cash < 0)) throw Error('INVALID_TEST_CONFIGURATION');
    if (!platform || !Number.isSafeInteger(amount) || amount < 50 || amount > (refresh ? 1000000 : 500000))
      throw Error('INVALID_TEST_CONFIGURATION');
    const cash = await availableCents();
    if (refresh ? cash !== refresh.cash : cash >= cents) throw Error('ALREADY_FUNDED');
    // Parameter corrections need a distinct stable key. Keep the original lookup reference.
    const keySuffix = refresh?.correctRejected ? refresh.id+'-dynamic-v1' : refresh?.id;
    const receipt = await request('payment_intents', new URLSearchParams({
      amount: String(amount), currency: 'usd', confirm: 'true',
      payment_method: 'pm_card_bypassPending', 'automatic_payment_methods[enabled]': 'true',
      'automatic_payment_methods[allow_redirects]': 'never',
      'metadata[funding]': refresh?.id ?? reference,
    }),false,keySuffix);
    return verifyFunding(receipt, amount, refresh?.id ?? reference);
  }
  async function lookupFunding(id:string, amount:number) {
    if (!platform || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))
      throw Error('INVALID_TEST_CONFIGURATION');
    const params = new URLSearchParams({limit:'2',query:"metadata['funding']:'"+id+"'"});
    const results = await request('payment_intents/search?' + params);
    // Search can lag behind a write. Absence is never evidence of failure.
    if (results.object !== 'search_result' || results.has_more !== false ||
        !Array.isArray(results.data) || results.data.length > 1) throw Error('UNVERIFIED_TEST_FUNDING');
    if (!results.data.length) return;
    return verifyFunding(results.data[0], amount, id);
  }
  function verifyFunding(receipt:Record<string,unknown>, amount:number, expected:string) {
    if (receipt.object !== 'payment_intent' || receipt.livemode !== false ||
        receipt.status !== 'succeeded' || receipt.currency !== 'usd' ||
        receipt.amount !== amount || receipt.amount_received !== amount ||
        (receipt.metadata as {funding?:string})?.funding !== expected ||
        typeof receipt.id !== 'string' || !/^pi_[A-Za-z0-9]{4,}$/.test(receipt.id))
      throw Error('UNVERIFIED_TEST_FUNDING');
    return receipt.id;
  }
  // A successful intent identifies a charge. Only its own balance transaction
  // can establish clearance. Never infer a refund from a change in account cash.
  async function readDeposit(requestId:string, reference:string, cents:number) {
    if (!platform || !/^pi_[A-Za-z0-9]{4,}$/.test(reference) ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(requestId) ||
        !Number.isSafeInteger(cents) || cents < 50 || cents > 1000000)
      throw Error('INVALID_TEST_CONFIGURATION');
    const owner = await request('account');
    if (owner.object !== 'account' || owner.id !== platform || owner.livemode === true)
      throw Error('INVALID_TEST_CONFIGURATION');
    const intent = await request('payment_intents/'+reference+'?expand[]=latest_charge.balance_transaction');
    if (verifyFunding(intent,cents,requestId) !== reference) throw Error('UNVERIFIED_TEST_FUNDING');
    const charge = intent.latest_charge as Record<string,unknown> | null;
    if (!charge || charge.object !== 'charge' || charge.livemode !== false ||
        typeof charge.id !== 'string' || !/^ch_[A-Za-z0-9]+$/.test(charge.id) ||
        charge.payment_intent !== reference || charge.status !== 'succeeded' || charge.paid !== true ||
        charge.captured !== true || charge.amount_captured !== cents || charge.amount !== cents ||
        charge.currency !== 'usd' || typeof charge.disputed !== 'boolean' ||
        typeof charge.amount_refunded !== 'number' || !Number.isSafeInteger(charge.amount_refunded) ||
        charge.amount_refunded < 0 || charge.amount_refunded > cents ||
        charge.refunded !== (charge.amount_refunded === cents)) throw Error('UNVERIFIED_TEST_FUNDING');
    const entry = charge.balance_transaction as Record<string,unknown> | null;
    if (!entry || entry.object !== 'balance_transaction' || entry.source !== charge.id ||
        typeof entry.id !== 'string' || !/^txn_[A-Za-z0-9]+$/.test(entry.id) ||
        entry.currency !== 'usd' || entry.amount !== cents || entry.type !== 'charge' ||
        typeof entry.fee !== 'number' || !Number.isSafeInteger(entry.fee) ||
        entry.fee < 0 || entry.fee > cents || entry.net !== cents-entry.fee ||
        (entry.status !== 'available' && entry.status !== 'pending'))
      throw Error('UNVERIFIED_TEST_FUNDING');
    return {posting:entry.id, net:cents-entry.fee, fee:entry.fee, refunded:charge.amount_refunded,
      cleared:entry.status==='available', disputed:charge.disputed};
  }
  const bank: BankPort & {submit(payment:Payout, retry?:true):Promise<BankRecord>} = {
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
    async submit(payment:Payout, retry?:true) {
      validate(payment);
      if ((await availableCents()) < cents) throw Error('AWAITING_FUNDS');
      await verifyRecipient();
      return verify(
        await request(
          'transfers',
          new URLSearchParams({
            currency: 'usd',
            amount: String(cents),
            destination: account,
            transfer_group: group,
          }), false, undefined, retry,
        ),
      );
    },
  };
  function payoutRecord(row: Record<string, unknown>, transfer: string) {
    const metadata = row.metadata as Record<string, unknown> | undefined;
    const status = row.status;
    if (
      row.object !== 'payout' ||
      row.livemode !== false ||
      row.amount !== cents ||
      row.currency !== 'usd' ||
      row.destination !== testBank ||
      row.automatic !== false ||
      row.type !== 'bank_account' ||
      row.method !== 'standard' ||
      metadata?.rehearsal !== reference ||
      metadata.transfer !== transfer ||
      typeof row.id !== 'string' ||
      !/^po_[a-zA-Z0-9]+$/.test(row.id) ||
      !(
        status === 'pending' ||
        status === 'in_transit' ||
        status === 'paid' ||
        status === 'failed' ||
        status === 'canceled'
      )
    )
      throw Error('UNVERIFIED_PAYOUT');
    return { id: row.id, status } as const;
  }

  const payout = testBank && {
    destination: 'Test bank …' + testBank.slice(-4),
    async funds() {
      const destination = await request('accounts/' + account + '/external_accounts/' + testBank);
      if (
        destination.object !== 'bank_account' ||
        destination.id !== testBank ||
        destination.country !== 'US' ||
        destination.currency !== 'usd' ||
        (destination.account !== undefined && destination.account !== account) ||
        (destination.livemode !== undefined && destination.livemode !== false) ||
        typeof destination.status !== 'string' ||
        (platform ? destination.status !== 'verified' : !['new', 'validated', 'verified'].includes(destination.status))
      )
        throw Error('CHECK_TEST_BANK');
      await verifyRecipient();
      return availableCents(true);
    },
    async lookup(transfer: string) {
      // Dedicated sandbox bank. Never infer absence from a partial page.
      const list = await request('payouts?limit=100&destination=' + testBank, undefined, true);
      if (list.object !== 'list' || list.has_more !== false || !Array.isArray(list.data))
        throw Error('UNVERIFIED_PAYOUT');
      const matches = list.data.filter((row) => {
        if (
          row?.object !== 'payout' ||
          row.livemode !== false ||
          row.destination !== testBank ||
          !row.metadata ||
          typeof row.metadata !== 'object' ||
          Array.isArray(row.metadata)
        )
          throw Error('UNVERIFIED_PAYOUT');
        return row.metadata.rehearsal === reference || row.metadata.transfer === transfer;
      });
      if (matches.length > 1) throw Error('UNVERIFIED_PAYOUT');
      return matches.length ? payoutRecord(matches[0], transfer) : null;
    },
    async submit(transfer: string) {
      return payoutRecord(
        await request(
          'payouts',
          new URLSearchParams({
            amount: String(cents),
            currency: 'usd',
            destination: testBank,
            method: 'standard',
            'metadata[rehearsal]': reference,
            'metadata[transfer]': transfer,
          }),
          true,
        ),
        transfer,
      );
    },
  };
  return {
    bank,
    fund,
    lookupFunding,
    readDeposit,
    reference,
    recipient: 'Rezilient · acct …' + account.slice(-4),
    ...(payout ? { payout } : {}),
  };
}
