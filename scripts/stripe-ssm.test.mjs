import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parameter, rehearsal, merchantSecret } from './stripe-ssm.mjs';

const settings = {
  key: 'rk_test_' + 'x'.repeat(24),
  email: 'fixture@rezilienthealth.com',
  account: 'acct_SyntheticOnly',
  reference: crypto.randomUUID(),
};
const fixture = (overrides = {}) => ({
  Name: parameter,
  Type: 'SecureString',
  Value: JSON.stringify({ ...settings, ...overrides }),
});
function mock(url, options) {
  assert.equal(options.method ?? 'GET', 'GET');
  assert.equal(options.body, undefined);
  assert.equal(options.redirect, 'error');
  const path = new URL(url).pathname;
  if (path.endsWith('/balance'))
    return Response.json({
      object: 'balance',
      livemode: false,
      available: [{ currency: 'usd', amount: options.headers.has('Stripe-Account') ? 0 : 100 }],
    });
  if (path.endsWith('/transfers'))
    return Response.json({ object: 'list', has_more: false, data: [] });
  if (path.endsWith('/ba_TestOnly'))
    return Response.json({
      object: 'bank_account',
      country: 'US',
      currency: 'usd',
      status: 'verified',
      id: 'ba_TestOnly',
    });
  assert.equal(path, '/v1/accounts/' + settings.account);
  return Response.json({
    object: 'account',
    id: settings.account,
    email: settings.email,
    payouts_enabled: true,
    capabilities: { transfers: 'active' },
  });
}

test('check is read only and never starts the API', async () => {
  const result = await rehearsal(['check'], fixture, mock, assert.fail);
  assert.equal(result, 'Test funds available. Transfer only.');
});
test('standard sandbox key passes the same read-only checks', async () => {
  const standard = () => fixture({ key: 'sk_test_' + 'x'.repeat(24) });
  assert.equal(
    await rehearsal(['check'], standard, mock, assert.fail),
    'Test funds available. Transfer only.',
  );
});
test('explicit start forwards validated settings only after test bank verification', async () => {
  let forwarded;
  const config = { testBank: 'ba_TestOnly' };
  const result = await rehearsal(
    ['start'],
    () => fixture(config),
    mock,
    (value) => {
      forwarded = value;
    },
  );
  assert.deepEqual(forwarded, { ...settings, ...config });
  assert.match(result, /Awaiting connected funds/);
});
test('wrong parameter, plaintext, publishable keys, live keys and malformed values fail before networking', async () => {
  let calls = 0;
  for (const row of [
    { ...fixture(), Name: '/wrong' },
    { ...fixture(), Type: 'String' },
    fixture({ key: 'pk_test_' + 'x'.repeat(24) }),
    fixture({ key: 'sk_live_' + 'x'.repeat(24) }),
    fixture({ key: 'rk_live_' + 'x'.repeat(24) }),
    fixture({ account: [settings.account] }),
    fixture({ extra: 'unexpected' }),
  ]) {
    await assert.rejects(
      rehearsal(
        ['start'],
        () => row,
        () => calls++,
        () => calls++,
      ),
      /SecureString/,
    );
  }
  assert.equal(calls, 0);
});
test('provider and CLI failures cannot echo sensitive text or start the API', async () => {
  let started = false;
  const fail = () => {
    throw Error(settings.key);
  };
  for (const read of [fail, fixture]) {
    await assert.rejects(
      rehearsal(['start'], read, fail, () => {
        started = true;
      }),
      (err) => !err.message.includes(settings.key),
    );
  }
  assert.equal(started, false);
});

test('merchant uses only the staged test key and refuses plaintext or live keys', () => {
  assert.equal(
    merchantSecret(() => fixture({ configured: false })),
    settings.key,
  );
  assert.throws(() => merchantSecret(() => ({ ...fixture(), Type: 'String' })), /SecureString/);
  assert.throws(
    () => merchantSecret(() => fixture({ key: 'sk_live_' + 'x'.repeat(20) })),
    /SecureString/,
  );
  assert.throws(
    () =>
      merchantSecret(() => {
        throw Error(settings.key);
      }),
    (e) => !e.message.includes(settings.key),
  );
});
