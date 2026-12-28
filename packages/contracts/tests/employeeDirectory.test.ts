import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EmployeeGrants, ManagedSessions } from '@rez-claims/contracts';

const id = (digit: number) => `abcdef0${digit}-1234-4567-8000-0123456789ab`;
const grant = {
  organization: 'SYN-ORG', group: 'SYN-A', role: 'reviewer', sub: 'Member',
  employeeId: id(1), grantId: id(2),
};
const session = {
  sub: grant.sub, employeeId: grant.employeeId, grantId: grant.grantId,
  tokenId: id(3), workspaceKey: id(4), expectedRole: grant.role,
};

test('directory uniqueness matches database UUID identity and preserves issuer subjects', () => {
  const second = { ...grant, sub: 'member', employeeId: id(5), grantId: id(6), role: 'finance' };
  assert.ok(EmployeeGrants.safeParse([grant, second]).success);
  for (const field of ['employeeId', 'grantId'] as const)
    assert.equal(EmployeeGrants.safeParse([grant, {
      ...second, [field]: grant[field].toUpperCase(),
    }]).success, false);
  const fresh = { ...session, tokenId: id(7), workspaceKey: id(8) };
  assert.ok(ManagedSessions.safeParse([session, fresh]).success);
  for (const field of ['workspaceKey', 'tokenId'] as const)
    assert.equal(ManagedSessions.safeParse([session, {
      ...fresh, [field]: session[field].toUpperCase(),
    }]).success, false);
});
