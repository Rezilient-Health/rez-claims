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
  const register = path.split('/api/')[0] + '/api/payment-register.csv';
  for (const suffix of [
    '',
    '?batch=invalid',
    '?batch=' + id + '&claim=' + id,
    '?batch=' + id + '&batch=' + id,
  ]) {
    const result = await fetch(register + suffix);
    assert.equal(result.status, 400);
    assert.equal(result.headers.has('content-disposition'), false);
  }
  assert.deepEqual(calls, [id, id]);
  const missing = await fetch(register + '?batch=' + id);
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('cache-control'), 'no-store');
  assert.equal(missing.headers.has('content-disposition'), false);
  assert.deepEqual(calls, [id, id, id]);
  const work = path.split('/api/')[0] + '/api/local-work';
  assert.equal((await fetch(work + '?kind=HELD&hours=24&page=1')).status, 200);
  for (const bad of ['page=-1', 'hours=1.5', 'kind=FAKE', 'kind=HELD&kind=HELD', 'extra=1'])
    assert.equal((await fetch(work + '?' + bad)).status, 400);
});

test('only known integrity failures expose a safe reason on local and group commands', async (t) => {
  let problem = 'SCHEDULE_CHANGED';
  const fail = async () => {
    throw new Error(problem);
  };
  const server = createApiServer(undefined, undefined, {
    worklist: async () => ({ total: 0, items: [] }),
    list: async () => [],
    command: fail,
    operate: fail,
    overview: fail,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const id = 'fee250a1-ace2-4761-a03b-757b1d3a0459';
  for (const group of [false, true]) {
    const path = group ? 'operations' : 'local-runs';
    const error = group ? 'operation_conflict' : 'command_conflict';
    const post = (): Promise<Response> =>
      fetch('http://127.0.0.1:' + address.port + '/api/' + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-synthetic-run': '1' },
        body: JSON.stringify(
          group
            ? { action: 'group', batch: id, total: 100, items: [{ id, version: 1 }] }
            : { action: 'approve', id, version: 1 },
        ),
      });
    for (const [message, reason] of Object.entries({
      SCHEDULE_CHANGED: 'schedule',
      ROSTER_CHANGED: 'roster',
      REFERENCE_CHANGED: 'reference',
      BANK_EVIDENCE_MISMATCH: 'bank_history',
      REFERENCE_CONFLICT: 'bank_reference',
      RESPONSE_EVIDENCE_MISMATCH: 'remittance',
      INVALID_REMITTANCE: 'remittance',
      INVALID_REMITTANCE_LINE: 'remittance',
      INVALID_ACKNOWLEDGMENT: 'acknowledgment',
      SUBMISSION_MISMATCH: 'submission',
      INVALID_HISTORY: 'review_history',
      REPRICE_REQUIRED: 'reprice',
    })) {
      problem = message;
      const result = await post();
      assert.equal(result.status, 409);
      assert.deepEqual(await result.json(), { error, reason });
    }
    problem = 'SCHEDULE_CHANGED unknown detail';
    assert.deepEqual(await (await post()).json(), { error });
    problem = 'FORBIDDEN';
    assert.equal((await post()).status, 403);
  }
});

test('comparison downloads verify both runs and recheck employee access on every request', async (t) => {
  const batch = crypto.randomUUID();
  const baseline = crypto.randomUUID();
  const report = (id: string, returned: number) => {
    const totals = {
      people: 1,
      claims: 1,
      lines: 1,
      billed: 30000,
      approved: 12500,
      billedDifference: 17500,
      settled: 12500,
      returned,
      net: 12500 - returned,
      outstanding: returned,
    };
    return {
      batch: id,
      totals,
      excluded: 0,
      ledgerNet: totals.net,
      employers: [{ group: 'SYN-A', totals }],
      groups: [{ group: 'SYN-A', plan: 'SYN-PLAN', totals, sites: [{ site: null, totals }] }],
      unresolved: [],
    };
  };
  let reversal = 0;
  let admin = true;
  const workspaceKey = crypto.randomUUID();
  const employeeId = crypto.randomUUID();
  const server = createApiServer(
    undefined,
    undefined,
    {
      worklist: async () => ({ total: 0, items: [] }),
      list: async () => [],
      command: async () => {},
      registeredReport: async () => report(batch, 0),
      registeredComparison: async () => ({
        current: report(batch, 0),
        baseline: report(baseline, reversal),
      }),
    },
    async () => ({
      role: admin ? 'admin' : 'reviewer',
      workspaceKey,
      employeeId,
      expiresAt: Date.now() + 60000,
    }),
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port + '/api/registered-report';
  const query = '?batch=' + batch + '&baseline=' + baseline;
  const response = await fetch(base + query);
  assert.equal(response.status, 200);
  const version = response.headers.get('X-Report-Version');
  assert.match(version ?? '', /^[0-9a-f]{64}$/);
  const url = base + '.csv' + query + '&version=' + version + '&group=SYN-A';
  assert.equal((await fetch(url)).status, 200);
  const sites = url + '&detail=sites';
  const download = await fetch(sites);
  assert.equal(download.status, 200);
  assert.equal(
    download.headers.get('content-disposition'),
    'attachment; filename="registered-sites-SYN-A-' + batch + '.csv"',
  );
  assert.equal(
    (await download.text()).trim().split('\r\n')[1],
    'SYN-A,SYN-PLAN,unverified,,,1,1,1,30000,12500,17500,12500,0,12500,0',
  );
  for (const invalid of [
    base + query + '&from=2026-01-01',
    base + query + '&through=2026-12-31',
    base + query + '&from=2026-02-30&through=2026-12-31',
    base + query + '&from=2026-06-01&through=2026-05-31',
    base + '.csv?batch=' + batch + '&from=2026-01-01&through=2026-12-31',
    sites + '&detail=sites',
    url + '&detail=person',
    base + '.csv?batch=' + batch + '&detail=sites',
    base + query + '&detail=sites',
  ]) {
    assert.equal((await fetch(invalid)).status, 400);
  }
  assert.equal((await fetch(sites.replace('SYN-A', 'SYN-B'))).status, 404);
  // A store returning an unfiltered report must never satisfy a period request.
  assert.equal((await fetch(base + query + '&from=2026-01-01&through=2026-12-31')).status, 409);
  reversal = 12500;
  assert.equal((await fetch(sites)).status, 412);
  const stale = await fetch(url);
  assert.equal(stale.status, 412);
  assert.deepEqual(await stale.json(), { error: 'report_changed' });
  assert.equal(stale.headers.has('content-disposition'), false);
  admin = false;
  assert.equal((await fetch(sites)).status, 403);
  assert.equal((await fetch(url)).status, 403);
  assert.equal((await fetch(base + query)).status, 403);
});

test('registry requires directory access even without a configured store', async (t) => {
  for (const [role, expected] of [
    ['finance', 403],
    ['observer', 403],
    ['reviewer', 403],
    ['admin', 503],
  ] as const) {
    const server = createApiServer(undefined, undefined, undefined, role);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => {
      server.close();
      server.closeAllConnections();
    });
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const pageResponse = await fetch('http://127.0.0.1:' + address.port + '/api/patients/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-synthetic-run': '1' },
      body: JSON.stringify({
        mode: 'browse',
        search: '',
        selected: null,
        directoryPage: 0,
        historyPage: 0,
      }),
    });
    assert.equal(pageResponse.status, expected);
    assert.equal(pageResponse.headers.get('cache-control'), 'no-store');
    for (const suffix of ['', '?claim=fee250a1-ace2-4761-a03b-757b1d3a0459']) {
      const response: Response = await fetch(
        'http://127.0.0.1:' + address.port + '/api/patients' + suffix,
      );
      assert.equal(response.status, expected);
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
  }
});

test('a claim lookup cannot fall back to a directory, unrelated person or ambiguous match', async (t) => {
  const claim = 'fee250a1-ace2-4761-a03b-757b1d3a0459';
  const other = 'c0121fb0-edb5-4d39-a74b-745d1d101fed';
  const person = {
    id: other,
    token: 'SYN-M1',
    name: null,
    birthDate: null,
    coverage: [],
    claims: [
      {
        id: claim,
        receipt: other,
        submittedPayerId: 'SYN-P',
        receivedAt: '2026-12-16T10:00:00Z',
        serviceDate: '2026-12-15',
        type: '837P' as const,
        batch: null,
        state: 'INDEXED',
      },
    ],
  };
  let records = [person];
  const calls: (string | undefined)[] = [];
  const server = createApiServer(
    undefined,
    undefined,
    {
      worklist: async () => ({ total: 0, items: [] }),
      list: async () => [],
      command: async () => {},
      patients: async (id) => {
        calls.push(id);
        return records;
      },
    },
    'admin',
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port + '/api/patients?';
  for (const query of ['claim=', 'claim=partial', 'member=1', 'claim=' + claim + '&claim=' + other])
    assert.equal((await fetch(base + query)).status, 400);
  assert.deepEqual(calls, []);
  const url = base + 'claim=' + claim;
  assert.deepEqual(await (await fetch(url)).json(), [person]);
  assert.deepEqual(calls, [claim]);
  assert.equal((await fetch(base + 'claim=' + other)).status, 409);
  records = [person, person];
  const blocked = await fetch(url);
  assert.equal(blocked.status, 409);
  assert.deepEqual(await blocked.json(), { error: 'registry_unavailable' });
  records = [{ ...person, claims: [...person.claims, ...person.claims] }];
  assert.equal((await fetch(url)).status, 409);
  records = [];
  assert.deepEqual(await (await fetch(url)).json(), []);
});

test('patient search bounds input and rejects a widened claim response', async (t) => {
  const id = 'fee250a1-ace2-4761-a03b-757b1d3a0459';
  const second = 'c0121fb0-edb5-4d39-a74b-745d1d101fed';
  let calls = 0;
  const server = createApiServer(
    undefined,
    undefined,
    {
      worklist: async () => ({ total: 0, items: [] }),
      list: async () => [],
      command: async () => {},
      registryPage: async () => {
        calls++;
        const first = { id, token: 'SYN-M1', name: null, count: 1 };
        return {
          revision: '1'.repeat(64),
          total: 2,
          people: [first, { ...first, id: second, token: 'SYN-M2' }],
          profile: {
            ...first,
            birthDate: null,
            coverage: [],
            claims: [
              {
                id,
                receipt: second,
                submittedPayerId: 'SYN-P',
                serviceDate: '2026-12-15',
                receivedAt: '2026-12-16T10:00:00Z',
                type: '837P',
                batch: null,
                state: 'INDEXED',
              },
            ],
          },
          historyTotal: 1,
        };
      },
    },
    'admin',
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = 'http://127.0.0.1:' + address.port + '/api/patients/search';
  const post = (input: unknown) =>
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-synthetic-run': '1' },
      body: JSON.stringify(input),
    });
  const query = { mode: 'claim', claim: id, historyPage: 0 };
  const browse = { mode: 'browse', search: '', selected: null, directoryPage: 0, historyPage: 0 };
  assert.equal((await fetch(url)).status, 405);
  for (const invalid of [
    { ...query, search: '' },
    { ...query, historyPage: -1 },
    { ...query, historyPage: 1 },
    { ...browse, directoryPage: 1 },
    { ...browse, directoryPage: 1.5 },
    { ...browse, search: 'x'.repeat(97) },
  ])
    assert.equal((await post(invalid)).status, 400);
  assert.equal((await post({ ...browse, search: 'x'.repeat(3000) })).status, 413);
  assert.equal(calls, 0);
  const blocked = await post(query);
  assert.equal(blocked.status, 409);
  assert.deepEqual(await blocked.json(), { error: 'registry_unavailable' });
  assert.equal((await post(browse)).status, 200);
  assert.equal(calls, 2);
});

test('Finance and Operations reviews enforce separate roles and stale evidence checks', async (t) => {
  const command = {
    action: 'review_return',
    id: crypto.randomUUID(),
    settlementReference: crypto.randomUUID(),
    returnReference: crypto.randomUUID(),
    amount: 12500,
    version: 7,
  };
  for (const role of [
    'finance',
    'sandbox',
    'admin',
    'reviewer',
    'pricing',
    'benefits',
    'observer',
  ] as const) {
    const saved: unknown[] = [];
    const unexpected = async () => {
      throw Error('unexpected command');
    };
    const server = createApiServer(
      undefined,
      undefined,
      {
        worklist: async () => ({ total: 0, items: [] }),
        list: async () => [],
        command: unexpected,
        overview: unexpected,
        operate: async (input) => {
          if (input.action === 'review_rejection' && saved.includes('rejection'))
            throw Error('REJECTION_REVIEW_CONFLICT');
          if (input.action === 'review_rejection') {
            saved.push('rejection');
            return;
          }
          if (saved.length) throw Error('RETURN_REVIEW_CONFLICT');
          saved.push(input);
        },
      },
      role,
    );
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => {
      server.close();
    });
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const post = (body: unknown) =>
      fetch('http://127.0.0.1:' + address.port + '/api/operations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
        body: JSON.stringify(body),
      });
    const authorized = role === 'finance' || role === 'sandbox';
    assert.equal((await post(command)).status, authorized ? 200 : 403, role);
    if (authorized) {
      const retry = await post(command);
      assert.equal(retry.status, 409);
      assert.equal((await retry.json()).reason, 'return_review');
      for (const changes of [
        { amount: 0 },
        { amount: 1.5 },
        { role: 'finance' },
        { returnReference: undefined },
        { settlementReference: undefined },
      ])
        assert.equal((await post({ ...command, ...changes })).status, 400);
    }
    assert.deepEqual([...saved], authorized ? [command] : []);
    const rejection = {
      action: 'review_rejection',
      id: command.id,
      version: 3,
      digest: 'a'.repeat(64),
      documentId: crypto.randomUUID(),
      response: 'TA1_REJECTED',
    };
    const operations = role === 'admin' || role === 'sandbox';
    assert.equal((await post(rejection)).status, operations ? 200 : 403);
    assert.equal(saved.includes('rejection'), operations);
    if (operations) {
      const duplicate = await post(rejection);
      assert.equal(duplicate.status, 409);
      assert.equal((await duplicate.json()).reason, 'rejection_review');
      for (const bad of [
        { response: '999_ACCEPTED' },
        { digest: '' },
        { documentId: undefined },
        { role: 'admin' },
      ])
        assert.equal((await post({ ...rejection, ...bad })).status, 400);
    }
  }
});

test('payment exports retry a lost read once, without coverage or stale authorization', async (t) => {
  const id = 'fee250a1-ace2-4761-a03b-757b1d3a0459';
  const employee = {
    employeeId: id,
    workspaceKey: id,
    role: 'observer' as const,
    expiresAt: Date.now() + 60000,
  };
  let active = employee;
  let attempts = 0;
  let failure = '';
  const server = createApiServer(
    undefined,
    undefined,
    {
      worklist: async () => ({ total: 0, items: [] }),
      command: async () => assert.fail('read-only'),
      list: async (before, batch, coverage) => {
        assert.deepEqual([before, batch, coverage], [undefined, id, false]);
        attempts++;
        if (failure === 'invalid') return [{}] as never;
        if (failure === 'changed') {
          active = { ...employee, workspaceKey: 'de2baf56-d26e-4111-b662-4a559dfe2333' };
          return [];
        }
        if (failure === 'expired') active = { ...employee, expiresAt: 1 };
        if (failure === 'recover' && attempts === 2) return [];
        const code = ['recover', 'expired'].includes(failure) ? 'P1017' : failure;
        throw Object.assign(new Error('private error detail'), { code });
      },
    },
    async () => active,
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port + '/api/payment-';
  for (const audit of [false, true]) {
    const url =
      base + (audit ? 'audit' : 'register') + '.csv?batch=' + id + (audit ? '&claim=' + id : '');
    for (const [problem, status, count, error] of [
      ['recover', 404, 2, audit ? 'claim_unavailable' : 'batch_unavailable'],
      ['ECONNRESET', 503, 2, 'payment_read_unavailable'],
      ['P2028', 503, 1, 'payment_read_unavailable'],
      ['unknown', 503, 1, 'payment_read_unavailable'],
      ['invalid', 409, 1, audit ? 'unverified_payment' : 'unverified_totals'],
      ['changed', 401, 1, 'unauthorized'],
      ['expired', 401, 1, 'unauthorized'],
    ] as const) {
      active = employee;
      failure = problem;
      attempts = 0;
      const result = await fetch(url);
      assert.equal(result.status, status);
      assert.equal(result.headers.has('content-disposition'), false);
      assert.equal(result.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await result.json(), { error });
      assert.equal(attempts, count);
    }
  }
});

test('local claim and worklist reads retry only a lost connection and recheck access', async (t) => {
  const session = {
    employeeId: crypto.randomUUID(),
    workspaceKey: crypto.randomUUID(),
    role: 'observer' as const,
    expiresAt: Date.now() + 120000,
  };
  let active = session;
  let attempts = 0;
  let problem = '';
  const read = () => {
    attempts++;
    if (problem === 'invalid') return true;
    if (problem === 'recover' && attempts === 2) return false;
    if (problem === 'changed') active = { ...session, workspaceKey: crypto.randomUUID() };
    throw Object.assign(new Error('internal database failure'), {
      code: ['recover', 'changed'].includes(problem) ? 'P1017' : problem,
    });
  };
  const server = createApiServer(undefined, undefined, {
    command: async () => assert.fail('read only'),
    list: async () => read() ? [{}] as never : [],
    worklist: async () => ({ total: read() ? -1 : 0, items: [] }),
  }, async () => active);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  for (const path of ['local-runs', 'local-runs?batch=' + session.employeeId,
    'local-work?kind=SERVICE_REVIEW_REQUIRED']) {
    for (const [failure, status, count] of [
      ['recover', 200, 2], ['ECONNRESET', 503, 2], ['P2028', 503, 1],
      ['invalid', 409, 1], ['changed', 401, 1],
    ] as const) {
      attempts = 0;
      active = session;
      problem = failure;
      const response: Response = await fetch('http://127.0.0.1:' + address.port + '/api/' + path);
      assert.equal(response.status, status, failure);
      assert.equal(attempts, count);
      assert.ok(!(await response.text()).includes('internal database failure'));
    }
  }
});
