import { z } from 'zod';
export const TestPayment = z.strictObject({
  mode: z.enum(['local', 'stripe']),
  recipient: z.string().max(60),
  amount: z.literal(100),
  state: z.enum(['idle', 'ready', 'shortfall', 'accepted', 'unknown', 'expired', 'unavailable']),
  reference: z.uuid().nullable(),
  confirmation: z.uuid().nullable(),
  receipt: z.string().max(100).nullable(),
});
export type TestPayment = z.infer<typeof TestPayment>;
