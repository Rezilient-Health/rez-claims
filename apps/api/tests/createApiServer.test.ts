import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApiServer } from '@rez-claims/api';

test('health/status are available while claim routes remain unavailable', async (t) => {
  const server = createApiServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  assert.equal((await fetch(base + '/api/intake')).status, 503);
  assert.deepEqual(await (await fetch(`${base}/healthz`)).json(), { status: 'ok' });
  const status = await fetch(`${base}/api/status`);
  assert.equal(status.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await status.json(), { service: 'rez-claims', stage: 'foundation', dataMode: 'synthetic', storage: 'local', aiMode: 'off', claimsProcessingEnabled: false });
  for (const path of ['/api/claims', '/api/payments', '/api/status?member=synthetic']) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: { code: 'not_found' } });
  }
  assert.equal((await fetch(`${base}/api/status`, { method: 'POST' })).status, 404);
});
