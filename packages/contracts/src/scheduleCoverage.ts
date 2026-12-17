import { z } from 'zod';
import { scenarios } from './localRun.js';

export const ScheduleBatch = z.strictObject({ batch: z.uuid() });
const day = z
  .strictObject({
    date: z.iso.date(),
    lines: z.int().positive(),
    signed: z.array(z.uuid()),
    unsigned: z.int().nonnegative(),
    invalid: z.int().nonnegative(),
  })
  .refine((d) => new Set(d.signed).size === d.signed.length);
export const ScheduleCoverage = z
  .strictObject({
    batch: z.uuid(),
    rejected: z.int().nonnegative(),
    claims: z.array(
      z.strictObject({
        id: z.uuid(),
        scenario: z.enum(scenarios),
        days: z
          .array(day)
          .nonempty()
          .refine((rows) => rows.every((r, i) => !i || rows[i - 1]!.date < r.date)),
      }),
    ),
  })
  .refine((r) => new Set(r.claims.map((c) => c.id)).size === r.claims.length);
export type ScheduleCoverage = z.infer<typeof ScheduleCoverage>;
