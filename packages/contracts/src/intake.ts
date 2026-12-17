import { z } from 'zod';

import { CanonicalClaim } from './claim.js';
import { scenarios } from './localRun.js';

// List only receipt metadata. Never return source names, archive keys, hashes or claim payloads.
export const IntakeResponse = z.object({
  receipts: z.array(
    z.object({
      id: z.uuid(),
      receivedAt: z.iso.datetime(),
      size: z.int().nonnegative(),
      duplicateOf: z.uuid().nullable(),
    }),
  ),
});
export type IntakeResponse = z.infer<typeof IntakeResponse>;

export const ReceiptId = z.uuid();
export const ReceivedFile = z.object({
  scenario: z.enum(scenarios),
  format: z.enum(['JSON', '837']),
  text: z.string().max(32768),
  state: z.string(),
  reasons: z.array(z.string()),
  claim: z
    .object({
      ...CanonicalClaim.shape,
      source: z.object({ interchange: z.string(), group: z.string(), transaction: z.string() }),
    })
    .nullable(),
});
export type ReceivedFile = z.infer<typeof ReceivedFile>;
