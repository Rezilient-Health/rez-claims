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
  assert.equal(auth, 9); // Five initial checks and four independent release checks.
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
  // Each request checks access before joining a read and again before delivery.
  assert.equal(authenticated, 12);
  assert.equal(requests.length, 4);
  assert.equal(all, pricing);
  assert.equal(all, finance);
  assert.equal(new Set([all, other, next, limit]).size, 4);
  assert.deepEqual(requests[all - 1], ['', 'Finance', 'Pricing']);
  assert.notEqual(await get('team=Pricing'), pricing);
});

test('queue rechecks access and distinguishes invalid evidence, disconnects and timeouts', async (t) => {
  let employee: VerifiedEmployee = {
    role: 'admin', employeeId: randomUUID(), workspaceKey: randomUUID(), expiresAt: Date.now() + 60000,
  };
  let reads = 0;
  let failure = '';
  const server = createApiServer(undefined, undefined, {
    worklist: async () => ({ total: 0, items: [] }),
    list: async () => [],
    command: async () => assert.fail('unexpected command'),
    operate: async () => assert.fail('unexpected operation'),
    overview: async () => {
      reads++;
      if (failure === 'invalid') return {} as never;
      if (failure === 'changed' || failure === 'revoked')
        employee = { ...employee, workspaceKey: randomUUID() };
      if (failure === 'revoked' || (failure === 'recover' && reads === 1))
        throw Object.assign(new Error('private detail'), { code: 'P1017' });
      if (failure.startsWith('P')) throw Object.assign(new Error('private detail'), { code: failure });
      return { role: 'admin', version: reads, runs: [], activity: [], rows: [], settings: defaults };
    },
  }, async () => employee);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  for (const [problem, expected, count] of [
    ['invalid', 409, 1], ['changed', 401, 1], ['revoked', 401, 1], ['recover', 200, 2],
    ['P1017', 503, 2], ['P2024', 503, 1], ['P2028', 503, 1],
  ] as const) {
    failure = problem;
    reads = 0;
    const response: Response = await fetch('http://127.0.0.1:' + address.port + '/api/operations');
    assert.equal(response.status, expected, problem);
    assert.equal(reads, count);
    const body = await response.json();
    if (expected === 200) assert.equal(body.version, 2);
    else assert.deepEqual(body, { error: expected === 401 ? 'unauthorized' :
      expected === 409 ? 'unverified_queue' : 'queue_read_unavailable' });
  }
});

test('payment evidence can be shared before the read, never across batches or authorization changes', { timeout: 10000 }, async (t) => {
  const employee = {
    role: 'observer' as const, employeeId: randomUUID(), workspaceKey: randomUUID(), expiresAt: Date.now() + 60000,
  };
  const batch = randomUUID();
  let reads = 0;
  let revoked = false;
  // Only requests authorized before the snapshot starts may share it. Release
  // the first four together so TCP scheduling cannot split this test burst.
  let release!: () => void;
  const ready = new Promise<void>((resolve) => { release = resolve; });
  let checks = 0;
  const server = createApiServer(undefined, undefined, {
    worklist: async () => ({ total: 0, items: [] }),
    command: async () => assert.fail('unexpected command'),
    list: async (_before, _id, coverage) => {
      assert.equal(coverage, false);
      reads++;
      revoked = true;
      return [];
    },
  }, async (token) => {
    if (++checks === 4) release();
    await ready;
    return token === 'revoked' && revoked ? null : employee;
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const get = (id: string, authorization: string, audit = false) =>
    fetch('http://127.0.0.1:' + address.port + '/api/payment-' +
      (audit ? 'audit' : 'register') + '.csv?batch=' + id + (audit ? '&claim=' + randomUUID() : ''),
      { headers: { authorization } });
  const burst = await Promise.all([
    get(batch, 'revoked'), get(batch, 'valid'), get(batch, 'valid', true), get(randomUUID(), 'valid'),
  ]);
  assert.equal(checks, 8); // Initial authorization and release for each export.
  assert.deepEqual(burst.map((r) => r.status), [401, 404, 404, 404]);
  assert.equal(reads, 2);
  assert.equal((await get(batch, 'valid')).status, 404);
  assert.equal(reads, 3);
});
