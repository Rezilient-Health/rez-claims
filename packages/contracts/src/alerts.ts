import { z } from 'zod';
const minutes = z.string().regex(/^[1-9]\d{0,5}$/);
export const AlertSettings = z.strictObject({
  batch: z.uuid().optional(),
  review: minutes.default('1440'),
  response: minutes.default('60'),
  worker: minutes.default('5'),
  page: z
    .string()
    .regex(/^(0|[1-9]\d{0,5})$/)
    .default('0'),
});
export type AlertSettings = z.infer<typeof AlertSettings>;
export const Alerts = z.object({
  total: z.int().nonnegative(),
  rows: z
    .array(
      z.object({
        kind: z.enum([
          'Review overdue',
          'Response overdue',
          'Delivery overdue',
          'Exchange offline',
          'Run stopped',
          'Job stalled',
          'Dead letter',
          'Pickup failed',
          'Response failed',
          'Remittance mismatch',
          'Acknowledgment mismatch',
          'Reference mismatch',
          'Schedule mismatch',
          'Roster mismatch',
          'Reservation mismatch',
          'Funding wait',
          'Bank history conflict',
          'Bank mismatch',
          'Bank return',
          'Response rejected',
          'Reconciliation overdue',
        ]),
        batch: z.uuid(),
        claim: z.uuid().nullable(),
        since: z.iso.datetime(),
      }),
    )
    .max(10),
});
export type Alerts = z.infer<typeof Alerts>;
