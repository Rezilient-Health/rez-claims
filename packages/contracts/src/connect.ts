import { z } from 'zod';
export const MerchantCommand = z.enum([
  'create',
  'onboard',
  'payment',
  'decline',
  'dispute',
  'refund',
]);
export const MerchantView = z.strictObject({
  failedPayout: z.boolean(),
  ready: z.boolean(),
  payouts: z.boolean(),
  bank: z.enum(['linked', 'unknown', 'missing']),
  created: z.boolean(),
  fee: z.number().int(),
  url: z
    .string()
    .regex(/^https:\/\/connect\.stripe\.com\//)
    .optional(),
  orders: z.array(
    z.strictObject({
      kind: z.string(),
      state: z.string(),
      amount: z.number().int(),
      fee: z.number().int(),
    }),
  ),
  history: z.array(z.strictObject({ action: z.string(), created: z.string() })),
});

export function setupAdvice(state: {
  created: boolean;
  ready: boolean;
  payouts: boolean;
  bank: string;
  orders: { state: string }[];
  failedPayout: boolean;
}) {
  if (!state.created)
    return {
      title: '1 · Create the test seller',
      detail: 'Confirm the seller setup. The seller will use their own Stripe Dashboard.',
    };
  if (!state.ready)
    return {
      title: '2 · Complete onboarding',
      detail:
        'Continue with Stripe. Use test identity values and a test bank on Stripe’s hosted page. Return here and refresh status.',
    };
  if (state.failedPayout)
    return {
      title: 'Review the failed payout',
      detail:
        'Open the seller’s Stripe sandbox Dashboard. Check the failed payout and its bank destination before continuing. Do not retry the charge.',
    };
  if (state.bank !== 'linked')
    return {
      title: '3 · Verify the payout bank',
      detail:
        'The seller can add a USD test bank in Stripe payout settings. If Stripe limits bank visibility, confirm the destination in the sandbox Dashboard. Keep banking details out of chat.',
    };
  if (!state.payouts)
    return {
      title: '4 · Check payout requirements',
      detail:
        'Review outstanding requirements in Stripe. Refresh after verification. A successful purchase does not confirm a payout.',
    };
  if (state.orders.some((o) => o.state === 'disputed'))
    return {
      title: 'Review the dispute',
      detail:
        'Open the seller’s sandbox Dashboard and review the disputed payment. Keep it separate from claim reconciliation.',
    };
  if (state.orders.some((o) => o.state === 'pending'))
    return {
      title: 'Await payment evidence',
      detail: 'Refresh status and verify the original payment in Stripe before another attempt.',
    };
  return {
    title: 'Setup complete',
    detail:
      'Select a purchase scenario. Review the order and platform fee, then confirm the test. Check payout activity separately.',
  };
}
