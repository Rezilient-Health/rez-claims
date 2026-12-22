import type { CanonicalClaim } from '@rez-claims/contracts';
import { checkEligibility } from './eligibility.js';
import { intakeChecks } from './intake.js';
import { assertBalanced } from './balance.js';

type Snapshot = Parameters<typeof checkEligibility>[0];
type Amounts = Parameters<typeof assertBalanced>[0]['claims'][number];
type ReviewInput = {
  claim: CanonicalClaim;
  expectedPayer: string;
  prior: readonly CanonicalClaim[];
  snapshot: Snapshot;
  employerId: string;
  amounts?: Amounts;
  pricingHolds: readonly string[];
};

// Local review-all path. No amount calculation, adjudication, approval or release.
export function reviewGate(input: ReviewInput) {
  const { claim, expectedPayer, prior, snapshot, employerId, amounts, pricingHolds } = input;
  const checks = intakeChecks(claim, expectedPayer, prior);
  if (checks.errors.length) return { route: 'INTAKE_ERROR', errors: checks.errors } as const;
  const eligibility = checkEligibility(snapshot, {
    memberId: claim.memberId,
    employerId,
    billingNpi: claim.billingNpi,
    serviceDates: claim.lines.map((l) => l.serviceDate),
  });
  const holds = new Set([...checks.holds, ...eligibility.holds, ...pricingHolds]);
  if (!amounts) holds.add('PRICING_REQUIRED');
  else {
    if (
      amounts.id !== claim.claimReference ||
      amounts.billed !== claim.billedCents ||
      amounts.lines.length !== claim.lines.length ||
      claim.lines.some((line, i) => line.billedCents !== amounts.lines[i]?.billed)
    )
      holds.add('BALANCE_ERROR');
    if (amounts.lines.some((line) => line.paid === 0)) holds.add('ZERO_PAY_REVIEW');
    try {
      assertBalanced({ amount: amounts.paid, claims: [amounts] });
    } catch {
      holds.add('BALANCE_ERROR');
    }
  }
  return { route: 'MANUAL_REVIEW', mode: 'off', holds: [...holds], eligibility } as const;
}
