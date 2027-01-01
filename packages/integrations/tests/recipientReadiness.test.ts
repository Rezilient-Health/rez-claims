import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stripeOperations } from '@rez-claims/integrations';

const account = 'acct_Recipient1';
const email = 'fixture@example.com';
const platform = 'acct_Platform1';
const testBank = 'ba_Example1';
const reference = crypto.randomUUID();
const instruction = { clientReference: reference, amountCents: 12500 };

function recipient(status = 'active') {
  return {
    object: 'v2.core.account', id: account, livemode: false, closed: false,
    applied_configurations: ['merchant', 'recipient'],
    configuration: { recipient: { applied: true, capabilities: { stripe_balance: { stripe_transfers: { status } } } } },
  };
}

function fixture(read: () => Response, rejection?:Response) {
  const posts: string[] = [];
  const gateway = stripeOperations({
    platform, account, email, testBank, reference, key: 'sk_test_' + 'x'.repeat(24),
  }, instruction.amountCents, async (target, init) => {
    const url = new URL(String(target));
    if (init?.method === 'POST') posts.push(url.pathname);
    switch (url.pathname) {
      case '/v1/account': return Response.json({ object: 'account', id: platform });
      case '/v1/accounts/' + account: return Response.json({
        object: 'account', id: account, email, payouts_enabled: true,
        capabilities: { transfers: 'active' }, settings: { payouts: { schedule: { interval: 'manual' } } },
      });
      case '/v1/accounts/' + account + '/external_accounts/' + testBank:
        return Response.json({ object: 'bank_account', id: testBank, status: 'verified', country: 'US', currency: 'usd' });
      case '/v1/balance': return Response.json({ object: 'balance', livemode: false, available: [{ currency: 'usd', amount: 12500 }] });
      case '/v2/core/accounts/' + account:
        assert.equal(url.searchParams.get('include[0]'), 'configuration.recipient');
        assert.equal(new Headers(init?.headers).has('Stripe-Account'), false);
        assert.equal(init?.body, undefined);
        return read();
      case '/v1/transfers': return rejection ?? Response.json({ object: 'list', has_more: false, data: [] });
      default: throw Error('Unexpected route');
    }
  });
  return { ...gateway, posts };
}

test('legacy transfer flag alone cannot establish recipient readiness', async () => {
  for (const change of [
    { applied_configurations: ['customer', 'merchant'], configuration: { recipient: null } },
    { applied_configurations: ['merchant'] }, { closed: true }, { id: platform }, { livemode: true },
    { configuration: { recipient: { ...recipient().configuration.recipient, applied: false } } },
    recipient('pending'), recipient('restricted'), { configuration: null },
  ]) {
    const gate = fixture(() => Response.json({ ...recipient(), ...change }));
    await assert.rejects(gate.payout.funds(), /CHECK_TEST_RECIPIENT/);
    await assert.rejects(gate.bank.submit(instruction), /CHECK_TEST_RECIPIENT/);
    assert.deepEqual(gate.posts, []);
  }
});

test('recheck before dispatch and retain read-only lookup after recipient access changes', async () => {
  let ready = true;
  const gate = fixture(() => ready ? Response.json(recipient()) : new Response(null, { status: 503 }));
  assert.equal(await gate.payout.funds(), 12500);
  ready = false;
  await assert.rejects(gate.bank.submit(instruction), /TEST_PROVIDER_UNAVAILABLE/);
  assert.equal(await gate.bank.lookup(instruction), null);
  assert.deepEqual(gate.posts, []);
});

test('only a specific Stripe 400 with a request reference establishes recipient rejection', async () => {
  const error = {type:'invalid_request_error',code:'insufficient_capabilities_for_transfer'};
  const headers = {'Request-Id':'req_TestLog1234'};
  const submit = (response:Response) => fixture(() => Response.json(recipient()), response).bank.submit(instruction);
  await assert.rejects(submit(Response.json({error},{status:400,headers})), /RECIPIENT_TRANSFER_REJECTED/);
  for (const response of [
    Response.json({error},{status:500,headers}),
    Response.json({error},{status:400}),
    Response.json({error},{status:400,headers:{'Request-Id':'invalid'}}),
    Response.json({error:{...error,code:'idempotency_error'}},{status:400,headers}),
  ]) await assert.rejects(submit(response), /TEST_PROVIDER_UNAVAILABLE/);
});
