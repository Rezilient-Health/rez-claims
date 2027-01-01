import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isDeepStrictEqual } from 'node:util';
import { EmployeeGrants, type EmployeeAudit, type VerifiedEmployee } from '@rez-claims/contracts';
import type { Attempt, IdentityProvider } from './employeeProvider.js';

const roles = {
  Integration: 'observer',
  Operations: 'observer',
  Benefits: 'benefits',
  'Claims Review': 'reviewer',
  Finance: 'finance',
  Pricing: 'pricing',
  Administration: 'admin',
  Audit: 'observer',
} as const;
type Team = keyof typeof roles;
type Event = 'STARTED' | 'DENIED' | 'ISSUED' | 'EXPIRED' | 'REVOKED' | 'LOGOUT' | 'STOPPED';
type Options = {
  organization: string;
  group: string;
  grants(): unknown;
  assignments: Record<string, Team>;
  ledger: {
    revoked(hash: string): Promise<boolean>;
    end(hash: string, actor: EmployeeAudit): Promise<void>;
    record(action: Event, actor?: EmployeeAudit, team?: Team): Promise<void>;
  };
};
type Grant = ReturnType<typeof EmployeeGrants.parse>[number];
type Entry = { actor: VerifiedEmployee; grant: Grant; team: Team };
const random = () => randomBytes(32).toString('base64url');
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const session = '__Host-claims';
const binding = '__Host-claims-attempt';
function cookie(req: IncomingMessage, name: string) {
  const values = req.headers.cookie
    ?.split(';')
    .map((s) => s.trim())
    .filter((s) => s.startsWith(name + '='));
  return values?.length === 1 ? values[0]!.slice(name.length + 1) : '';
}
function setCookie(res: ServerResponse, name: string, token = '', age = 0) {
  res.appendHeader(
    'Set-Cookie',
    name + '=' + token + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + age,
  );
}

export function employeeGateway(provider: IdentityProvider, options: Options) {
  const { organization, group, grants, ledger } = options;
  const assignments = new Map(Object.entries(options.assignments));
  if (
    !assignments.size ||
    [...assignments].some(([id, team]) => !id.trim() || !Object.hasOwn(roles, team))
  )
    throw Error('INVALID_ASSIGNMENTS');
  const pending = new Map<string, Attempt & { until: number }>();
  const sessions = new Map<string, Entry>();
  const keys = new WeakMap<VerifiedEmployee, string>();
  let active = true;
  const current = (sub: string) =>
    EmployeeGrants.parse(grants()).find(
      (g) => g.sub === sub && g.organization === organization && g.group === group,
    );
  async function invalidate(key: string, event: 'REVOKED' | 'LOGOUT' | 'EXPIRED') {
    const entry = sessions.get(key);
    sessions.delete(key);
    if (!entry) return;
    const { actor, team } = entry;
    await ledger.end(key, actor);
    await ledger.record(event, actor, team);
  }
  async function verify(key: string | undefined) {
    if (!key || !active) return null;
    const entry = sessions.get(key);
    if (!entry) return null;
    const { actor, grant } = entry;
    try {
      if (
        !(await ledger.revoked(key)) &&
        active &&
        sessions.get(key) === entry &&
        provider.valid() &&
        actor.expiresAt > Date.now() &&
        isDeepStrictEqual(current(grant.sub), grant)
      )
        return actor;
    } catch {
      /* Directory and ledger outages invalidate this workspace. */
    }
    await invalidate(key, actor.expiresAt <= Date.now() ? 'EXPIRED' : 'REVOKED');
    return null;
  }
  const access = Object.assign(verify, {
    async signOut(actor: VerifiedEmployee) {
      const key = keys.get(actor);
      if (!key || sessions.get(key)?.actor !== actor) throw Error('SESSION_CHANGED');
      await invalidate(key, 'LOGOUT');
    },
  });
  async function route(req: IncomingMessage, res: ServerResponse): Promise<string | null> {
    const path = req.url?.split('?')[0];
    const key = digest(cookie(req, session));
    const fail = (status: number) => {
      res.statusCode = status;
      res.end(JSON.stringify({ error: 'employee_access_required' }));
      return null;
    };
    const redirect = (url: string) => {
      res.writeHead(303, { Location: url });
      res.end();
      return null;
    };
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (
      !active ||
      req.headers.authorization ||
      !path ||
      !path.startsWith('/api/') ||
      (req.method !== 'GET' && req.headers.origin !== provider.origin)
    )
      return fail(403);
    if (path === '/api/employee/start' || path === '/api/employee/callback') {
      try {
        if (!provider.valid()) throw Error();
        if (path === '/api/employee/start') {
          if (req.method !== 'POST' || req.url !== path) return fail(405);
          await invalidate(key, 'LOGOUT');
          setCookie(res, session);
          for (const [k, p] of pending) if (p.until <= Date.now()) pending.delete(k);
          pending.delete(digest(cookie(req, binding)));
          if (pending.size >= 256) return fail(503);
          const token = random();
          const attempt = {
            state: random(),
            nonce: random(),
            verifier: random(),
            until: Date.now() + 120000,
          };
          const url = await provider.authorize(attempt);
          await ledger.record('STARTED');
          if (!active || pending.size >= 256) throw Error();
          pending.set(digest(token), attempt);
          setCookie(res, binding, token, 120);
          return redirect(url.href);
        }
        if (req.method !== 'GET') return fail(405);
        const hash = digest(cookie(req, binding));
        const attempt = pending.get(hash);
        pending.delete(hash);
        setCookie(res, binding);
        const url = new URL(req.url!, provider.origin);
        const params = url.searchParams;
        if (
          !attempt ||
          attempt.until <= Date.now() ||
          params.has('error') ||
          params.getAll('code').length !== 1 ||
          !params.get('code') ||
          params.getAll('state').length !== 1 ||
          params.get('state') !== attempt.state
        )
          throw Error();
        const identity = await provider.redeem(url, attempt);
        const team = assignments.get(identity.group);
        const grant = current(identity.subject);
        if (
          !Number.isSafeInteger(identity.expires) ||
          !team ||
          !grant ||
          grant.role !== roles[team]
        )
          throw Error();
        const actor = Object.freeze({
          role: grant.role,
          employeeId: grant.employeeId,
          workspaceKey: randomUUID(),
          expiresAt: Math.min(identity.expires, Date.now() + 300000),
        });
        for (const [k, s] of sessions)
          if (s.actor.expiresAt <= Date.now()) await invalidate(k, 'EXPIRED');
        if (sessions.size >= 256 || actor.expiresAt <= Date.now()) throw Error();
        await ledger.record('ISSUED', actor, team);
        if (!active || attempt.until <= Date.now() || sessions.size >= 256) throw Error();
        const token = random();
        const id = digest(token);
        sessions.set(id, { actor, grant, team });
        keys.set(actor, id);
        if (!(await verify(id))) throw Error();
        setCookie(res, session, token, Math.ceil((actor.expiresAt - Date.now()) / 1000));
        return redirect('/');
      } catch {
        await ledger.record('DENIED');
        return redirect('/?access-denied');
      }
    }
    // Local runs and role switching are never available through the employee connector.
    if (path === '/api/session' && req.method !== 'GET') return fail(403);
    if (
      ![
        '/api/session',
        '/api/session/logout',
        '/api/schedule-inbox',
        '/api/schedule-payees',
        '/api/intake-rejections',
        '/api/correction-audit.csv',
      ].includes(path)
    )
      return fail(403);
    return key;
  }
  return {
    access,
    route,
    clear: (res: ServerResponse) => setCookie(res, session),
    team(actor: VerifiedEmployee) {
      return sessions.get(keys.get(actor) ?? '')?.team;
    },
    async stop() {
      active = false;
      sessions.clear();
      pending.clear();
      await ledger.record('STOPPED');
    },
  };
}
