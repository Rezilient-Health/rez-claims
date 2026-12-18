import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApiServer } from '@rez-claims/api';
import { defaults, type VerifiedEmployee } from '@rez-claims/contracts';

test('queue and alert refreshes share only matching reads before snapshot start', async (t) => {
  const sessions = new Map<string, VerifiedEmployee>();
  for (const role of ['admin', 'finance'] as const)
    sessions.set(role, {
      role, employeeId: randomUUID(), workspaceKey: randomUUID(), expiresAt: Date.now() + 60000,
    });
  sessions.set('other', { ...sessions.get('admin')!, workspaceKey: randomUUID() });
  let reads = 0, alerts = 0, auth = 0;
  let pause: (() => Promise<void>) | undefined;
  const server = createApiServer(undefined, undefined, {
    worklist: async () => ({ total: 0, items: [] }),
    list: async () => [],
    command: async () => assert.fail('unexpected command'),
    operate: async () => assert.fail('unexpected operation'),
    overview: async (coverage) => {
      const version = ++reads;
      if (pause) await pause();
      return { role: 'observer', version, runs: [], activity: [], rows: [],
        settings: { ...defaults, empty: !coverage } };
    },
    alerts: async ({ team }) => {
      alerts++;
      if (team === 'Engineering') throw Error('offline');
      return { total: team === 'Finance' ? 2 : 1, rows: [] };
    },
  }, async (token) => {
    auth++;
    return sessions.get(token ?? '') ?? null;
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const get = (token: string, path = 'operations') =>
    fetch('http://127.0.0.1:' + address.port + '/api/' + path, { headers: { authorization: token } });
  const burst = await Promise.all(['admin', 'admin', 'other', 'finance', 'invalid'].map((x) => get(x)));
  assert.equal(auth, 5);
  assert.equal(reads, 3);
  assert.equal(burst[4]!.status, 401);
  const [a, b, other, finance] = await Promise.all(burst.slice(0, 4).map((r) => r.json()));
  assert.deepEqual(a, b);
  assert.notEqual(a.version, other.version);
  assert.equal(a.role, 'admin');
  assert.equal(a.settings.empty, false);
  assert.equal(finance.role, 'finance');
  assert.equal(finance.settings.empty, true);

  function barrier() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => { resolve = done; });
    return { promise, resolve };
  }
  const started = barrier();
  const release = barrier();
  pause = async () => { pause = undefined; started.resolve(); await release.promise; };
  const first = get('admin');
  await started.promise;
  try {
    const second = await get('admin');
    assert.equal((await second.json()).version, 5);
  } finally {
    release.resolve();
  }
  assert.equal((await (await first).json()).version, 4);
  const results = await Promise.all(['Finance', 'Finance', 'Operations', 'Engineering'].map(
    (team) => get('admin', 'local-alerts?team=' + team),
  ));
  assert.equal(alerts, 3);
  assert.equal(results[3]!.status, 500);
  assert.deepEqual(await Promise.all(results.slice(0, 3).map(async (r) => (await r.json()).total)), [2, 2, 1]);
  assert.equal((await get('admin', 'local-alerts?team=Engineering')).status, 500);
  assert.equal(alerts, 4);
});

test('simultaneous alert team filters share a snapshot only within a matching employee scope and page', async (t) => {
  const employeeId = randomUUID();
  const workspaceKey = randomUUID();
  const otherWorkspace = randomUUID();
  const requests: string[][] = [];
  let authenticated = 0;
  const server = createApiServer(undefined, undefined, {
    worklist: async () => ({ total: 0, items: [] }),
    list: async () => [],
    command: async () => assert.fail('unexpected command'),
    alerts: async () => assert.fail('expected grouped read'),
    alertPages: async (_, teams) => {
      const version = requests.push(teams.map((team) => team ?? '').sort());
      return new Map(teams.map((team) => [team ?? '', { total: version, rows: [] }]));
    },
  }, async (token) => {
    authenticated++;
    return { role: 'admin', employeeId, workspaceKey: token === 'other' ? otherWorkspace : workspaceKey,
      expiresAt: Date.now() + 60000 };
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const get = async (query: string, authorization = 'first') => {
    const response = await fetch('http://127.0.0.1:' + address.port + '/api/local-alerts?' + query,
      { headers: { authorization } });
    assert.equal(response.status, 200);
    return (await response.json()).total;
  };
  const [all, pricing, finance, other, next, limit] = await Promise.all([
    get(''), get('team=Pricing'), get('team=Finance'), get('team=Pricing', 'other'),
    get('team=Pricing&page=1'), get('team=Pricing&review=5'),
  ]);
  assert.equal(authenticated, 6);
  assert.equal(all, pricing);
  assert.equal(all, finance);
  assert.equal(new Set([all, other, next, limit]).size, 4);
  assert.deepEqual(requests[all - 1], ['', 'Finance', 'Pricing']);
  assert.notEqual(await get('team=Pricing'), pricing);
});
