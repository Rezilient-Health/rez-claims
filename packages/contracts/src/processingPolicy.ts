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

const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
const profile = ProcessingPolicy.omit({ mappings: true, sourceSha256: true }).extend({
  fingerprint,
});
export const ScheduleCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('ACTIVATE'),
    previous: z.int().nonnegative(),
    fingerprint,
    confirmed: z.literal(true),
  }),
  z.strictObject({
    action: z.literal('RECORD'),
    taskId: z.uuid(),
    fingerprint,
    confirmed: z.literal(true),
    outcome: z.enum(scheduleOutcomes),
  }),
]);
export type ScheduleCommand = z.infer<typeof ScheduleCommand>;
export const ScheduleInbox = z.strictObject({
  outstanding: z.int().nonnegative(),
  active: profile.nullable(),
  choices: z.array(profile),
  rows: z.array(
    z.strictObject({
      taskId: z.uuid(),
      fingerprint,
      ordinal: z.int().positive(),
      revision: z.int().positive(),
      form: key,
      reason: key,
      line: z.string().nullable(),
      comparable: z.boolean(),
      lines: z.array(
        z.strictObject({
          line: z.string(),
          billedCents: z.int(),
          units: z.string(),
          dates: z.array(z.string()),
        }),
      ),
      matches: z.array(
        z.strictObject({ line: z.string(), entry: key, allowedCents: z.int().positive() }),
      ),
      outcome: z.enum(scheduleOutcomes).nullable(),
    }),
  ),
});
export type ScheduleInbox = z.infer<typeof ScheduleInbox>;
