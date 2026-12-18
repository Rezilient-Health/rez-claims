import { test } from 'node:test';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { createApiServer } from '@rez-claims/api';

for (const mode of ['sandbox', 'reviewer'] as const)
  test('synthetic sessions respect ' + mode + ' boundary', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const api = createApiServer(undefined, undefined, undefined, mode);
    api.listen(0, '127.0.0.1');
    await once(api, 'listening');
    t.after(() => {
      api.close();
      api.closeAllConnections();
    });
    const addr = api.address();
    assert.ok(addr && typeof addr !== 'string');
    const url = 'http://127.0.0.1:' + addr.port + '/api/';
    const login = (role: string, cookie = '') =>
      fetch(url + 'session', {
        method: 'POST',
        headers: { 'x-synthetic-run': '1', 'x-synthetic-operator': role, cookie },
      });
    const read = (cookie: string) => fetch(url + 'operator', { headers: { cookie } });
    const response = await login('pricing');
    if (mode !== 'sandbox') {
      assert.equal(response.status, 404);
      assert.equal((await (await read('')).json()).role, 'reviewer');
      return;
    }
    assert.equal((await login('partner')).status, 403);
    const cookie = response.headers.get('set-cookie')!;
    assert.match(cookie, /HttpOnly; SameSite=Strict/);
    const token = cookie.split(';')[0]!;
    assert.equal((await (await read(token)).json()).role, 'pricing');
    assert.equal((await read('rez_claims_lab=expired')).status, 401);
    const switched = await login('benefits', token);
    assert.equal((await read(token)).status, 401);
    const next = switched.headers.get('set-cookie')!.split(';')[0]!;
    assert.equal((await (await read(next)).json()).role, 'benefits');
    t.mock.timers.tick(30 * 60000 - 1);
    assert.equal((await read(next)).status, 200);
    t.mock.timers.tick(1);
    assert.equal((await read(next)).status, 401);
    const resumed = (await login('benefits', next)).headers.get('set-cookie')!.split(';')[0]!;
    assert.equal((await read(resumed)).status, 200);
    await login('logout', resumed);
    assert.equal((await read(resumed)).status, 401);
    assert.equal((await read(next)).status, 401);
  });

test('managed employee sessions disclose only the role, expiry and workspace boundary', async (t) => {
  const now = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now });
  const workspaceKey = crypto.randomUUID();
  const employee = {
    employeeId: crypto.randomUUID(),
    role: 'reviewer' as const,
    workspaceKey,
    expiresAt: now + 30000,
  };
  let current: unknown = employee;
  const server = createApiServer(
    undefined,
    undefined,
    undefined,
    async () => current as typeof employee,
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const url = 'http://127.0.0.1:' + addr.port + '/api/';
  const response = await fetch(url + 'session');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), {
    mode: 'managed',
    role: employee.role,
    expiresAt: employee.expiresAt,
    workspaceKey,
  });
  for (current of [
    'admin',
    null,
    { ...employee, role: 'sandbox' },
    { ...employee, role: 'partner' },
    { ...employee, workspaceKey: 'invalid' },
    { ...employee, employeeId: undefined },
    { ...employee, sub: 'synthetic' },
    { ...employee, expiresAt: null },
  ]) {
    const denied = await fetch(url + 'operator');
    assert.equal(denied.status, 401);
    assert.deepEqual(await denied.json(), { error: 'unauthorized' });
  }
  current = employee;
  t.mock.timers.tick(30000);
  assert.equal((await fetch(url + 'session')).status, 401);
  assert.equal((await fetch(url + 'operator')).status, 401);
});
