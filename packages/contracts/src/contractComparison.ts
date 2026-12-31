import { z } from 'zod';
import { LabOpening, LabPlan } from './benefitLab.js';

const key = z.string().regex(/^SYN-[A-Z0-9-]{1,48}$/);
const count = z.int().min(1).max(100000);
const cents = z.int().min(0).max(100000000);
const row = z.int().positive();
const date = z.iso.date();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const period = { start: date, end: date };
const ordered = (r: { start: string; end: string }) => r.start <= r.end;
const method = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('exclude') }),
  z.strictObject({ kind: z.literal('professional'), row, column: z.enum(['facility', 'office']) }),
  z.strictObject({
    kind: z.literal('anesthesia'),
    row,
    baseUnits: count,
    minutesPerUnit: count,
    conversionCents: cents.positive(),
    source: key,
  }),
  z.strictObject({ kind: z.literal('line-percent'), row }),
  z.strictObject({ kind: z.literal('encounter-percent'), row }),
  z.strictObject({ kind: z.literal('case'), row }),
  z.strictObject({ kind: z.literal('visit'), row }),
  z
    .strictObject({
      kind: z.literal('medicare'),
      row,
      benchmarkCents: cents.positive(),
      source: key,
      ...period,
    })
    .refine(ordered),
  z.strictObject({ kind: z.literal('asp'), row, unitsPerDose: count, ...period }).refine(ordered),
  z.strictObject({ kind: z.literal('per-diem'), row }),
  z.strictObject({
    kind: z.literal('drg'),
    row,
    weightMillionths: z.int().min(1).max(100000000),
    source: key,
  }),
  z.strictObject({ kind: z.literal('stay'), row, includedDays: count, extraDayRow: row }),
]);
const modifier = z.string().regex(/^[A-Z0-9]{2}$/);
const match = {
  code: z.string().regex(/^(?:[A-Z0-9]{5})?$/),
  modifiers: z
    .array(modifier)
    .max(4)
    .refine((m) => new Set(m).size === m.length),
  revenue: z.string().regex(/^(?:\d{4})?$/),
  site: z.string().regex(/^\d{2}$/),
  drg: z.string().regex(/^(?:\d{3})?$/),
};
const scope = {
  organization: key,
  group: key,
  plan: key,
  schedule: key,
  setting: z.enum(['PB', 'OP', 'IP']),
};
export const ComparisonTerms = z
  .strictObject({
    ...scope,
    ...period,
    revision: key,
    sourceHashes: z.tuple([digest, digest]),
    planRevision: key,
    rounding: z.enum(['unit-half-up', 'extended-half-up']),
    aboveBilled: z.enum(['hold', 'lesser']),
    rules: z
      .array(
        z
          .strictObject({ ...match, ...period, id: key, rank: count, fallback: z.boolean(), method })
          .refine(ordered),
      )
      .nonempty(),
    stopLoss: z.union([z.literal('disabled'), z.strictObject({ thresholdRow: row, percentRow: row })]),
    benefits: LabPlan,
  })
  .refine(ordered)
  .refine((t) => t.sourceHashes[0] !== t.sourceHashes[1])
  .refine((t) => new Set(t.rules.map((r) => r.id)).size === t.rules.length);
export type ComparisonTerms = z.infer<typeof ComparisonTerms>;

export const ContractEncounter = z
  .strictObject({
    ...scope,
    claim: key,
    revision: key,
    planRevision: key,
    member: z.enum(['Subscriber', 'Dependent']),
    opening: z.array(LabOpening),
    days: count.optional(),
    lines: z
      .array(
        z.strictObject({
          ...match,
          line: count,
          date,
          billed: cents,
          units: count,
          basis: z.enum(['units', 'minutes', 'days']),
          carveOut: z.boolean(),
        }),
      )
      .min(1)
      .max(500),
  })
  .refine((c) => c.lines.every((l, i) => l.line === i + 1));
export type ContractEncounter = z.infer<typeof ContractEncounter>;

const actor = z.string().regex(/^SYN-[A-Z0-9-]{1,48}$/);
export const ComparisonReview = z.strictObject({
  source: digest,
  terms: digest,
  encounter: digest,
  components: digest,
  author: actor,
  reviewer: actor,
  decision: z.literal('approved-for-comparison'),
  state: z.enum(['held', 'unpaid', 'reserved', 'paid']),
});
