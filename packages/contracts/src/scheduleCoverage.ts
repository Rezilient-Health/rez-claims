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

// Only synthetic service fields needed by the local line calculator.
const token = z.string().regex(/^[A-Z0-9]{1,32}$/);
const service = z.strictObject({
  lineNo: z.int().positive(),
  codeSystem: z.literal('SYN'),
  code: token,
  modifiers: z.array(token),
  units: z.string().regex(/^\d+(?:\.\d+)?$/),
  serviceDate: z.iso.date(),
  billedCents: z.int().nonnegative(),
});
export const ScheduleLines = ScheduleBatch.extend({
  version: z.string().regex(/^SYN-(LOCAL-V1|LAB-[A-Z0-9_-]{1,30})$/),
  claims: z.array(
    z
      .strictObject({
        id: z.uuid(),
        scenario: z.enum(scenarios),
        evidence: z.enum([
          'Matched',
          'Review missing',
          'Schedule mismatch',
          'Line mismatch',
          'Total mismatch',
        ]),
        type: z.enum(['837P', '837I']),
        billType: z
          .string()
          .regex(/^[0-9]{2}[0-9X]$/)
          .nullable(),
        lines: z
          .array(service)
          .nonempty()
          .refine((lines) => new Set(lines.map((l) => l.lineNo)).size === lines.length),
      })
      .refine((c) => (c.type === '837P') === (c.billType === null)),
  ),
}).refine((r) => new Set(r.claims.map((c) => c.id)).size === r.claims.length);
export type ScheduleLines = z.infer<typeof ScheduleLines>;
