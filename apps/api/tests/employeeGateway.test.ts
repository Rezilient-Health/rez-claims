import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { SignJWT, generateKeyPair, exportJWK } from 'jose';
import { createApiServer } from '@rez-claims/api';
import { employeeGateway, oktaTestProvider } from '@rez-claims/api';

const issuer = 'https://id.invalid/oauth2/claims';
const origin = 'https://employee.invalid';
const clientId = 'test-claims';
const expected = {
  environment: 'test',
  revision: 'one',
  issuer,
  clientId,
  audience: clientId,
  callback: origin + '/api/employee/callback',
  signedOut: origin + '/signed-out',
  employeesOnly: true,
  assignmentRef: 'mapping',
  provisioningRef: 'access',
  rotationOwnerRef: 'security',
};
const now = () => Math.floor(Date.now() / 1000);
const registration = {
  expected,
  supplied: {
    registration: expected,
    recordRef: 'test',
    recordedAt: new Date(Date.now() - 1000).toISOString(),
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  },
};

test('tenant registration is scoped to test, exact endpoints and reviewed issuer', () => {
  for (const change of [
    { environment: 'production' },
    { callback: origin + '/other' },
    { clientId: 'elsewhere' },
    { audience: 'other' },
    { issuer: 'http://id.invalid/oauth2/claims' },
    { employeesOnly: false },
  ]) {
    const record = { ...expected, ...change };
    assert.throws(() =>
      oktaTestProvider(
        { expected: record, supplied: { ...registration.supplied, registration: record } },
        'fixture',
      ),
    );
  }
});

test('offline OIDC through employee API uses scoped grants, browser binding and durable revocation', async (t) => {
  const keys = await generateKeyPair('RS256');
  const publicKey = { ...(await exportJWK(keys.publicKey)), kid: 'test', alg: 'RS256', use: 'sig' };
  let auth = new URLSearchParams();
  let change: Record<string, unknown> = {};
  let exchanges = 0;
  const provider = oktaTestProvider(registration, 'fixture', async (url, options) => {
    if (url === issuer + '/v1/keys') return Response.json({ keys: [publicKey] });
    assert.equal(url, issuer + '/v1/token');
    const values = new URLSearchParams(String(options.body));
    assert.equal(values.get('redirect_uri'), expected.callback);
    assert.equal(
      createHash('sha256').update(values.get('code_verifier')!).digest('base64url'),
      auth.get('code_challenge'),
    );
    exchanges++;
    const token = await new SignJWT({
      sub: 'person',
      employee: true,
      groups: ['claims'],
      iss: issuer,
      aud: clientId,
      nonce: auth.get('nonce'),
      iat: now(),
      exp: now() + 600,
      ...change,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .sign(keys.privateKey);
    return Response.json({
      id_token: token,
      access_token: 'unused',
      token_type: 'Bearer',
      expires_in: 600,
    });
  });
  const scope = { organization: 'test', group: 'one' };
  const grant = {
    ...scope,
    sub: 'person',
    role: 'reviewer',
    grantId: randomUUID(),
    employeeId: randomUUID(),
  };
  let grants = [grant];
  const events: string[] = [];
  const ended = new Set<string>();
  let offline = false;
  const assignments = {
    claims: 'Claims Review',
    integration: 'Integration',
    ops: 'Operations',
    benefits: 'Benefits',
    finance: 'Finance',
    administration: 'Administration',
    audit: 'Audit',
    pricing: 'Pricing',
  } as const;
  const gateway = employeeGateway(provider, {
    ...scope,
    assignments,
    grants: () => grants,
    ledger: {
      async revoked(k) {
        if (offline) throw Error();
        return ended.has(k);
      },
      async end(k) {
        ended.add(k);
      },
      async record(event) {
        events.push(event);
      },
    },
  });
  const server = createApiServer(
    undefined,
    undefined,
    undefined,
    gateway.access,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    gateway,
  );
  server.listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const request = (
    path: string,
    cookie = '',
    method = 'GET',
    headers: Record<string, string> = {},
  ) =>
    fetch('http://127.0.0.1:' + address.port + path, {
      method,
      redirect: 'manual',
      headers: { cookie, origin, ...headers },
    });
  const cookies = (r: Response, name: string) => {
    const c = r.headers.getSetCookie().find((s) => s.startsWith('__Host-' + name + '='));
    assert.match(c ?? '', /Path=\/; Secure; HttpOnly; SameSite=Lax/);
    return c!.split(';')[0]!;
  };
  async function start() {
    const res = await request('/api/employee/start', '', 'POST');
    assert.equal(res.status, 303);
    const url = new URL(res.headers.get('location')!);
    assert.equal(url.origin + url.pathname, issuer + '/v1/authorize');
    auth = url.searchParams;
    assert.equal(auth.get('code_challenge_method'), 'S256');
    return {
      path: '/api/employee/callback?code=test&state=' + auth.get('state'),
      cookie: cookies(res, 'claims-attempt'),
    };
  }
  const login = async () => {
    const { path, cookie } = await start();
    return request(path, cookie);
  };
  assert.equal(
    (await request('/api/employee/start', '', 'POST', { origin: 'https://other.invalid' })).status,
    403,
  );
  const a = await start();
  const b = await start();
  assert.equal((await request(a.path, b.cookie)).headers.get('location'), '/?access-denied');
  assert.equal((await request(b.path, b.cookie)).headers.get('location'), '/?access-denied');
  assert.equal(exchanges, 0);
  for (change of [
    { iss: 'https://other.invalid' },
    { aud: 'other' },
    { nonce: 'other' },
    { employee: false },
    { groups: [] },
    { groups: ['claims', 'other'] },
    { groups: ['other'] },
    { role: 'admin' },
    { exp: now() - 200 },
    { sub: 'missing' },
  ]) {
    assert.equal((await login()).headers.get('location'), '/?access-denied');
  }
  change = {};
  for (grants of [
    [],
    [grant, grant],
    [{ ...grant, group: 'other' }],
    [{ ...grant, role: 'finance' }],
  ]) {
    assert.equal((await login()).headers.get('location'), '/?access-denied');
  }
  grants = [grant];
  for (const [id, role] of Object.entries({
    integration: 'observer',
    ops: 'observer',
    benefits: 'benefits',
    finance: 'finance',
    administration: 'admin',
    audit: 'observer',
    pricing: 'pricing',
  })) {
    change = { groups: [id] };
    grants = [{ ...grant, role }];
    const entry = cookies(await login(), 'claims');
    const session = await (await request('/api/session', entry)).json();
    assert.equal(session.role, role);
    assert.equal(session.employeeTeam, assignments[id as keyof typeof assignments]);
    assert.equal((await request('/api/operations', entry)).status, 403);
    if (role === 'observer')
      assert.equal((await request('/api/schedule-inbox', entry)).status, 403);
    assert.equal(
      (
        await request('/api/session/logout', entry, 'POST', {
          'x-claims-workspace': role + ':' + session.workspaceKey,
        })
      ).status,
      200,
    );
  }
  grants = [grant];
  change = {};
  const priorSignouts = ended.size;
  const pending = await start();
  const signed = await request(pending.path, pending.cookie);
  assert.equal(signed.headers.get('location'), '/');
  const cookie = cookies(signed, 'claims');
  assert.equal(
    (await request(pending.path, pending.cookie)).headers.get('location'),
    '/?access-denied',
  );
  const result = await request('/api/session', cookie);
  const info = await result.json();
  assert.equal(info.employeeTeam, 'Claims Review');
  assert.equal(info.role, 'reviewer');
  assert.ok(info.expiresAt <= Date.now() + 300000);
  assert.equal(info.employeeId, undefined);
  assert.equal((await request('/api/session', cookie, 'POST')).status, 403);
  assert.equal((await request('/api/operations', cookie)).status, 403);
  const logout = (scope: string) =>
    request('/api/session/logout', cookie, 'POST', { 'x-claims-workspace': scope });
  assert.equal((await logout('reviewer:' + randomUUID())).status, 401);
  assert.equal((await logout('reviewer:' + info.workspaceKey)).status, 200);
  assert.equal((await request('/api/session', cookie)).status, 401);
  assert.equal(ended.size, priorSignouts + 1);
  const second = cookies(await login(), 'claims');
  grants = [{ ...grant, grantId: randomUUID() }];
  assert.equal((await request('/api/session', second)).status, 401);
  grants = [grant];
  assert.equal((await request('/api/session', second)).status, 401);
  const third = cookies(await login(), 'claims');
  offline = true;
  assert.equal((await request('/api/session', third)).status, 401);
  offline = false;
  assert.equal((await request('/api/session', third)).status, 401);
  await gateway.stop();
  assert.deepEqual(events.slice(-8), [
    'LOGOUT',
    'STARTED',
    'ISSUED',
    'REVOKED',
    'STARTED',
    'ISSUED',
    'REVOKED',
    'STOPPED',
  ]);
});
