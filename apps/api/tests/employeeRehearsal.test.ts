import { createApiServer } from '@rez-claims/api';
import { commandWorkspace } from '@rez-claims/contracts';
import { once } from 'node:events';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { generateKeyPair, SignJWT } from 'jose';
import { employeeRehearsal } from '@rez-claims/api/employee-rehearsal';

async function fixture() {
  const keys = await generateKeyPair('ES256');
  const scope = { organization: 'SYN-ORG', group: 'SYN-GROUP' };
  const grant = { ...scope, employeeId: randomUUID(), grantId: randomUUID(), sub: 'SYN-USER', role: 'reviewer' };
  const revoked = new Set<string>();
  const events: object[] = [];
  const codes = new Map<string, { jwt: string; challenge: string }>();
  const state = { grants: [grant], outage: false, failAudit: false };
  const options = {
    ...scope, directoryKey: keys.publicKey,
    grants: () => {
      if (state.outage) throw Error('OFFLINE');
      return state.grants;
    },
    ledger: {
      async revoked(id: string) { return revoked.has(id); },
      async end(id: string) { revoked.add(id); },
    },
    async record(event: { action: string }) {
      if (state.failAudit && event.action === 'issued') throw Error('UNAVAILABLE');
      events.push(event);
    },
    async redeem(input: { code: string; verifier: string; callback: string }) {
      const saved = codes.get(input.code);
      codes.delete(input.code);
      if (!saved || createHash('sha256').update(input.verifier).digest('base64url') !== saved.challenge ||
        input.callback !== 'https://app.invalid/callback') throw Error('EXCHANGE_REFUSED');
      return saved.jwt;
    },
  };
  const app = await employeeRehearsal(options);
  async function prepare(binding = 'browser', extra = {}, target = app) {
    const { state, challenge, nonce } = target.start(binding);
    const code = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const jwt = await new SignJWT({ sub: grant.sub, kind: 'employee', assigned: true,
      nonce, iss: 'https://directory.invalid/claims', aud: 'synthetic-client',
      iat: now, exp: now + 90, ...extra })
      .setProtectedHeader({ alg: 'ES256' }).sign(keys.privateKey);
    codes.set(code, { jwt, challenge });
    return { state, code };
  }
  return { app, state, grant, revoked, events, prepare, options };
}

test('one callback issues one grant-bound workspace and logout revokes it', async () => {
  const { app, grant, events, prepare, revoked } = await fixture();
  const reply = await prepare();
  const [first, second] = await Promise.all([app.finish('browser', reply), app.finish('browser', reply)]);
  assert.ok(first);
  assert.equal(second, null);
  const actor = await app.access(first);
  assert.ok(actor);
  assert.equal(actor.employeeId, grant.employeeId);
  assert.equal(actor.role, grant.role);
  assert.ok(actor.expiresAt <= Date.now() + 90000);
  await app.access.signOut(actor);
  assert.equal(revoked.size, 1);
  assert.equal(await app.access(first), null);
  const fresh = await app.finish('browser', await prepare());
  assert.ok(fresh);
  assert.notEqual((await app.access(fresh))?.workspaceKey, actor.workspaceKey);
  assert.deepEqual(events, [{ action: 'denied' }, ...Array(2).fill({
    action: 'issued', employeeId: grant.employeeId, role: grant.role,
  })]);
});

test('cancellation, expiry, wrong browser and unavailable recording leave no session', async () => {
  const { app, prepare, events, state } = await fixture();
  const cancelled = await prepare();
  assert.equal(await app.finish('browser', { state: cancelled.state, error: 'access_denied' }), null);
  assert.equal(await app.finish('browser', cancelled), null);
  assert.equal(await app.finish('other', await prepare()), null);
  assert.equal(await app.finish('browser', await prepare('browser', { exp: 1 })), null);
  state.failAudit = true;
  assert.equal(await app.finish('browser', await prepare()), null);
  assert.deepEqual(events, [{ action: 'cancelled' }, ...Array(4).fill({ action: 'denied' })]);
});

test('callback lifetime and employee session expiry use separate deadlines', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { app, prepare } = await fixture();
  const old = await prepare();
  t.mock.timers.tick(120000);
  assert.equal(await app.finish('browser', old), null);
  const first = await app.finish('browser', await prepare());
  assert.ok(first);
  const actor = await app.access(first);
  assert.ok(actor);
  t.mock.timers.tick(actor.expiresAt - Date.now());
  assert.equal(await app.access(first), null);
  const renewed = await app.finish('browser', await prepare());
  assert.ok(renewed);
  assert.notEqual((await app.access(renewed))?.workspaceKey, actor.workspaceKey);
  assert.equal(await app.access(first), null);
});

test('only assigned employees with exactly one current grant in this employer can enter', async () => {
  const { app, prepare, state, grant, events } = await fixture();
  for (const claims of [
    { kind: 'partner' }, { assigned: false }, { sub: 'SYN-OTHER' },
    { role: 'admin' }, { groups: ['finance', 'reviewer'] },
    { aud: 'different-app' }, { iss: 'https://other.invalid' }, { nonce: 'old' },
  ]) assert.equal(await app.finish('browser', await prepare('browser', claims)), null);
  for (const grants of [
    [], [{ ...grant, organization: 'SYN-OTHER' }], [{ ...grant, group: 'OTHER' }],
    [grant, { ...grant, grantId: randomUUID(), role: 'finance' }],
    [{ ...grant, role: 'partner' }],
  ]) {
    state.grants = grants;
    assert.equal(await app.finish('browser', await prepare()), null);
  }
  assert.equal(events.length, 13);
  assert.ok(events.every(e => JSON.stringify(e) === '{"action":"denied"}'));
});

test('managed API rechecks role, scope and workspace and preserves sign-out attribution', async t => {
  const { app, prepare, state, grant, revoked } = await fixture();
  const server = createApiServer(undefined, undefined, undefined, app.access);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const base = 'http://127.0.0.1:' + addr.port + '/api/';
  let previous = '';
  for (const role of ['reviewer', 'finance', 'observer', 'admin', 'pricing', 'benefits']) {
    state.grants = [{ ...grant, grantId: randomUUID(), role }];
    const authorization = await app.finish('browser', await prepare());
    assert.ok(authorization);
    const read = () => fetch(base + 'session', { headers: { authorization } });
    const res = await read();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const session = await res.json();
    assert.equal(session.canSignOut, true);
    assert.equal(session.role, role);
    assert.equal(Object.hasOwn(session, 'employeeId'), false);
    assert.equal(Object.hasOwn(session, 'sub'), false);
    const workspace = commandWorkspace(session.role, session.workspaceKey);
    const logout = (key: string) => fetch(base + 'session/logout', {
      method: 'POST', headers: { authorization, 'x-claims-workspace': key },
    });
    if (previous) assert.equal((await logout(previous)).status, 401);
    previous = workspace;
    if (role === 'reviewer') {
      assert.equal((await logout(workspace)).status, 200);
    } else {
      const before = state.grants;
      state.grants = [];
      assert.equal((await read()).status, 401);
      state.grants = before;
    }
    assert.equal((await read()).status, 401);
    assert.equal((await logout(workspace)).status, 401);
  }
  assert.equal(revoked.size, 1);
});

test('directory outage invalidates workspaces and rollback requires a fresh sign-in', async () => {
  const { app, prepare, state, events, options } = await fixture();
  const first = await app.finish('browser', await prepare());
  assert.ok(first);
  state.outage = true;
  assert.equal(await app.access(first), null);
  state.outage = false;
  assert.equal(await app.access(first), null);
  const second = await app.finish('browser', await prepare());
  assert.ok(second);
  const pending = await prepare();
  await app.stop();
  assert.deepEqual(events.at(-1), { action: 'stopped' });
  assert.throws(() => app.start('browser'), /SIGN_IN_UNAVAILABLE/);
  assert.equal(await app.access(second), null);
  assert.equal(await app.finish('browser', pending), null);
  const restored = await employeeRehearsal(options);
  assert.equal(await restored.access(second), null);
  assert.equal(await restored.finish('browser', pending), null);
  const fresh = await restored.finish('browser', await prepare('browser', {}, restored));
  assert.ok(fresh && await restored.access(fresh));
});

test('stopping during exchange blocks issuance even when the stop recorder fails', async () => {
  const { options, prepare, events } = await fixture();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const app = await employeeRehearsal({
    ...options,
    async redeem(input) { await gate; return options.redeem(input); },
    async record(event) {
      if (event.action === 'stopped') throw Error('OFFLINE');
      await options.record(event);
    },
  });
  const pending = app.finish('browser', await prepare('browser', {}, app));
  await assert.rejects(app.stop(), /OFFLINE/);
  release();
  assert.equal(await pending, null);
  assert.throws(() => app.start('browser'), /SIGN_IN_UNAVAILABLE/);
  assert.deepEqual(events, [{ action: 'denied' }]);
});
