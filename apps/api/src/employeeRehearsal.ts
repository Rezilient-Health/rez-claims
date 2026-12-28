import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { generateKeyPair, jwtVerify, SignJWT, type CryptoKey } from 'jose';
import { EmployeeGrants, type VerifiedEmployee } from '@rez-claims/contracts';
import { scopedEmployeeAccess } from './employeeAccess.js';

const issuer = 'https://directory.invalid/claims';
const clientId = 'synthetic-client';
const callback = 'https://app.invalid/callback';
type Attempt = { state: string; nonce: string; verifier: string; until: number };
type Session = {
  tokenId: string; grantId: string; employeeId: string;
  sub: string; expectedRole: VerifiedEmployee['role']; workspaceKey: string;
};
type Options = {
  organization: string;
  group: string;
  grants: () => unknown;
  ledger: Parameters<typeof scopedEmployeeAccess>[4];
  directoryKey: CryptoKey;
  redeem: (request: { code: string; verifier: string; callback: string }) => Promise<string>;
  record: (event: {
    action: 'issued' | 'denied' | 'cancelled' | 'stopped';
    employeeId?: string; role?: VerifiedEmployee['role'];
  }) => Promise<void>;
};

// Disposable, server-side test harness. No network transport, endpoint, or production issuer.
// The calling test gateway holds the browser binding and credentials outside the UI.
export async function employeeRehearsal(options: Options) {
  const { organization, group, directoryKey, redeem, record, grants, ledger } = options;
  const signing = await generateKeyPair('ES256');
  const attempts = new Map<string, Attempt>();
  const sessions = new Map<string, { row: Session; until: number }>();
  let active = true;
  const prune = () => {
    const now = Date.now();
    for (const [key, item] of attempts) if (item.until <= now) attempts.delete(key);
    for (const [key, item] of sessions) if (item.until <= now) sessions.delete(key);
  };
  function currentGrants() {
    try {
      const rows = EmployeeGrants.parse(grants()).filter(g =>
        g.organization === organization && g.group === group);
      const valid = new Map(rows.map(g => [g.grantId, g]));
      for (const [key, { row }] of sessions) {
        const grant = valid.get(row.grantId);
        if (!grant || grant.sub !== row.sub || grant.employeeId !== row.employeeId ||
            grant.role !== row.expectedRole) sessions.delete(key);
      }
      return rows;
    } catch {
      sessions.clear();
      throw Error('DIRECTORY_UNAVAILABLE');
    }
  }
  const access = scopedEmployeeAccess(signing.publicKey, () => {
    prune();
    return Array.from(sessions.values(), entry => entry.row);
  }, { organization, group }, currentGrants, ledger);
  function start(binding: string) {
    prune();
    if (!active || !binding || attempts.size >= 128) throw Error('SIGN_IN_UNAVAILABLE');
    const state = randomUUID();
    const nonce = randomUUID();
    const verifier = randomBytes(32).toString('base64url');
    attempts.set(binding, { state, nonce, verifier, until: Date.now() + 120000 });
    return { issuer, clientId, callback, state, nonce, method: 'S256' as const,
      challenge: createHash('sha256').update(verifier).digest('base64url') };
  }
  async function finish(binding: string, reply: { state: string; code?: string; error?: string }) {
    const pending = attempts.get(binding);
    attempts.delete(binding);
    const deny = async () => {
      await record({ action: 'denied' });
      return null;
    };
    if (!active || !pending || pending.until <= Date.now() || reply.state !== pending.state)
      return deny();
    if (reply.error === 'access_denied' && !reply.code) {
      await record({ action: 'cancelled' });
      return null;
    }
    if (reply.error !== undefined || !reply.code) return deny();
    let created: string | undefined;
    try {
      const result = await redeem({ code: reply.code, verifier: pending.verifier, callback });
      const { payload } = await jwtVerify(result, directoryKey, {
        issuer, audience: clientId, algorithms: ['ES256'], maxTokenAge: '2m',
        requiredClaims: ['sub', 'iat', 'exp', 'nonce'],
      });
      if (payload.nonce !== pending.nonce || payload.kind !== 'employee' ||
          payload.assigned !== true || payload.aud !== clientId || !payload.exp ||
          !Number.isSafeInteger(payload.exp) || payload.role !== undefined || payload.groups !== undefined)
        return deny();
      const grant = currentGrants().find(g => g.sub === payload.sub);
      if (!grant || !active) return deny();
      const row: Session = {
        sub: grant.sub, employeeId: grant.employeeId, expectedRole: grant.role,
        grantId: grant.grantId, workspaceKey: randomUUID(), tokenId: randomUUID(),
      };
      const now = Math.floor(Date.now() / 1000);
      const expires = Math.min(payload.exp, now + 300);
      const jwt = await new SignJWT({ kind: 'employee' })
        .setProtectedHeader({ alg: 'ES256', typ: 'at+jwt' })
        .setSubject(row.sub).setIssuer('https://synthetic.invalid').setAudience('rez-claims-demo')
        .setJti(row.tokenId).setIssuedAt(now).setExpirationTime(expires).sign(signing.privateKey);
      prune();
      if (!active || sessions.size >= 128 || pending.until <= Date.now()) return deny();
      created = row.tokenId;
      sessions.set(created, { row, until: expires * 1000 });
      const bearer = 'Bearer ' + jwt;
      const actor = await access(bearer);
      if (!actor) throw Error('NO_GRANT');
      await record({ action: 'issued', employeeId: actor.employeeId, role: actor.role });
      if (!active || pending.until <= Date.now() || !(await access(bearer))) throw Error('CHANGED');
      return bearer;
    } catch {
      if (created) sessions.delete(created);
      return deny();
    }
  }
  async function stop() {
    active = false;
    attempts.clear();
    sessions.clear();
    await record({ action: 'stopped' });
  }
  return { start, finish, access, stop };
}
