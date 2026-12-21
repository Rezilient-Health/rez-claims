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
      const { role } = mapLabEmployee(payload.kind, payload.groups);
      if (!role || role !== current.role) return null;
      return {
        role,
        employeeId: current.employeeId,
        expiresAt: payload.exp * 1000,
        workspaceKey: current.workspaceKey,
      };
    } catch {
      return null;
    }
  };
}

import { ManagedSessions } from '@rez-claims/contracts';

// The gateway supplies short-lived signed bearer tokens. A replacement directory
// snapshot can revoke an already-open browser session before the next write.
export function scopedEmployeeAccess(
  publicKey: CryptoKey,
  directory: () => unknown,
  scope: { organization: string; group: string },
) {
  return syntheticEmployeeAccess(publicKey, (id) => {
    const row = ManagedSessions.parse(directory()).find((r) => r.tokenId === id);
    return row && row.organization === scope.organization && row.group === scope.group
      ? row
      : undefined;
  });
}
