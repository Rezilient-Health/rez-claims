import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApiServer } from '@rez-claims/api';

test('health/status are available while claim routes remain unavailable', async (t) => {
  const server = createApiServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(
    () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  );
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  assert.equal((await fetch(base + '/api/intake')).status, 503);
  assert.deepEqual(await (await fetch(`${base}/healthz`)).json(), { status: 'ok' });
  const status = await fetch(`${base}/api/status`);
  assert.equal(status.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await status.json(), {
    service: 'rez-claims',
    stage: 'foundation',
    dataMode: 'synthetic',
    storage: 'local',
    aiMode: 'off',
    claimsProcessingEnabled: false,
  });
  for (const path of ['/api/claims', '/api/payments', '/api/status?member=synthetic']) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: { code: 'not_found' } });
  }
  assert.equal((await fetch(`${base}/api/status`, { method: 'POST' })).status, 404);
});

test('older synthetic runs use a single opaque cursor', async (t) => {
  const calls: (string | undefined)[] = [];
  const server = createApiServer(undefined, undefined, {
    worklist: async () => ({ total: 0, items: [] }),
    list: async (before, batch) => {
      calls.push(before ?? batch);
      return [];
    },
    command: async () => {},
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const path = `http://127.0.0.1:${address.port}/api/local-runs?before=`;
  const id = 'fee250a1-ace2-4761-a03b-757b1d3a0459';
  assert.equal((await fetch(path + id)).status, 200);
  for (const invalid of ['', 'invalid', id + '&before=' + id])
    assert.equal((await fetch(path + invalid)).status, 400);
  assert.equal((await fetch(path.replace('before', 'batch') + id)).status, 200);
  assert.deepEqual(calls, [id, id]);
  const work = path.split('/api/')[0] + '/api/local-work';
  assert.equal((await fetch(work + '?kind=HELD&hours=24&page=1')).status, 200);
  for (const bad of ['page=-1', 'hours=1.5', 'kind=FAKE', 'kind=HELD&kind=HELD', 'extra=1'])
    assert.equal((await fetch(work + '?' + bad)).status, 400);
});
