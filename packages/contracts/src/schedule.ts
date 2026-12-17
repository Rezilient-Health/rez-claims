import { z } from 'zod';

const token = z.string().regex(/^[a-zA-Z0-9_.:-]{1,80}$/);
const code = z.string().regex(/^[A-Z0-9]{1,32}$/);
const amount = z.int().nonnegative().max(2147483647);
const entry = z
  .strictObject({
    id: token,
    setting: z.enum(['PROFESSIONAL', 'OUTPATIENT', 'INPATIENT']),
    codeSystem: token,
    codeStart: code,
    codeEnd: code,
    modifiers: z.array(code).refine((v) => new Set(v).size === v.length),
    basis: z.enum(['PER_UNIT', 'FLAT', 'PER_DIEM', 'PERCENT_OF_CHARGES', 'DRG']),
    rateCents: amount.nullable(),
    percentBps: amount.nullable(),
  })
  .refine((e) => e.codeStart.length === e.codeEnd.length && e.codeStart <= e.codeEnd)
  .refine((e) =>
    e.basis === 'PERCENT_OF_CHARGES'
      ? e.rateCents === null && e.percentBps !== null
      : e.rateCents !== null && e.percentBps === null,
  );

export const Schedule = z
  .strictObject({
    version: token,
    status: z.enum(['PROPOSED', 'SIGNED', 'SUPERSEDED']),
    signedBy: token.nullable(),
    sourceDocRef: token,
    sourceSha256: z.string().regex(/^[0-9a-f]{64}$/),
    effectiveFrom: z.iso.date(),
    effectiveThrough: z.iso.date(),
    entries: z.array(entry).min(1),
  })
  .refine((s) => s.effectiveFrom <= s.effectiveThrough)
  .refine((s) => (s.status === 'PROPOSED' ? s.signedBy === null : s.signedBy !== null))
  .refine((s) => new Set(s.entries.map((e) => e.id)).size === s.entries.length);
export type Schedule = z.infer<typeof Schedule>;
