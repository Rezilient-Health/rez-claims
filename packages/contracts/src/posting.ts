import { z } from 'zod';

const ref = z.string().regex(/^SYN-[A-Z0-9-]{1,32}$/);
const cents = z.int().min(0).max(99999999999);
export const postingOutcomes = [
  'FULL',
  'PARTIAL',
  'ZERO',
  'UNMATCHED',
  'REVERSED',
  'VARIANCE',
  'MISSING',
] as const;
export const TestPostingScope = z.strictObject({
  enabled: z.literal(true),
  originalReport: z
    .strictObject({ source: ref, sha256: z.string().regex(/^[a-f0-9]{64}$/) })
    .optional(),
  role: z.literal('finance'),
  employee: ref,
  employer: ref,
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  revision: ref,
});
export const TestPostingReport = z.strictObject({
  employer: ref,
  revision: ref,
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  source: ref,
  observedAt: z.iso.datetime(),
  confirmed: z.literal(true),
  billing: z.enum(['PB', 'HB']),
  trace: ref,
  payee: ref,
  interchange: z.string().regex(/^\d{9}$/),
  rows: z
    .array(
      z.strictObject({
        event: ref,
        claim: ref,
        control: ref,
        line: ref,
        posted: cents,
        co45: cents,
        pr3: cents,
        workqueue: ref.optional(),
        reversedEvent: ref.optional(),
      }),
    )
    .min(1),
});
