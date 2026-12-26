import type { TestRemittance } from './testRemittance.js';

type Claim = TestRemittance['claims'][number];
type Service = Claim['lines'][number];

// The abbreviated profile has one paid disposition and two fixed adjustment
// reasons. Any extension must first have an explicit encoding and readback.
export function fields<T extends object>(...allowed: (keyof T)[]) {
  const keys = new Set<string | number | symbol>(allowed);
  return (value: object) => Object.keys(value).every(key => keys.has(key));
}

const batchFields = fields<TestRemittance>('control', 'trace', 'payee', 'amount', 'claims');
const claimFields = fields<Claim>(
  'reference', 'control', 'form', 'payee', 'billed', 'paid', 'responsibility', 'lines',
);
export const supportedService = fields<Service>(
  'reference', 'procedure', 'modifiers', 'revenue', 'date', 'units',
  'billed', 'paid', 'contractual', 'responsibility',
);

export function supportedClaims(claims: readonly Claim[]) {
  return claims.every(claim => claimFields(claim) && claim.lines.every(supportedService));
}

export function supportedBatch(batch: Omit<TestRemittance, 'claims'> & { claims: readonly Claim[] }) {
  return batchFields(batch) && supportedClaims(batch.claims);
}
