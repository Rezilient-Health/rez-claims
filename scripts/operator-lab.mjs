import { labGroups } from '@rez-claims/domain/employee-mapping';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT } from 'jose';
import { createApiServer, syntheticEmployeeAccess } from '@rez-claims/api';

// Ephemeral issuer for the disposable drill. No credential endpoint or persistent key.
export async function operatorLab(store, sandboxOperator) {
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const issuer = 'https://synthetic.invalid';
  const audience = 'rez-claims-demo';
  const sessions = new Map();
  async function issue(role, overrides = {}, employeeId = sandboxOperator ?? randomUUID()) {
    const sub = randomUUID(),
      jti = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const jwt = await new SignJWT({
      iss: issuer,
      aud: audience,
      sub,
      jti,
      iat: now,
      exp: now + 300,
      kind: 'employee',
      groups: [Array.from(labGroups).find(([, mapped]) => mapped === role)?.[0] ?? role],
      ...overrides,
    })
      .setProtectedHeader({ alg: 'ES256', typ: 'at+jwt' })
      .sign(privateKey);
    sessions.set(jti, { sub, role, employeeId, workspaceKey: randomUUID() });
    return {
      jwt,
      employeeId,
      changeRole: (newRole) => {
        if (sessions.has(jti))
          sessions.set(jti, { sub, role: newRole, employeeId, workspaceKey: randomUUID() });
      },
      revoke: () => sessions.delete(jti),
    };
  }
  const verify = syntheticEmployeeAccess(publicKey, (id) => sessions.get(id));
  const afterVerification = new Map();
  const server = createApiServer(undefined, undefined, store, async (authorization) => {
    const verified = await verify(authorization);
    const interrupt = afterVerification.get(authorization);
    if (verified && interrupt) {
      afterVerification.delete(authorization);
      interrupt();
    }
    return verified;
  });
  const close = () => {
    sessions.clear();
    server.close();
    server.closeAllConnections();
  };
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const endpoint = 'http://127.0.0.1:' + server.address().port + '/api/';
    const request = (jwt, command, route = 'local-runs', preview) =>
      fetch(endpoint + route, {
        method: command ? 'POST' : 'GET',
        headers: {
          ...(preview && {
            'X-Report-Agreement': preview.agreement,
            'X-Report-Version': preview.version,
          }),
          ...(jwt ? { authorization: 'Bearer ' + jwt } : {}),
          'x-role': 'sandbox',
          'content-type': 'application/json',
          'x-synthetic-run': '1',
        },
        ...(command ? { body: JSON.stringify(command) } : {}),
        signal: AbortSignal.timeout(5000),
      });
    const revoked = await issue('admin');
    revoked.revoke();
    for (const jwt of [
      undefined,
      revoked.jwt,
      'malformed',
      (await issue('admin', { kind: 'partner' })).jwt,
      (await issue('admin', { groups: [] })).jwt,
      (await issue('admin', { groups: ['lab-admin', 'lab-review'] })).jwt,
      (await issue('reviewer', { groups: ['lab-admin'] })).jwt,
      (await issue('reviewer', { sub: randomUUID() })).jwt,
      (await issue('sandbox')).jwt,
      (await issue('partner')).jwt,
      (await issue('finance', { exp: 1 })).jwt,
      (await issue('admin', { exp: Math.floor(Date.now() / 1000) + 3600 })).jwt,
      (await issue('admin', { aud: 'other' })).jwt,
      (await issue('admin', { iss: 'other' })).jwt,
    ]) {
      const response = await request(jwt);
      assert.equal(response.status, 401);
      await response.body.cancel();
    }
    const roles = new Map();
    for (const role of ['admin', 'reviewer', 'finance', 'observer', 'pricing', 'benefits'])
      roles.set(role, (await issue(role)).jwt);
    for (const [role, code] of [
      ['reviewer', 403],
      ['pricing', 403],
      ['admin', 200],
      ['observer', 200],
    ]) {
      const response = await request(roles.get(role), undefined, 'audit');
      assert.equal(response.status, code);
      await response.body.cancel();
    }
    const denied = async (role, command, route) => {
      const res = await request(roles.get(role), command, route);
      assert.equal(res.status, 403);
      assert.equal((await res.json()).error, 'permission_denied');
    };
    await denied('observer', { action: 'start', id: randomUUID(), trigger: 'INITIATION' });
    return {
      close,
      endpoint,
      request,
      issue,
      denied,
      // Keep the valid first verification result, then revoke its grant before dispatch.
      async revokeDuringSubmission(role, command, route) {
        const session = await issue(role);
        const key = 'Bearer ' + session.jwt;
        afterVerification.set(key, session.revoke);
        try {
          const response = await request(session.jwt, command, route);
          assert.equal(afterVerification.has(key), false);
          assert.equal(response.status, 401);
          assert.deepEqual(await response.json(), { error: 'unauthorized' });
          return session.employeeId;
        } finally {
          afterVerification.delete(key);
        }
      },
      async staleSession(role, command, route) {
        const session = await issue(role);
        const current = await request(session.jwt, undefined, 'session');
        assert.equal((await current.json()).role, role);
        session.changeRole('observer');
        const changed = await request(session.jwt, command, route);
        assert.equal(changed.status, 401);
        await changed.body.cancel();
        session.changeRole(role);
        session.revoke();
        const revoked = await request(session.jwt, command, route);
        assert.equal(revoked.status, 401);
        await revoked.body.cancel();
      },
      async run(role, command, route) {
        const res = await request(roles.get(role), command, route);
        const result = await res.json();
        if (!res.ok) throw Error(result.error);
        assert.equal(result.ok, true);
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
