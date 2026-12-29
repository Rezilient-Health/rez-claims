import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import test from 'node:test';
import { returnServer } from './merchant-return.mjs';

const env = {
  CLAIMS_DIRECT_TEST: 'on',
  CLAIMS_ENV: 'local',
  CLAIMS_DATA_MODE: 'synthetic',
  STRIPE_TEST_ORIGIN: 'https://sandbox.example.org',
};

test('merchant return is opt-in and isolated from other environments', () => {
  for (const override of [
    { CLAIMS_DIRECT_TEST: '' },
    { CLAIMS_ENV: 'production' },
    { CLAIMS_DATA_MODE: 'live' },
    { CLAIMS_MANAGED_TEST: 'on' },
    { CLAIMS_STRIPE_REHEARSAL: 'on' },
    { STRIPE_TEST_ORIGIN: 'http://sandbox.example.org' },
  ]) assert.throws(() => returnServer({ ...env, ...override }));
});

test('only known HTTPS return paths reach fixed Finance destinations', async (t) => {
  const server = returnServer(env).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  async function visit(path, method = 'GET', host = 'sandbox.example.org', proto = 'https') {
    const req = request({
      hostname: '127.0.0.1', port: server.address().port, path, method,
      headers: { host, 'x-forwarded-proto': proto },
    });
    const result = once(req, 'response');
    req.end();
    const [res] = await result;
    res.resume();
    return res;
  }
  for (const action of ['refresh', 'return', 'payment']) {
    const res = await visit('/sandbox/' + action + '?next=https://example.org&status=paid');
    assert.equal(res.statusCode, 303);
    assert.equal(res.headers.location, 'http://127.0.0.1:4311/operations?tab=Settings&section=payments&view=Finance&test=seller&connect=' + action);
    assert.equal(res.headers['referrer-policy'], 'no-referrer');
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.headers['set-cookie'], undefined);
  }
  for (const args of [
    ['/'], ['/api/session'], ['/operations'], ['/webhook'], ['//sandbox/return'],
    ['/sandbox/return', 'POST'], ['/sandbox/return', 'GET', 'other.example.org'],
    ['/sandbox/return', 'GET', 'sandbox.example.org', 'http'],
  ]) {
    const res = await visit(...args);
    assert.equal(res.statusCode, 404);
    assert.equal(res.headers.location, undefined);
  }
});
