import { z } from 'zod';

// Loaded by a trusted test worker. A client, a claim or a model cannot set flags.
const key = z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/);
export const ProcessingPolicy = z.strictObject({
  organization: key,
  group: key,
  revision: z.int().positive(),
  professional: z.boolean().default(false),
  outpatient: z.boolean().default(false),
  assistance: z.boolean().default(false),
  scheduleVersion: key,
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  // Explicit mappings from approved contract context. No implied fallback between sites.
  mappings: z
    .array(
      z.strictObject({
        setting: z.enum(['PROFESSIONAL', 'OUTPATIENT']),
        location: z.string().regex(/^\d{2}$/),
        revenue: z
          .string()
          .regex(/^\d{4}$/)
          .nullable(),
        entry: key,
      }),
    )
    .default([]),
});
export type ProcessingPolicy = z.infer<typeof ProcessingPolicy>;

export const scheduleOutcomes = ['CONFIRM_COMPARISON', 'REQUEST_EVIDENCE', 'DISPUTE'] as const;
