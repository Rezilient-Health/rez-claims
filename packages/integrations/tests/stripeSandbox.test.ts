import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripeSandbox } from '@rez-claims/integrations';
import { submitReserved } from '@rez-claims/domain';

const config = {
  key: 'sk_test_' + 'x'.repeat(24),
  account: 'acct_SyntheticOnly',
  email: 'fixture@rezilienthealth.com',
  reference: crypto.randomUUID(),
};
const request = { clientReference: config.reference, amountCents: 100 };
const group = 'rez-claims-demo-' + config.reference;
const transfer = {
  object: 'transfer',
  id: 'tr_synthetic',
  livemode: false,
  amount: 100,
  currency: 'usd',
  destination: config.account,
  transfer_group: group,
  reversed: false,
  amount_reversed: 0,
};
function fixture(
  overrides: {
    email?: string;
    capability?: string;
    account?: string;
    live?: boolean;
    amount?: number;
    record?: unknown;
    duplicate?: boolean;
    lost?: boolean;
  } = {},
) {
  let posts = 0,
    record = overrides.record;
  const send: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://api.stripe.com');
    assert.equal(init?.redirect, 'error');
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('Authorization'), 'Bearer ' + config.key);
    if (url.pathname === '/v1/accounts/' + config.account)
      return Response.json({
        object: 'account',
        id: overrides.account ?? config.account,
        email: overrides.email ?? config.email,
        capabilities: { transfers: overrides.capability ?? 'active' },
      });
    if (url.pathname === '/v1/balance')
      return Response.json({
        object: 'balance',
        livemode: overrides.live ?? false,
        available: [{ currency: 'usd', amount: overrides.amount ?? 100 }],
      });
    assert.equal(url.pathname, '/v1/transfers');
    if (init?.method === 'POST') {
      posts++;
      assert.equal(headers.get('Idempotency-Key'), group);
      assert.deepEqual(Object.fromEntries(new URLSearchParams(String(init.body))), {
        amount: '100',
        currency: 'usd',
        destination: config.account,
        transfer_group: group,
      });
      record = transfer;
      if (overrides.lost) throw Error('lost response');
      return Response.json(record);
    }
    assert.equal(url.searchParams.get('transfer_group'), group);
    return Response.json({
      object: 'list',
      has_more: false,
      data: record ? (overrides.duplicate ? [record, record] : [record]) : [],
    });
  };
  return { bank: stripeSandbox(config, send).bank, posts: () => posts };
}
test('Stripe sandbox rejects live keys, recipient drift, low funds and incorrect test instructions', async () => {
  for (const change of [
    { key: 'sk_live_' + 'x'.repeat(24) },
    { email: 'other@example.invalid' },
    { account: 'acct_../bad' },
    { reference: 'new' },
  ])
    assert.throws(() => stripeSandbox({ ...config, ...change }));
  for (const issue of [
    { email: 'other@rezilienthealth.com' },
    { email: '' },
    { account: 'acct_unexpected' },
    { capability: 'inactive' },
    { live: true },
    { amount: 99 },
  ]) {
    const f = fixture(issue);
    await assert.rejects(submitReserved(f.bank, request));
    assert.equal(f.posts(), 0);
  }
  assert.equal(await fixture({ amount: -100 }).bank.availableCents(), 0);
  const f = fixture();
  await assert.rejects(f.bank.submit({ ...request, amountCents: 101 }));
  await assert.rejects(f.bank.submit({ ...request, clientReference: crypto.randomUUID() }));
  assert.equal(f.posts(), 0);
});
test('Stripe test transfer checks exact destination and recovers lost replies by reference', async () => {
  for (const lost of [true, false]) {
    const f = fixture({ lost });
    assert.equal((await submitReserved(f.bank, request)).bankReference, transfer.id);
    assert.equal((await submitReserved(f.bank, request)).bankReference, transfer.id);
    assert.equal(f.posts(), 1);
  }
  for (const change of [
    { livemode: true },
    { currency: 'eur' },
    { amount: 99 },
    { reversed: true },
    { amount_reversed: 1 },
    { destination: 'acct_elsewhere' },
    { transfer_group: 'other' },
  ]) {
    await assert.rejects(fixture({ record: { ...transfer, ...change } }).bank.lookup(request));
  }
  await assert.rejects(fixture({ record: transfer, duplicate: true }).bank.lookup(request));
});

test('ambiguous Stripe test replies cannot establish absence, recipient, balance or acceptance', async () => {
  for (const [path, json] of [
    ['transfers', '{"object":"list","has_more":true,"has_more":false,"data":[]}'],
    ['transfers', '{"object":"list","has_more":false,"data":[{}],"d\\u0061ta":[]}'],
    [
      'accounts',
      JSON.stringify({
        object: 'account',
        id: config.account,
        email: config.email,
        capabilities: { transfers: 'active' },
      }).replace('"active"', '"inactive","transfers":"active"'),
    ],
    [
      'balance',
      '{"object":"balance","livemode":false,"available":[{"currency":"usd","amount":99.999999999999999999}]}',
    ],
    [
      'transfers',
      JSON.stringify({ object: 'list', has_more: false, data: [transfer] }).replace(
        '"amount":100',
        '"amount":0,"amount":100',
      ),
    ],
  ] as const) {
    let posts = 0;
    const client = stripeSandbox(config, async (input, init) => {
      if (init?.method === 'POST') {
        posts++;
        return Response.json(transfer);
      }
      const endpoint = new URL(String(input)).pathname.split('/')[2];
      if (endpoint === path) return new Response(json);
      if (endpoint === 'transfers')
        return Response.json({ object: 'list', has_more: false, data: [] });
      if (endpoint === 'accounts')
        return Response.json({
          object: 'account',
          id: config.account,
          email: config.email,
          capabilities: { transfers: 'active' },
        });
      return Response.json({
        object: 'balance',
        livemode: false,
        available: [{ currency: 'usd', amount: 100 }],
      });
    });
    await assert.rejects(submitReserved(client.bank, request));
    assert.equal(posts, 0);
  }
});

test('connected payout requires a dedicated bank, test-only key and unambiguous evidence', async () => {
  const testBank = 'ba_TestBank01';
  assert.equal(stripeSandbox(config).payout, undefined);
  assert.throws(() => stripeSandbox({ ...config, testBank: 'card_Invalid' }));
  assert.throws(() => stripeSandbox({ ...config, testBank, key: 'rk_live_' + 'a'.repeat(24) }));
  const record = {
    object: 'payout',
    id: 'po_test',
    currency: 'usd',
    amount: 100,
    type: 'bank_account',
    method: 'standard',
    automatic: false,
    status: 'pending',
    livemode: false,
    destination: testBank,
    metadata: { rehearsal: config.reference, transfer: transfer.id },
  };
  let data: unknown[] = [record];
  let more = false;
  const { payout } = stripeSandbox(
    { ...config, testBank, key: 'rk_test_' + 'a'.repeat(24) },
    async (input, init) => {
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      assert.equal(headers.get('Stripe-Account'), config.account);
      assert.equal(url.pathname, '/v1/payouts');
      if (init?.method === 'POST') {
        assert.equal(headers.get('Idempotency-Key'), group + '-payout');
        assert.deepEqual(Object.fromEntries(new URLSearchParams(String(init.body))), {
          amount: '100',
          currency: 'usd',
          method: 'standard',
          destination: testBank,
          'metadata[rehearsal]': config.reference,
          'metadata[transfer]': transfer.id,
        });
        return Response.json(record);
      }
      assert.equal(url.searchParams.get('destination'), testBank);
      return Response.json({ object: 'list', data, has_more: more });
    },
  );
  assert.ok(payout);
  assert.deepEqual(await payout.submit(transfer.id), { id: record.id, status: 'pending' });
  for (const status of ['pending', 'in_transit', 'paid', 'failed', 'canceled']) {
    data = [{ ...record, status }];
    assert.deepEqual(await payout.lookup(transfer.id), { id: record.id, status });
  }
  for (const change of [
    { amount: 99 },
    { livemode: true },
    { currency: 'eur' },
    { automatic: true },
    { destination: 'ba_OtherBank' },
    { status: 'complete' },
    { metadata: { ...record.metadata, transfer: 'tr_other' } },
  ]) {
    data = [{ ...record, ...change }];
    await assert.rejects(payout.lookup(transfer.id));
  }
  data = [record, record];
  await assert.rejects(payout.lookup(transfer.id));
  data = [];
  more = true;
  await assert.rejects(payout.lookup(transfer.id));
});

test('payout readiness rejects a different bank, owner, currency or disabled destination', async () => {
  const testBank = 'ba_TestBank01';
  for (const change of [
    { id: 'ba_other' },
    { account: 'acct_other' },
    { currency: 'eur' },
    { country: 'GB' },
    { status: 'errored' },
    { livemode: true },
  ]) {
    const client = stripeSandbox({ ...config, testBank }, async (input) => {
      assert.equal(
        String(input),
        'https://api.stripe.com/v1/accounts/' + config.account + '/external_accounts/' + testBank,
      );
      return Response.json({
        object: 'bank_account',
        id: testBank,
        account: config.account,
        currency: 'usd',
        country: 'US',
        status: 'new',
        ...change,
      });
    });
    await assert.rejects(client.payout!.funds(), /CHECK_TEST_BANK/);
  }
});
