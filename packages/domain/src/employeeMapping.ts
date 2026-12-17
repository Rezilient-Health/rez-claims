import type { Operator } from '@rez-claims/contracts';

type EmployeeRole = Exclude<Operator, 'sandbox'>;
export const labGroups = new Map<string, EmployeeRole>([
  ['lab-review', 'reviewer'],
  ['lab-pricing', 'pricing'],
  ['lab-benefits', 'benefits'],
  ['lab-finance', 'finance'],
  ['lab-admin', 'admin'],
  ['lab-audit', 'observer'],
]);

// Only for the isolated issuer. The caller verifies signatures and session state first.
export function mapLabEmployee(kind: unknown, groups: unknown) {
  if (kind !== 'employee') return { role: null, reason: 'Employee identity required' };
  if (!Array.isArray(groups) || !groups.length)
    return { role: null, reason: 'Missing claims group' };
  const roles = new Set<EmployeeRole>();
  for (const group of groups) {
    const role = typeof group === 'string' && labGroups.get(group);
    if (!role) return { role: null, reason: 'Unrecognized claims group' };
    roles.add(role);
  }
  if (roles.size !== 1) return { role: null, reason: 'Conflicting roles' };
  return { role: [...roles][0]!, reason: 'One matching role' };
}
