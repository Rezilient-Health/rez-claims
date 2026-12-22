import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { generateKeyPair, SignJWT } from 'jose';
import { scopedEmployeeAccess } from '@rez-claims/api';

test('recheck employee scope after the persistent sign-out lookup', async (t) => {
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const scope = { organization: 'SYN-ORG', group: 'SYN-A' };
  const identity = { sub: randomUUID(), employeeId: randomUUID(), grantId: randomUUID() };
  const row = {
    ...identity,
    tokenId: randomUUID(),
    workspaceKey: randomUUID(),
    expectedRole: 'reviewer',
  };
  const grant = { ...identity, ...scope, role: row.expectedRole };
  const expires = Math.floor(Date.now() / 1000) + 120;
  const token =
    'Bearer ' +
    (await new SignJWT({ kind: 'employee' })
      .setProtectedHeader({ alg: 'ES256', typ: 'at+jwt' })
      .setIssuer('https://synthetic.invalid')
      .setAudience('rez-claims-demo')
      .setSubject(row.sub)
      .setJti(row.tokenId)
      .setIssuedAt()
      .setExpirationTime(expires)
      .sign(privateKey));

  let sessions = [row],
    grants = [grant];
  let duringLookup = () => {};
  const verify = scopedEmployeeAccess(
    publicKey,
    () => sessions,
    scope,
    () => grants,
    {
      async revoked() {
        duringLookup();
        return false;
      },
      async end() {
        assert.fail('Verification cannot sign an employee out');
      },
    },
  );
  const changes = {
    'session withdrawn': () => {
      sessions = [];
    },
    'grant withdrawn': () => {
      grants = [];
    },
    'different employer': () => {
      grants = [{ ...grant, group: 'SYN-B' }];
    },
    'different organization': () => {
      grants = [{ ...grant, organization: 'SYN-OTHER' }];
    },
    'workspace rotated': () => {
      sessions = [{ ...row, workspaceKey: randomUUID() }];
    },
    'same role but different grant': () => {
      const grantId = randomUUID();
      sessions = [{ ...row, grantId }];
      grants = [{ ...grant, grantId }];
    },
    'role changed': () => {
      sessions = [{ ...row, expectedRole: 'finance' }];
      grants = [{ ...grant, role: 'finance' }];
    },
    'ambiguous directory': () => {
      sessions = [row, row];
    },
    'expired during lookup': () => {
      t.mock.method(Date, 'now', () => expires * 1000);
    },
  };
  for (const [name, change] of Object.entries(changes)) {
    sessions = [row];
    grants = [grant];
    duringLookup = () => {
      sessions = [{ ...row }];
      grants = [{ ...grant }];
    };
    assert.equal((await verify(token))?.employeeId, identity.employeeId);
    duringLookup = change;
    assert.ok((await verify(token)) === null, name);
  }
});
