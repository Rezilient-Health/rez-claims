import { CanonicalClaim } from '@rez-claims/contracts';

// CMS NPI Check Digit, identifier-only variant with the prefix contribution included.
export function validNpiChecksum(npi: string) {
  if (!/^\d{10}$/.test(npi)) return false;
  let sum = 24;
  for (let i = 0; i < 10; i++) {
    const value = Number(npi[i]) * (i % 2 === 0 ? 2 : 1);
    sum += value > 9 ? value - 9 : value;
  }
  return sum % 10 === 0;
}

function dates(c: CanonicalClaim) {
  return JSON.stringify([...new Set(c.lines.map((l) => l.serviceDate))].sort());
}
function services(c: CanonicalClaim) {
  return JSON.stringify(
    c.lines.map((l) => JSON.stringify([l.serviceDate, l.codeSystem, l.code, l.revenueCode])).sort(),
  );
}

// Only compare with distinct, previously accepted submissions. Transport replay is handled upstream.
export function intakeChecks(input: unknown, payer: string, prior: readonly CanonicalClaim[]) {
  if (!payer.trim()) throw new Error('PAYER_CONFIGURATION_REQUIRED');
  const result = CanonicalClaim.safeParse(input);
  if (!result.success) return { errors: ['INVALID_CLAIM'], holds: [] };
  const c = result.data;
  const errors: string[] = [];
  if (c.payerId !== payer) errors.push('PAYER_MISMATCH');
  if (c.filingIndicator !== 'CI') errors.push('INVALID_FILING_INDICATOR');
  if (!validNpiChecksum(c.billingNpi)) errors.push('INVALID_NPI_CHECKSUM');
  if (BigInt(c.billedCents) !== c.lines.reduce((sum, l) => sum + BigInt(l.billedCents), 0n))
    errors.push('CHARGE_MISMATCH');
  const similar = prior.filter(
    (p) => p.memberId === c.memberId && p.billingNpi === c.billingNpi && dates(p) === dates(c),
  );
  if (similar.some((p) => p.claimReference === c.claimReference)) errors.push('EXACT_DUPLICATE');
  const possible = !errors.length && similar.some((p) => services(p) === services(c));
  return { errors, holds: possible ? ['POTENTIAL_DUPLICATE'] : [] };
}
