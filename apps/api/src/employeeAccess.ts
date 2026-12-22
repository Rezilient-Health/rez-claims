import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { EmployeeGrants, ManagedSessions, type EmployeeAudit } from '@rez-claims/contracts';
import { jwtVerify, type CryptoKey } from 'jose';
import { mapLabEmployee } from '@rez-claims/domain/employee-mapping';
import type { VerifiedEmployee } from '@rez-claims/contracts';

type ActiveSession = Pick<VerifiedEmployee, 'role' | 'workspaceKey' | 'employeeId'> & {
  sub: string;
};

// Disposable issuer only. The registry controls revocation and assigns an independent
// UI cache key. Never expose the bearer credential, subject or token ID to the UI.
export function syntheticEmployeeAccess(
  publicKey: CryptoKey,
  lookup: (tokenId: string) => ActiveSession | undefined,
) {
  return verifier(publicKey, lookup);
}

function verifier(
  publicKey: CryptoKey,
  lookup: (tokenId: string) => ActiveSession | undefined,
  managed?: { ledger: SessionLedger; digests: WeakMap<VerifiedEmployee, string> },
) {
  return async (authorization: string | undefined): Promise<VerifiedEmployee | null> => {
    if (!authorization?.startsWith('Bearer ')) return null;
    try {
      const { payload } = await jwtVerify(authorization.slice(7), publicKey, {
        issuer: 'https://synthetic.invalid',
        audience: 'rez-claims-demo',
        algorithms: ['ES256'],
        typ: 'at+jwt',
        maxTokenAge: '5m',
        requiredClaims: ['exp', 'sub', 'jti', 'iat'],
      });
      if (
        !payload.jti ||
        !payload.sub ||
        !payload.exp ||
        !payload.iat ||
        !Number.isSafeInteger(payload.exp) ||
        !Number.isSafeInteger(payload.iat) ||
        payload.exp <= payload.iat ||
        payload.exp - payload.iat > 300
      )
        return null;
      const current = lookup(payload.jti);
      if (!current || current.sub !== payload.sub) return null;
      const role = current.role;
      if (managed) {
        if (
          payload.kind !== 'employee' ||
          payload.groups !== undefined ||
          payload.role !== undefined
        )
          return null;
        if (await managed.ledger.revoked(sessionDigest(payload.jti))) return null;
        // The directory and grant can change while the ledger is pending.
        // Compare the full session binding, including the grant and workspace IDs.
        if (!isDeepStrictEqual(current, lookup(payload.jti)) || payload.exp * 1000 <= Date.now())
          return null;
      } else if (mapLabEmployee(payload.kind, payload.groups).role !== role) return null;
      const actor = Object.freeze({
        role,
        employeeId: current.employeeId,
        expiresAt: payload.exp * 1000,
        workspaceKey: current.workspaceKey,
      });
      managed?.digests.set(actor, sessionDigest(payload.jti));
      return actor;
    } catch {
      return null;
    }
  };
}

type SessionLedger = {
  revoked(digest: string): Promise<boolean>;
  end(digest: string, actor: EmployeeAudit): Promise<void>;
};
const sessionDigest = (id: string) => createHash('sha256').update(id).digest('hex');

// Each employer has a dedicated directory. Rotate the grant ID and issue a fresh
// session on reassignment so an existing credential cannot inherit a new role.
export function scopedEmployeeAccess(
  publicKey: CryptoKey,
  directory: () => unknown,
  scope: { organization: string; group: string },
  grants: () => unknown,
  ledger: SessionLedger,
) {
  // A directory refresh can replace the token between verification and logout.
  // Bind only the authenticated request to its original revocation record.
  const { organization, group } = scope;
  const digests = new WeakMap<VerifiedEmployee, string>();
  const verify = verifier(
    publicKey,
    (id) => {
      const row = ManagedSessions.parse(directory()).find((r) => r.tokenId === id);
      if (!row) return;
      const grant = EmployeeGrants.parse(grants()).find((g) => g.grantId === row.grantId);
      if (
        !grant ||
        grant.organization !== organization ||
        grant.group !== group ||
        grant.role !== row.expectedRole ||
        grant.employeeId !== row.employeeId ||
        grant.sub !== row.sub
      )
        return;
      return { ...row, role: grant.role };
    },
    { ledger, digests },
  );
  return Object.assign(verify, {
    async signOut(actor: VerifiedEmployee) {
      const digest = digests.get(actor);
      if (!digest) throw Error('SESSION_CHANGED');
      await ledger.end(digest, actor);
    },
  });
}
