import { z } from 'zod';

export const recoveryActions = ['prepare', 'verify'] as const;

// Only completed synthetic checks. No storage locations, claim data or receipt identifiers.
export const RecoveryStatus = z.union([
  z.strictObject({ state: z.literal('empty') }),
  z.strictObject({ state: z.literal('failed'), checkedAt: z.iso.datetime() }),
  z.strictObject({
    state: z.literal('verified'),
    checkedAt: z.iso.datetime(),
    version: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6), z.literal(7), z.literal(8), z.literal(9), z.literal(10), z.literal(11), z.literal(12), z.literal(13), z.literal(14), z.literal(15)]),
  }),
]);
export type RecoveryStatus = z.infer<typeof RecoveryStatus>;
