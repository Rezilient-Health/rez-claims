import { z } from 'zod';
export const TestPayment = z.strictObject({
  mode: z.enum(['local', 'stripe']),
  recipient: z.string().max(60),
  amount: z.literal(100),
  state: z.enum(['idle', 'ready', 'shortfall', 'accepted', 'unknown', 'expired', 'unavailable']),
  reference: z.uuid().nullable(),
  confirmation: z.uuid().nullable(),
  payout: z
    .strictObject({
      destination: z.string().max(60),
      status: z.enum([
        'idle',
        'ready',
        'shortfall',
        'expired',
        'unknown',
        'pending',
        'in_transit',
        'paid',
        'failed',
        'canceled',
        'unavailable',
      ]),
      id: z
        .string()
        .regex(/^po_[a-zA-Z0-9]+$/)
        .nullable(),
    })
    .optional(),
  receipt: z.string().max(100).nullable(),
});
export type TestPayment = z.infer<typeof TestPayment>;
