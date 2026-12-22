import { percentageCents } from './percentage.js';
import type { CanonicalClaim, LocalReview } from '@rez-claims/contracts';
import { reviewGate } from './reviewGate.js';

type Schedule = {
  id: string;
  effective_from: Date;
  effective_through: Date;
  entries: {
    entry_id: string;
    percent_bps: number | null;
    code_start: string;
    code_end: string;
    code_system: string;
    setting: string;
    modifiers: string[];
    basis: string;
    rate_cents: number | null;
  }[];
};

// Only equal-width numeric suffixes with a shared prefix have a defined range in the fixture profile.
function width(code: string, start: string, end: string) {
  if (start === code && end === code) return 0n;
  if (start.length !== code.length || end.length !== code.length || code < start || code > end)
    return null;
  const parts = [start, end, code].map((x) => /^([A-Z]*)([0-9]+)$/.exec(x));
  const [a, b, c] = parts;
  if (!a || !b || !c || a[1] !== b[1] || a[1] !== c[1]) return null;
  return BigInt(b[2]!) - BigInt(a[2]!);
}

type Service = Pick<
  CanonicalClaim['lines'][number],
  'code' | 'codeSystem' | 'serviceDate' | 'units' | 'modifiers' | 'billedCents'
>;

export function claimForm(claim: Pick<CanonicalClaim, 'type' | 'billType'>) {
  if (claim.type === '837P') return 'PB';
  return /^13[0-9X]$/.test(claim.billType ?? '') ? 'HB_OUTPATIENT' : null;
}

export function localLine<T extends Service>(
  claim: Pick<CanonicalClaim, 'type' | 'billType'>,
  line: T,
  schedule: Schedule,
) {
  const code = line.code ?? '';
  const day = new Date(line.serviceDate);
  const form = claimForm(claim);
  const setting = form === 'PB' ? 'PROFESSIONAL' : form === 'HB_OUTPATIENT' ? 'OUTPATIENT' : null;
  const candidates = schedule.entries
    .flatMap((e) => {
      if (
        e.code_system !== 'SYN' ||
        line.codeSystem !== 'SYN' ||
        e.setting !== setting ||
        JSON.stringify(e.modifiers) !== JSON.stringify(line.modifiers)
      )
        return [];
      const span = width(code, e.code_start, e.code_end);
      return span === null ? [] : [{ span, e }];
    })
    .sort((a, b) => (a.span === b.span ? 0 : a.span < b.span ? -1 : 1));
  const tied = candidates.length > 1 && candidates[0]!.span === candidates[1]!.span;
  const validDate = day >= schedule.effective_from && day <= schedule.effective_through;
  const match = tied || !validDate ? undefined : candidates[0]?.e;
  let hold: string | null = null,
    paid: number | null = null;
  if (!setting)
    hold = /^11[0-9X]$/.test(claim.billType ?? '')
      ? 'INPATIENT_METHOD_UNSET'
      : 'UNSUPPORTED_BILL_TYPE';
  else if (!validDate) hold = 'SCHEDULE_NOT_EFFECTIVE';
  else if (tied) hold = 'AMBIGUOUS_CODE_MATCH';
  else if (!match) hold = 'CODE_NOT_ON_SCHEDULE';
  else if (!/^[1-9][0-9]*$/.test(line.units) || !Number.isSafeInteger(Number(line.units)))
    hold = 'UNSUPPORTED_RATE_OR_UNITS';
  else {
    let allowed: bigint | null = null;
    if (match.basis === 'PER_UNIT' && match.rate_cents !== null)
      allowed = BigInt(match.rate_cents) * BigInt(line.units);
    if (match.basis === 'PERCENT_OF_CHARGES' && match.percent_bps !== null)
      allowed = percentageCents(line.billedCents, match.percent_bps);
    if (allowed === null) hold = 'UNSUPPORTED_RATE_OR_UNITS';
    else if (allowed < 0n || allowed > BigInt(Number.MAX_SAFE_INTEGER)) hold = 'BALANCE_ERROR';
    else if (allowed > BigInt(line.billedCents)) hold = 'BILLED_LESS_THAN_ALLOWED';
    else paid = Number(allowed);
  }
  return {
    code,
    units: line.units,
    serviceDate: line.serviceDate,
    modifiers: line.modifiers,
    entryId: match?.entry_id ?? null,
    basis: match?.basis ?? null,
    rate: match?.rate_cents ?? match?.percent_bps ?? null,
    hold,
    billed: line.billedCents,
    paid,
    adjustment: paid === null ? null : line.billedCents - paid,
  };
}

export function priceLines(
  claim: Pick<CanonicalClaim, 'type' | 'billType'> & { lines: Service[] },
  schedule: Schedule,
) {
  const holds = new Set<string>();
  const lines = claim.lines.map((line) => localLine(claim, line, schedule));
  for (const line of lines) if (line.hold) holds.add(line.hold);
  const total = lines.some((l) => l.paid === null)
    ? null
    : lines.reduce((sum, l) => sum + l.paid!, 0);
  if (lines.some((line) => line.paid === 0)) holds.add('ZERO_PAY_REVIEW');
  if (total !== null && !Number.isSafeInteger(total)) throw Error('UNSAFE_TOTAL');
  return { lines, total, holds };
}

// Only the generated SYN fixture schedule is eligible. No fallback to a real or unsigned partner rate.
export function priceLocal(
  claim: CanonicalClaim,
  prior: CanonicalClaim[],
  snapshot: Parameters<typeof reviewGate>[0]['snapshot'],
  schedule: Schedule,
) {
  const { lines, total, holds } = priceLines(claim, schedule);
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
    evidence: result.eligibility.evidence,
    lines,
    total,
  };
  return { review, holds: result.holds };
}
