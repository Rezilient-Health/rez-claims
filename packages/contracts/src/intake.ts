import { z } from 'zod';

// Whitelist receipt metadata. Never return source names, archive keys, hashes or claim payloads.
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
