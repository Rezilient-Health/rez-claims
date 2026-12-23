import { schedule } from './draftPricing.js';
import { priceLines } from './localPricing.js';
import type { LocalRuns } from '@rez-claims/contracts';

type SyntheticClaim = LocalRuns[number]['claims'][number];

// This fixture uses the SYN code system. Never infer a code system for partner files.
export function previewZeroRate(claim: SyntheticClaim, reference: Reference) {
  const input = claim.submission;
  if (claim.scenario !== 'zero-pay' || input?.type !== '837P' || !input.lines.length ||
      claim.review?.total !== 0 || claim.referenceIssues?.length || claim.submissionIssue) return;
  return priceLines({
    type: input.type, billType: null,
    lines: input.lines.map(line => ({ ...line, codeSystem: 'SYN' })),
  }, schedule(reference));
}

import type { Reference, ScheduleCoverage, ScheduleRow } from '@rez-claims/contracts';

export function compareWrittenRate(reference: Reference, serviceDate: string, code: string, allowed: number) {
  if (reference.roster.verifiedThrough && serviceDate > reference.roster.verifiedThrough)
    return 'Obtain a roster that covers the service date.';
  const matching = reference.entries.filter(e => e.setting === 'PROFESSIONAL' && e.codeSystem === 'SYN' &&
    e.codeStart === code && e.codeEnd === code && !e.modifiers.length);
  if (serviceDate < reference.effectiveFrom || serviceDate > reference.effectiveThrough ||
      matching.length !== 1 || matching[0]?.basis !== 'PER_UNIT' || allowed <= 0)
    return 'Pricing needs one effective per-unit entry for this service.';
  if (matching[0].rateCents !== allowed)
    return 'The proposed rate differs from the written allowance. Keep the hold and request clarification.';
}

// Browser-only proposal experiments. No claim, payment, or production price output.
export type SampleLine = {
  section: 'Professional' | 'ASP' | 'IP' | 'OP';
  code: string;
  modifier: string;
  setting: 'Facility' | 'Non-facility';
  row: number;
  units: string;
  billed: string;
};

const fractionSuffix = ' (percentage fraction)';
function decimal(value: string) {
  const m = /^(\d{1,12})(?:\.(\d{1,25}))?$/.exec(value);
  if (!m) return null;
  const digits = m[2] ?? '';
  return { numerator: BigInt(m[1] + digits), denominator: 10n ** BigInt(digits.length) };
}
const halfUp = (n: bigint, d: bigint) => (n * 2n + d) / (2n * d);

export function simulateSchedule(rows: readonly ScheduleRow[], sample: SampleLine) {
  const professional = sample.section === 'Professional';
  const byCode = professional || sample.section === 'ASP';
  const code = sample.code.trim().toUpperCase();
  const modifier = sample.modifier.trim().toUpperCase();
  const stop = (reason: string, sources: ScheduleRow[] = []) => ({
    kind: 'review' as const,
    reason,
    sources,
  });
  if (byCode && !/^[A-Z0-9]{5}$/.test(code))
    return stop('Enter a five-character procedure code, including leading zeros.');
  if (professional && modifier && !/^[A-Z0-9]{2}$/.test(modifier))
    return stop('Enter one two-character modifier or leave it blank.');
  const candidates = rows.filter(
    (r) =>
      r.section === sample.section &&
      (byCode ? r.fields[0]?.trim().toUpperCase() === code : r.row === sample.row),
  );
  const matches = professional
    ? candidates.filter((r) => r.fields[1]?.trim().toUpperCase() === modifier)
    : candidates;
  if (!matches.length)
    return stop(
      candidates.length
        ? 'Code found, but the modifier does not match. No fallback rate was used.'
        : byCode
          ? 'No matching code in this section.'
          : 'Select a facility service row.',
      candidates,
    );
  if (matches.length !== 1)
    return stop('Multiple matches. Resolve the conflicting source rows.', matches);
  const source = matches[0]!;
  if (!byCode) {
    // Older review copies predate facility duplicate flags.
    const service = source.fields[2]?.trim().toUpperCase();
    if (!service) return stop('Verify the facility service name.', matches);
    const related = rows.filter((row) =>
      row.section === sample.section && row.fields[2]?.trim().toUpperCase() === service,
    );
    if (related.length > 1)
      return stop('Multiple matches. Resolve the conflicting source rows.', related);
  }
  const blocked = source.flags.filter((flag) => flag !== 'Rounding policy needed');
  if (blocked.length) return stop(blocked.join(' · '), matches);
  if (sample.section === 'ASP')
    return stop(
      'Drug reimbursement needs a verified ASP basis, conversion and effective period.',
      matches,
    );
  if (sample.section === 'IP')
    return stop('Inpatient grouping and pricing rules require contract confirmation.', matches);
  const method = professional ? 'Per unit' : source.fields[3];
  if (
    !professional &&
    (source.fields[1] !== 'OP' || !['Per Visit', 'Per Case'].includes(method ?? ''))
  )
    return stop(
      method === '% of Medicare'
        ? 'Requires a dated Medicare benchmark.'
        : 'Confirm the percentage basis, eligible charges and grouping rules before calculating.',
      matches,
    );
  const column = professional ? (sample.setting === 'Facility' ? 4 : 3) : 5;
  const rate = source.fields[column] ?? '';
  if (rate.endsWith(fractionSuffix))
    return stop('A percentage cannot be used as a fixed dollar rate.', matches);
  const value = decimal(rate);
  if (!value || value.numerator === 0n)
    return stop(
      'A positive fixed rate is required. Verify the source and any conversion rules.',
      matches,
    );
  if (!/^[1-9]\d{0,5}$/.test(sample.units))
    return stop(
      'Use positive whole units up to 999999. Fractional units need a contract rule.',
      matches,
    );
  if (!professional && sample.units !== '1')
    return stop('Test one visit or case at a time. Do not multiply by service lines.', matches);
  const billed = decimal(sample.billed);
  if (!billed || billed.denominator > 100n || !billed.numerator)
    return stop('Enter positive synthetic charges with at most two decimal places.', matches);
  const billedCents = (billed.numerator * 100n) / billed.denominator;
  const units = BigInt(sample.units);
  const n = value.numerator * 100n;
  const d = value.denominator;
  const perUnit = halfUp(n, d) * units;
  const perLine = halfUp(n * units, d);
  if ([perUnit, perLine, billedCents].some((v) => v > BigInt(Number.MAX_SAFE_INTEGER)))
    return stop('Example exceeds the supported amount range.', matches);
  const warnings: string[] = [];
  if (n % d !== 0n) warnings.push('Rounding policy needs confirmation.');
  if (perUnit !== perLine) warnings.push('Rounding order changes this example.');
  if (perUnit === 0n || perLine === 0n) warnings.push('Zero amount requires review.');
  if (perUnit > billedCents || perLine > billedCents)
    warnings.push('Charges below the example allowance. Confirm the lesser-of rule.');
  return {
    kind: 'example' as const,
    sources: matches,
    rate,
    method,
    column,
    perUnitCents: Number(perUnit),
    perLineCents: Number(perLine),
    billedCents: Number(billedCents),
    warnings,
  };
}

export function compareSchedules(
  previous: readonly ScheduleRow[],
  proposal: readonly ScheduleRow[],
) {
  const groups = new Map<string, { before: ScheduleRow[]; after: ScheduleRow[] }>();
  for (const [rows, side] of [
    [previous, 'before'],
    [proposal, 'after'],
  ] as const) {
    for (const row of rows) {
      const { section, fields } = row;
      // Text notes have no durable identifier. Compare by sheet and source position only.
      const parts =
        section === 'Professional'
          ? [fields[0], fields[1]]
          : section === 'ASP'
            ? [fields[0]]
            : section === 'Notes'
              ? [row.sheet, String(row.row)]
              : [fields[2]];
      const key = JSON.stringify([section, ...parts.map((v) => v?.trim().toUpperCase())]);
      const group = groups.get(key) ?? { before: [], after: [] };
      group[side].push(row);
      groups.set(key, group);
    }
  }
  return [...groups.values()].map((g) => {
    const a = g.before[0],
      b = g.after[0];
    const kind =
      g.before.length > 1 || g.after.length > 1
        ? 'Ambiguous'
        : !a
          ? 'Added'
          : !b
            ? 'Removed'
            : JSON.stringify([a.fields, a.flags]) === JSON.stringify([b.fields, b.flags])
              ? 'Unchanged'
              : 'Changed';
    return { ...g, kind };
  });
}

export function checkExpected(value: string, example: ReturnType<typeof simulateSchedule>) {
  if (!value) return '';
  if (example.kind !== 'example') return 'Comparison unavailable until the issue is resolved.';
  const parsed = decimal(value);
  if (!parsed || parsed.denominator > 100n)
    return 'Enter an expected amount with up to two decimals.';
  const expected = (parsed.numerator * 100n) / parsed.denominator;
  const unit = expected === BigInt(example.perUnitCents);
  const line = expected === BigInt(example.perLineCents);
  if (unit && line) return 'Matches the example allowance.';
  if (unit) return 'Matches only when rounding each unit first.';
  if (line) return 'Matches only when rounding the line total.';
  return 'Expected amount differs from the example.';
}

type Period = Pick<Reference, 'effectiveFrom' | 'effectiveThrough'>;
// Inputs are validated by Reference and ScheduleCoverage. Count lines rather
// than units and retain both directions when one claim has several dates.
export function comparePeriods(source: Period, draft: Period, claims: ScheduleCoverage['claims']) {
  const covers = (p: Period, date: string) => p.effectiveFrom <= date && date <= p.effectiveThrough;
  const totals = { added: 0, removed: 0, inside: 0, outside: 0 };
  const affected = claims.flatMap((c) => {
    const changes = c.days.flatMap((d) => {
      const before = covers(source, d.date),
        after = covers(draft, d.date);
      const kind = before ? (after ? 'inside' : 'removed') : after ? 'added' : 'outside';
      totals[kind] += d.lines;
      return before === after ? [] : [{ date: d.date, lines: d.lines, added: after }];
    });
    return changes.length ? [{ id: c.id, scenario: c.scenario, changes }] : [];
  });
  return { totals, affected };
}
export { comparePricing } from './draftPricing.js';
