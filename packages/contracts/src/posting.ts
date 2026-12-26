import { z } from 'zod';

// Input has already passed z.iso.datetime() (UTC, seconds required).
// Remove Z and insignificant zeros so string order retains sub-millisecond
// precision. Keep original timestamps untouched in evidence and audit hashes.
export function postingTimeKey(utc: string) {
  const [seconds, fraction = ''] = utc.slice(0, -1).split('.');
  let end = fraction.length;
  while (end && fraction[end - 1] === '0') end--;
  return seconds + '.' + fraction.slice(0, end);
}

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
        // Retain incomplete observations for follow-up without assigning the payment.
        service: z.strictObject({
          procedure: z.string().regex(/^[A-Z0-9]{5}$/),
          modifiers: z.array(z.string().regex(/^[A-Z0-9]{2}$/)).max(4)
            .refine(values => new Set(values).size === values.length),
          revenue: z.string().regex(/^\d{4}$/).optional(),
          date: z.iso.date(),
          units: z.int().positive().max(999999999),
        }).optional(),
        posted: cents,
        co45: cents,
        pr3: cents,
        workqueue: ref.optional(),
        reversedEvent: ref.optional(),
      }),
    )
    .min(1),
});
