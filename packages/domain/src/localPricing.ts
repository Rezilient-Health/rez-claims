import type { CanonicalClaim, LocalReview } from '@rez-claims/contracts';
import { reviewGate } from './reviewGate.js';

type Schedule = {
  id: string;
  effective_from: Date;
  effective_through: Date;
  entries: {
    code_start: string;
    code_end: string;
    code_system: string;
    setting: string;
    modifiers: string[];
    basis: string;
    rate_cents: number | null;
  }[];
};

// Only the generated SYN fixture schedule is eligible. No fallback to a real or unsigned partner rate.
export function priceLocal(
  claim: CanonicalClaim,
  prior: CanonicalClaim[],
  snapshot: Parameters<typeof reviewGate>[0]['snapshot'],
  schedule: Schedule,
) {
  const holds = new Set<string>();
  const lines = claim.lines.map((line) => {
    const code = line.code ?? '';
    const day = new Date(line.serviceDate);
    const entry = schedule.entries.filter(
      (e) =>
        day >= schedule.effective_from &&
        day <= schedule.effective_through &&
        e.setting === (claim.type === '837P' ? 'PROFESSIONAL' : 'OUTPATIENT') &&
        e.code_system === 'SYN' &&
        line.codeSystem === 'SYN' &&
        e.code_start === code &&
        e.code_end === code &&
        JSON.stringify(e.modifiers) === JSON.stringify(line.modifiers),
    );
    let paid: number | null = null;
    const match = entry[0];
    if (!match) holds.add('CODE_NOT_ON_SCHEDULE');
    else if (entry.length !== 1) holds.add('AMBIGUOUS_CODE_MATCH');
    else if (
      !/^[1-9][0-9]*$/.test(line.units) ||
      match.basis !== 'PER_UNIT' ||
      match.rate_cents === null
    )
      holds.add('UNSUPPORTED_RATE_OR_UNITS');
    else {
      const allowed = match.rate_cents * Number(line.units);
      if (!Number.isSafeInteger(allowed)) holds.add('BALANCE_ERROR');
      else if (allowed > line.billedCents) holds.add('BILLED_LESS_THAN_ALLOWED');
      else paid = allowed;
    }
    return {
      code,
      units: line.units,
      billed: line.billedCents,
      paid,
      adjustment: paid === null ? null : line.billedCents - paid,
    };
  });
  const total = lines.some((l) => l.paid === null)
    ? null
    : lines.reduce((sum, l) => sum + l.paid!, 0);
  if (total === 0) holds.add('ZERO_PAY_REVIEW');
  const result = reviewGate({
    claim,
    prior,
    snapshot,
    employerId: 'SYN-E',
    expectedPayer: 'SYN-P',
    pricingHolds: [...holds],
    ...(total === null
      ? {}
      : {
          amounts: {
            id: claim.claimReference,
            billed: claim.billedCents,
            paid: total,
            lines: lines.map((l) => ({
              billed: l.billed,
              paid: l.paid!,
              adjustments: [l.adjustment!],
            })),
          },
        }),
  });
  if (result.route !== 'MANUAL_REVIEW') throw new Error('INTAKE_CHANGED');
  const review: LocalReview = {
    roster: snapshot.id,
    schedule: schedule.id,
    eligible: !result.eligibility.holds.length,
    lines,
    total,
  };
  return { review, holds: result.holds };
}
