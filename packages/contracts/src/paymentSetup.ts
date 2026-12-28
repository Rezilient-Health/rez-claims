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

export const PaymentSetupBoard = z.array(PaymentSetupProfile.omit({
  credentialRef: true, endpointRef: true,
}).extend({
  profileRevision: z.string().regex(/^[a-f0-9]{64}$/),
  capabilities: z.array(z.enum(['merchantCharges', 'claimPayouts', 'funding', 'lookup',
    'settlement', 'returns', 'events', 'accounting', 'reporting'])),
  revision: z.int().nonnegative(),
  available: z.boolean(),
  current: z.boolean(),
  status: z.enum(['new','connected','failed','tested','verified','selected','disabled']),
  history: z.array(z.strictObject({
    revision: z.int().positive(),
    role: z.enum(['admin','finance']),
    command: z.enum(['connect','test','verify','select','disable','reconnect']),
    result: z.enum(['connected','tested','failed','verified','selected','disabled']),
    at: z.iso.datetime(),
  })),
}));
export type PaymentSetupBoard = z.infer<typeof PaymentSetupBoard>;

// Provisioned by the managed sandbox host only. No bank addresses or keys.
export const SandboxRegistry = z.strictObject({
  organization: PaymentSetupProfile.shape.organization,
  group: z.string().regex(/^SYN-[A-Z0-9-]{1,28}$/),
  accounts: z.array(z.uuidv4().regex(/^[a-f0-9-]+$/)).min(1).max(20),
}).refine(input => new Set(input.accounts).size === input.accounts.length);
