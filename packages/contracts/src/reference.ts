import { z } from 'zod';
import { scenarios } from './localRun.js';
import { Schedule } from './schedule.js';
import { CsvBundle, parseRoster } from './roster.js';
const period = '2026-01-01,2026-12-31';
const bundle = {
  members:
    'member,employer,engaged,raleigh,start,end\n' +
    scenarios
      .map((s, i) => 'SYN-M' + i + ',SYN-E,' + (s === 'ineligible' ? 'N' : 'Y') + ',Y,' + period)
      .join('\n'),
  employers: 'employer,start,end\nSYN-E,' + period,
  providers: 'provider,npi,start,end\nSYN-P,0000000006,' + period,
};
const entries = [
  ['VISIT', 12500],
  ['LAB', 2500],
  ['SITE', 40000],
  ['ZERO', 0],
  ['VISIT', 15000],
].map(([code, rate], i) => ({
  id: 'SYN-' + i,
  setting: code === 'SITE' ? 'OUTPATIENT' : 'PROFESSIONAL',
  codeSystem: 'SYN',
  codeStart: code,
  codeEnd: code,
  modifiers: i === 4 ? ['SYNM'] : [],
  basis: 'PER_UNIT',
  rateCents: rate,
  percentBps: null,
}));

export const referenceTemplate = {
  version: 'SYN-LAB-1',
  roster: bundle,
  entries,
  effectiveFrom: '2026-01-01',
  effectiveThrough: '2026-12-31',
};
export const Reference = z
  .strictObject({
    version: z.string().regex(/^SYN-LAB-[A-Z0-9_-]{1,30}$/),
    roster: CsvBundle,
    entries: Schedule.shape.entries.max(300),
    effectiveFrom: z.iso.date(),
    effectiveThrough: z.iso.date(),
  })
  .superRefine((v, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (v.effectiveThrough < v.effectiveFrom) fail('Schedule dates are reversed');
    if (new Set(v.entries.map((e) => e.id)).size !== v.entries.length) fail('Repeated rate ID');
    if (
      v.entries.some(
        (e) =>
          !e.id.startsWith('SYN-') ||
          e.codeSystem !== 'SYN' ||
          !['PER_UNIT', 'PERCENT_OF_CHARGES'].includes(e.basis) ||
          (e.percentBps ?? 0) > 10000,
      )
    )
      fail('Use SYN entries and supported rates');
    try {
      const records = parseRoster(v.roster);
      if (records.providers.some((p) => p.npi !== '0000000006'))
        fail('Use the synthetic provider number');
    } catch {
      fail('Check roster headers, synthetic IDs, periods and employer links');
    }
  });
export type Reference = z.infer<typeof Reference>;
// Only equal-width numeric suffixes with a shared prefix have a defined range in the fixture profile.
export function syntheticRangeWidth(code: string, start: string, end: string) {
  if (start === code && end === code) return 0n;
  if (start.length !== code.length || end.length !== code.length || code < start || code > end)
    return null;
  const parts = [start, end, code].map((x) => /^([A-Z]*)([0-9]+)$/.exec(x));
  const [a, b, c] = parts;
  if (!a || !b || !c || a[1] !== b[1] || a[1] !== c[1]) return null;
  return BigInt(b[2]!) - BigInt(a[2]!);
}

// Keep historical snapshots readable. Check current admission rules on both import and new use.
export const ReferenceDraft = Reference.superRefine(({ entries }, ctx) => {
  entries.forEach(({ codeStart, codeEnd }, i) => {
    if (syntheticRangeWidth(codeStart, codeStart, codeEnd) === null)
      ctx.addIssue({
        code: 'custom',
        path: ['entries', i, 'codeEnd'],
        message: 'Use an exact code or an ascending range with the same prefix and digit count.',
      });
  });
});

export function referenceRows(input: Reference) {
  const r = parseRoster(input.roster);
  return Object.fromEntries([
    ...(r.verifiedThrough ? [['Roster verified through', r.verifiedThrough]] : []),
    ['Effective period', input.effectiveFrom + ' – ' + input.effectiveThrough],
    ...input.entries.map((e) => [
      'Rate ' + e.id,
      [
        e.setting,
        e.codeStart,
        e.codeEnd,
        e.modifiers.join('+'),
        e.basis,
        e.rateCents ?? e.percentBps,
      ].join(' · '),
    ]),
    ...r.members.map((m) => [
      'Member ' + m.member + ' ' + m.start,
      [m.employer, m.end, 'Engaged ' + m.engaged, 'Raleigh ' + m.raleigh].join(' · '),
    ]),
    ...r.employers.map((e) => ['Employer ' + e.employer + ' ' + e.start, e.end]),
    ...r.providers.map((p) => ['Provider ' + p.provider + ' ' + p.npi + ' ' + p.start, p.end]),
  ]) as Record<string, string>;
}

// Local schedules share one effective period. The matching set changes only at a
// lower boundary or immediately after an upper boundary, even for very wide ranges.
export function ambiguousRates(entries: Reference['entries']) {
  const groups = new Map<string, typeof entries>();
  for (const entry of entries) {
    const key = JSON.stringify([entry.codeSystem, entry.setting, entry.modifiers]);
    const group = groups.get(key) ?? [];
    group.push(entry);
    groups.set(key, group);
  }
  const examples = new Map<string, { code: string; other: string }>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const boundaries = new Set<string>();
    for (const { codeStart, codeEnd } of group) {
      boundaries.add(codeStart);
      const match = /^([A-Z]*)([0-9]+)$/.exec(codeEnd);
      if (match) {
        const digits = match[2]!;
        const next = String(BigInt(digits) + 1n);
        if (next.length <= digits.length)
          boundaries.add(match[1] + next.padStart(digits.length, '0'));
      }
    }
    for (const code of [...boundaries].sort()) {
      let width: bigint | undefined;
      const winners: string[] = [];
      for (const entry of group) {
        const span = syntheticRangeWidth(code, entry.codeStart, entry.codeEnd);
        if (span === null || (width !== undefined && span > width)) continue;
        if (span !== width) winners.length = 0;
        width = span;
        winners.push(entry.id);
      }
      if (winners.length < 2) continue;
      for (const id of winners) {
        if (!examples.has(id))
          examples.set(id, { code, other: id === winners[0] ? winners[1]! : winners[0]! });
      }
    }
  }
  return examples;
}
