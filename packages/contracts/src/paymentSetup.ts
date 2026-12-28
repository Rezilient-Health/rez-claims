import { z } from 'zod';

const base = z.strictObject({
  account: z.uuidv4(),
  connection: z.uuidv4(),
  revision: z.int().nonnegative(),
  profileRevision: z.string().regex(/^[a-f0-9]{64}$/),
  confirmed: z.literal(true),
});
export const PaymentSetupCommand = z.discriminatedUnion('action', [
  base.extend({ action: z.enum(['connect', 'test', 'disable', 'reconnect', 'select']) }),
  base.extend({
    action: z.literal('verify'),
    fundingVerified: z.literal(true),
    payeeVerified: z.literal(true),
    payoutVerified: z.literal(true),
  }),
]);
export type PaymentSetupCommand = z.infer<typeof PaymentSetupCommand>;
export const PaymentSetupProfile = z.strictObject({
  id: z.uuidv4(),
  account: z.uuidv4(),
  organization: z.string().regex(/^SYN-[A-Z0-9-]{1,28}$/),
  provider: z.enum(['sandbox-bank', 'sandbox-alternate']),
  environment: z.literal('sandbox'),
  destination: z.string().regex(/^•••• [0-9]{4}$/),
  endpointRef: z.uuidv4(),
  credentialRef: z.uuidv4(),
});
export type PaymentSetupProfile = z.infer<typeof PaymentSetupProfile>;
