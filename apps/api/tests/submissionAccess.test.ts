import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request } from 'node:http';
import { test, type TestContext } from 'node:test';
import { createApiServer } from '@rez-claims/api';
import { defaults, referenceTemplate, type VerifiedEmployee } from '@rez-claims/contracts';

const id = randomUUID();
const approve = { action: 'approve', id, version: 1 };
const initiate = { action: 'initiate', id, version: 1 };
const headers = { 'content-type': 'application/json', 'x-synthetic-run': '1' };

async function fixture(t: TestContext, access: Parameters<typeof createApiServer>[3]) {
  const writes: unknown[][] = [];
  const record = async (...args: unknown[]) => {
    writes.push(args);
  };
  const server = createApiServer(
    undefined,
    undefined,
    {
      worklist: async () => ({ total: 0, items: [] }),
      overview: async () => assert.fail('unexpected read'),
      list: async () => [],
      references: async () => [],
      command: async (command, role, employee, authorized) => {
        if (command.action === 'approve') {
          assert.ok(authorized);
          assert.equal(await authorized(), true);
        }
        await record(command, role, employee);
      },
      operate: record,
      importReference: record,
    },
    access,
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const root = 'http://127.0.0.1:' + address.port + '/api/';

  const login = async (role: string, cookie = '') => {
    const response = await fetch(root + 'session', {
      method: 'POST',
      headers: { ...headers, cookie, 'x-synthetic-operator': role },
    });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie')!.split(';')[0]!;
  };

  // The first chunk must reach the server before access changes. Hold the
  // closing brace until the second session request or managed change completes.
  const upload = async (
    path: string,
    value: unknown,
    change: () => Promise<unknown>,
    cookie = '',
  ) => {
    const body = JSON.stringify(value);
    const arriving = new Promise<void>((resolve) => {
      server.prependOnceListener('request', (incoming) => incoming.once('readable', resolve));
    });
    const req = request(root + path, { method: 'POST', headers: { ...headers, cookie } });
    const reply = once(req, 'response');
    req.write(body.slice(0, -1));
    await arriving;
    await change();
    req.end(body.slice(-1));
    const [response] = await reply;
    let contents = '';
    for await (const chunk of response) contents += chunk;
    assert.equal(response.statusCode, 401, contents);
    assert.deepEqual(JSON.parse(contents), { error: 'unauthorized' });
    assert.deepEqual(writes, []);
  };
  return { root, login, upload, writes };
}

for (const [path, role, value, next] of [
  ['local-runs', 'reviewer', approve, 'logout'],
  ['local-runs', 'finance', initiate, 'reviewer'],
  [
    'operations',
    'finance',
    { action: 'return_payment', id, version: 1, reference: randomUUID() },
    'finance',
  ],
  ['operations', 'admin', { action: 'configure', version: 1, settings: defaults }, 'logout'],
  ['local-references', 'admin', referenceTemplate, 'reviewer'],
  ['route-check', 'admin', { requestId: id, revision: 0, flow: 'inbound', profiles: defaults.connections }, 'logout'],
] as const) {
  test(
    'interrupts ' + path + ' when ' + role + ' switches to ' + next + ' during upload',
    { timeout: 5000 },
    async (t) => {
      const lab = await fixture(t, 'sandbox');
      const cookie = await lab.login(role);
      await lab.upload(path, value, () => lab.login(next, cookie), cookie);
    },
  );
}

for (const change of ['employee', 'workspace', 'role', 'expiry', 'revoked', 'unavailable']) {
  test(
    'stops a pending approval on managed session change · ' + change,
    { timeout: 5000 },
    async (t) => {
      const original: VerifiedEmployee = {
        employeeId: randomUUID(),
        workspaceKey: randomUUID(),
        role: 'reviewer',
        expiresAt: Date.now() + 60000,
      };
      let session: VerifiedEmployee | null = original;
      let unavailable = false;
      const lab = await fixture(t, async () => {
        if (unavailable) throw Error('verification unavailable');
        return session;
      });
      await lab.upload('local-runs', approve, async () => {
        switch (change) {
          case 'employee':
            session = { ...original, employeeId: randomUUID() };
            break;
          case 'workspace':
            session = { ...original, workspaceKey: randomUUID() };
            break;
          case 'role':
            session = { ...original, role: 'finance' };
            break;
          case 'expiry':
            session = { ...original, expiresAt: Date.now() - 1 };
            break;
          case 'revoked':
            session = null;
            break;
          case 'unavailable':
            unavailable = true;
            break;
        }
      });
      unavailable = false;
      session = original;
      const retry = await fetch(lab.root + 'local-runs', {
        method: 'POST',
        headers,
        body: JSON.stringify(approve),
      });
      assert.equal(retry.status, 200);
      assert.deepEqual(lab.writes, [
        [approve, 'reviewer', { employeeId: original.employeeId, role: 'reviewer' }],
      ]);
    },
  );
}

test('replacement simulated reviewer must act from a fresh workspace', async (t) => {
  const lab = await fixture(t, 'sandbox');
  const workspace = async (cookie: string) => {
    const res = await fetch(lab.root + 'session', { headers: { cookie } });
    const { role, workspaceKey } = await res.json();
    assert.equal(role, 'reviewer');
    assert.ok(workspaceKey);
    assert.ok(!cookie.includes(workspaceKey));
    return role + ':' + workspaceKey;
  };
  const first = await lab.login('reviewer');
  const oldScope = await workspace(first);
  const cookie = await lab.login('reviewer', first);
  const current = await workspace(cookie);
  assert.notEqual(current, oldScope);
  const send = (scope: string) =>
    fetch(lab.root + 'local-runs', {
      method: 'POST',
      headers: { ...headers, cookie, 'x-claims-workspace': scope },
      body: JSON.stringify(approve),
    });
  for (const stale of [oldScope, 'sandbox:local', '']) {
    const denied = await send(stale);
    assert.equal(denied.status, 401);
    assert.deepEqual(await denied.json(), { error: 'workspace_changed' });
  }
  assert.deepEqual(lab.writes, []);
  assert.equal((await send(current)).status, 200);
  assert.deepEqual(lab.writes, [[approve, 'reviewer', undefined]]);
});

test('stale evidence reads fail before querying intake or the payment register', async (t) => {
  const scopeHeader = 'x-claims-workspace';
  const lab = await fixture(t, 'sandbox');
  const first = await lab.login('admin');
  const original = await (await fetch(lab.root + 'session', { headers: { cookie: first } })).json();
  const replacement = await lab.login('admin', first);
  for (const path of [
    'intake/' + id,
    'local-runs?batch=' + id,
    'payment-register.csv?batch=' + id,
    'payment-audit.csv?batch=' + id + '&claim=' + id,
    'operations',
    'operator',
  ]) {
    const response = await fetch(lab.root + path, {
      headers: { cookie: replacement, [scopeHeader]: 'admin:' + original.workspaceKey },
    });
    assert.equal(response.status, 401, path);
    assert.equal(response.headers.has('content-disposition'), false);
    assert.deepEqual(await response.json(), { error: 'workspace_changed' });
  }
  const fresh = await fetch(lab.root + 'operator', { headers: { cookie: replacement } });
  assert.deepEqual(await fresh.json(), { role: 'admin' });
});
