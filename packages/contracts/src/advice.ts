import { z } from 'zod';
const confidence = z.enum(['high', 'medium', 'low']);
const text = z.string().trim().min(1).max(500);
const token = z.string().regex(/^SYN-[A-Z0-9_-]{1,40}$/);
const setting = z.enum(['PROFESSIONAL', 'OUTPATIENT', 'INPATIENT']);
const code = z.string().regex(/^[A-Z0-9]{1,20}$/);
const modifiers = z.array(code).max(8).refine(values => new Set(values).size === values.length);
const entry = z.strictObject({ entryId: token, codeStart: code, codeEnd: code, setting, modifiers });
const line = z.strictObject({ code, setting, modifiers });
export const AdviceInput = z.discriminatedUnion('purpose', [
  z.strictObject({ purpose: z.literal('map'), line, candidates: z.array(entry).min(1).max(50) }),
  z.strictObject({
    purpose: z.literal('check'),
    line,
    entry,
    billed: z.int().nonnegative(),
    paid: z.int().nonnegative(),
  }),
  z.strictObject({
    purpose: z.literal('notes'),
    holds: z
      .array(z.string().regex(/^[A-Z_]{1,64}$/))
      .min(1)
      .max(30),
    steps: z.array(token).max(30),
  }),
]);
export type AdviceInput = z.infer<typeof AdviceInput>;
export const AdviceOutput = z.discriminatedUnion('purpose', [
  z.strictObject({
    purpose: z.literal('map'),
    entryId: token.nullable(),
    confidence,
    reasoning: text,
  }),
  z.strictObject({
    purpose: z.literal('check'),
    agree: z.boolean(),
    discrepancies: z.array(text).max(20),
    confidence,
  }),
  z.strictObject({ purpose: z.literal('notes'), summary: text }),
]);
