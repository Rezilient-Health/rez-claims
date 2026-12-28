import Stripe from 'stripe';
import { randomUUID } from 'node:crypto';

export const stripeVersion = '2026-12-16.endive';
export type ConnectSettings = {
  key: string;
  seller: string;
  email: string;
  country: string;
  website: string;
  origin: string;
  fee: number;
  thin: string;
  snapshot: string;
};
const cards = {
  payment: 'pm_card_visa',
  dispute: 'pm_card_createDispute',
  decline: 'pm_card_chargeDeclined',
};
export type TestOrder = keyof typeof cards;
const snapshotTypes = [
  'payment_intent.succeeded',
  'payment_intent.payment_failed',
  'charge.dispute.created',
  'charge.refunded',
  'payout.failed',
  'payout.paid',
];
export function connectGateway(config: ConnectSettings, transport?: typeof fetch) {
  const { key, email, origin, website, country, fee, thin, snapshot, seller } = config;
  if (
    !/^(sk|rk)_test_[A-Za-z0-9]{12,}$/.test(key) ||
    !/^[a-f0-9-]{36}$/.test(seller) ||
    !/^[\w.+-]+@rezilienthealth\.com$/i.test(email) ||
    !/^[A-Z]{2}$/.test(country) ||
    !Number.isSafeInteger(fee) ||
    fee < 0 ||
    fee >= 100 ||
    ![thin, snapshot].every((s) => /^whsec_[\w]+$/.test(s)) ||
    !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/.test(origin) ||
    origin.endsWith('.localhost') ||
    new URL(website).protocol !== 'https:'
  )
    throw Error('Invalid Connect sandbox settings');
  const sdk = new Stripe(key, {
    apiVersion: stripeVersion,
    ...(transport ? { httpClient: Stripe.createFetchHttpClient(transport) } : {}),
    maxNetworkRetries: 2,
    timeout: 8000,
  });
  async function inspect(account: string) {
    const a = await sdk.v2.core.accounts.retrieve(account, {
      include: ['configuration.merchant', 'defaults'],
    });
    if (
      a.livemode !== false ||
      a.id !== account ||
      a.dashboard !== 'full' ||
      a.defaults?.responsibilities?.fees_collector !== 'stripe' ||
      a.defaults?.responsibilities?.losses_collector !== 'stripe'
    )
      throw Error('Account mismatch');
    const merchant = a.configuration?.merchant?.capabilities;
    return {
      ready: merchant?.card_payments?.status === 'active',
      payouts: merchant?.stripe_balance?.payouts?.status === 'active',
    };
  }
  return {
    inspect,
    async bank(account: string) {
      try {
        const banks = await sdk.accounts.listExternalAccounts(account, {
          object: 'bank_account',
          limit: 100,
        });
        const usd = banks.data.find(
          (b) =>
            b.object === 'bank_account' &&
            b.account === account &&
            b.default_for_currency === true &&
            b.currency === 'usd' &&
            ['new', 'validated', 'verified'].includes(b.status),
        );
        return usd
          ? ('linked' as const)
          : banks.has_more
            ? ('unknown' as const)
            : ('missing' as const);
      } catch {
        return 'unknown' as const;
      }
    },
    async create() {
      const a = await sdk.v2.core.accounts.create(
        {
          dashboard: 'full',
          contact_email: email,
          identity: { country: country.toLowerCase() },
          defaults: {
            profile: { business_url: website },
            responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' },
          },
          configuration: {
            customer: {},
            merchant: { capabilities: { card_payments: { requested: true } } },
          },
        },
        { idempotencyKey: 'merchant-' + seller },
      );
      if (a.livemode !== false || !a.id.startsWith('acct_')) throw Error('Account mismatch');
      return a.id;
    },
    async onboard(account: string) {
      const destination = origin + '/operations?tab=Payments';
      const link = await sdk.v2.core.accountLinks.create(
        {
          account,
          use_case: {
            type: 'account_onboarding',
            account_onboarding: {
              refresh_url: destination + '&connect=refresh',
              return_url: destination + '&connect=return',
            },
          },
        },
        { idempotencyKey: randomUUID() },
      );
      if (!/^https:\/\/connect\.stripe\.com\//.test(link.url)) throw Error('Invalid link');
      return link.url;
    },
    async charge(
      account: string,
      order: { id: string; kind: TestOrder; amount: number; fee: number },
    ) {
      try {
        const p = await sdk.paymentIntents.create(
          {
            amount: order.amount,
            currency: 'usd',
            application_fee_amount: order.fee,
            payment_method: cards[order.kind],
            confirm: true,
            return_url: origin + '/operations?tab=Payments',
            metadata: { exercise: order.id },
          },
          { stripeAccount: account, idempotencyKey: 'charge-' + order.id },
        );
        if (
          p.livemode !== false ||
          p.amount !== order.amount ||
          p.currency !== 'usd' ||
          (p.application_fee_amount ?? 0) !== order.fee
        )
          throw Error('Payment mismatch');
        return { id: p.id, state: p.status === 'succeeded' ? 'paid' : 'pending' };
      } catch (error) {
        if (
          error instanceof Stripe.errors.StripeCardError &&
          error.payment_intent &&
          !error.payment_intent.livemode
        )
          return { id: error.payment_intent.id, state: 'declined' };
        if (error instanceof Stripe.errors.StripeInvalidRequestError)
          console.error('Invalid sandbox PaymentIntent request');
        throw error;
      }
    },
    async refund(account: string, intent: string) {
      const refund = await sdk.refunds.create(
        { payment_intent: intent },
        { stripeAccount: account, idempotencyKey: 'refund-' + intent },
      );
      if (refund.payment_intent !== intent || refund.amount !== 100 || refund.currency !== 'usd')
        throw Error('Refund mismatch');
      return {
        id: refund.id,
        state:
          refund.status === 'succeeded'
            ? 'refunded'
            : refund.status === 'pending'
              ? 'refunding'
              : 'refund review',
      };
    },
    verify(raw: Buffer, signature: string, format: 'thin' | 'snapshot') {
      if (format === 'thin') {
        const e = sdk.parseEventNotification(raw, signature, thin);
        if (e.livemode !== false || !e.id || !e.type.startsWith('v2.')) throw Error();
        if (
          !/^v2\.core\.account(?:\.updated|\[requirements\]\.updated|\[configuration\.[a-z_]+\]\.capability_status_updated)$/.test(
            e.type,
          )
        )
          return null;
        if (
          !('related_object' in e) ||
          !e.related_object ||
          !('id' in e.related_object) ||
          !e.related_object.id
        )
          throw Error();
        return { id: e.id, type: e.type, account: e.related_object.id, intent: null };
      }
      if (format !== 'snapshot') throw Error();
      const e = sdk.webhooks.constructEvent(raw, signature, snapshot);
      if (e.livemode !== false || !e.id || e.object !== 'event' || e.type.startsWith('v2.'))
        throw Error();
      if (!snapshotTypes.includes(e.type)) return null;
      if (!e.account) return null;
      const obj = e.data.object;
      const intent =
        obj.object === 'payment_intent'
          ? obj.id
          : 'payment_intent' in obj && typeof obj.payment_intent === 'string'
            ? obj.payment_intent
            : null;
      return { id: e.id, type: e.type, account: e.account, intent };
    },
  };
}
