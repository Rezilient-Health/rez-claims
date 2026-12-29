import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { connectGateway, type ConnectSettings } from '@rez-claims/integrations';
import { stripeWorkspace } from '@rez-claims/db';
import { MerchantCommand, setupAdvice } from '@rez-claims/contracts';

import type { SellerAdapter } from './sellerAdapter.js';
export function merchantLab(
  url: string,
  config: ConnectSettings,
  gateway: SellerAdapter = connectGateway(config),
) {
  const db = stripeWorkspace(url);
  const { seller, fee } = config;
  const where = { id: seller };
  const audit = (actor: string, action: string, intent: string | null = null) =>
    db.events.create({ data: { id: randomUUID(), seller, actor, action, intent } });
  const expired = (created: Date) => Date.now() - created.valueOf() > 23 * 3600000;
  async function view() {
    const account = (await db.merchants.findUnique({ where }))?.account;
    const [capabilities, bank, orders, events] = await Promise.all([
      account ? gateway.inspect(account) : { ready: false, payouts: false },
      account ? gateway.bank(account) : ('missing' as const),
      db.orders.findMany({ where: { seller }, orderBy: { created: 'asc' } }),
      db.events.findMany({ where: { seller }, orderBy: { created: 'desc' } }),
    ]);
    return {
      failedPayout: events.some((e) => e.action === 'payout.failed'),
      created: !!account,
      ...capabilities,
      bank,
      fee,
      orders: orders.map(({ kind, state, amount, fee, intent }) => {
        const seen = (action: string) =>
          intent && events.some((e) => e.intent === intent && e.action === action);
        if (seen('charge.dispute.created')) state = 'disputed';
        else if (seen('charge.refunded')) state = 'refunded';
        else if (state === 'pending' && seen('payment_intent.succeeded')) state = 'paid';
        else if (state === 'pending' && seen('payment_intent.payment_failed')) state = 'declined';
        return { kind, state, amount, fee };
      }),
      history: events
        .slice(0, 12)
        .map(({ action, created }) => ({ action, created: created.toISOString() })),
    };
  }
  async function action(input: unknown, actor: string) {
    const cmd = MerchantCommand.parse(input);
    await audit(actor, 'requested ' + cmd);
    try {
      if (cmd === 'create') {
        const user = await db.merchants.upsert({ where, create: where, update: {} });
        if (!user.account) {
          if (expired(user.created)) throw Error();
          const account = await gateway.create();
          await db.merchants.updateMany({
            where: { id: seller, account: null },
            data: { account },
          });
        }
      } else {
        const account = (await db.merchants.findUniqueOrThrow({ where })).account;
        if (!account) throw Error();
        if (cmd === 'onboard') {
          const url = await gateway.onboard(account);
          await audit(actor, 'onboarding link issued');
          return { ...(await view()), url };
        }
        if (cmd === 'refund') {
          const order = await db.orders.findUniqueOrThrow({
            where: { seller_kind: { seller, kind: 'payment' } },
          });
          if (
            !order.intent ||
            order.refund ||
            expired(order.created) ||
            (await view()).orders.find((o) => o.kind === 'payment')?.state !== 'paid'
          )
            throw Error();
          const result = await gateway.refund(account, order.intent);
          await db.orders.update({
            where: { id: order.id },
            data: { refund: result.id, state: result.state },
          });
          await audit(actor, result.state, order.intent);
        } else {
          if (!(await gateway.inspect(account)).ready) throw Error();
          const order = await db.orders.upsert({
            where: { seller_kind: { seller, kind: cmd } },
            create: { id: randomUUID(), seller, kind: cmd, amount: 100, fee },
            update: {},
          });
          if (order.fee !== fee || expired(order.created) || order.intent) throw Error();
          const result = await gateway.charge(account, { ...order, kind: cmd });
          await db.orders.updateMany({
            where: { id: order.id, intent: null },
            data: { intent: result.id, state: result.state },
          });
          await audit(actor, result.state, result.id);
        }
      }
      return await view();
    } catch {
      await audit(actor, 'check ' + cmd + ' status');
      throw Error('Check sandbox configuration and refresh status.');
    }
  }
  async function webhook(req: IncomingMessage) {
    if (req.url !== '/webhook' && req.url !== '/webhook/thin') return 404;
    const signature = req.headers['stripe-signature'];
    if (req.method !== 'POST' || typeof signature !== 'string') return 400;
    let event;
    try {
      const chunks: Buffer[] = [];
      let n = 0;
      for await (const chunk of req) {
        n += chunk.length;
        if (n > 512000) return 413;
        chunks.push(chunk);
      }
      event = gateway.verify(
        Buffer.concat(chunks),
        signature,
        req.url === '/webhook/thin' ? 'thin' : 'snapshot',
      );
    } catch {
      return 400;
    }
    if (event) {
      const merchant = await db.merchants.findUnique({ where });
      if (merchant?.account === event.account)
        await db.events.createMany({
          data: [
            { id: event.id, action: event.type, actor: 'stripe', seller, intent: event.intent },
          ],
          skipDuplicates: true,
        });
    }
    return 200;
  }
  return { close: db.close, webhook, view, action, guide: async () => setupAdvice(await view()) };
}

export function configuredLab(env: NodeJS.ProcessEnv, url: string | undefined) {
  if (!env.CLAIMS_DIRECT_TEST) return;
  if (
    env.CLAIMS_DIRECT_TEST !== 'on' ||
    !url ||
    env.CLAIMS_ENV !== 'local' ||
    env.CLAIMS_DATA_MODE !== 'synthetic' ||
    env.CLAIMS_MANAGED_TEST ||
    env.CLAIMS_STRIPE_REHEARSAL ||
    (env.CLAIMS_LOCAL_ROLE ?? 'sandbox') !== 'sandbox' ||
    !/^\d{1,2}$/.test(env.STRIPE_TEST_FEE_CENTS ?? '')
  )
    throw Error('Invalid direct test mode');
  return merchantLab(url, {
    key: env.STRIPE_TEST_SECRET ?? '',
    seller: env.STRIPE_TEST_SELLER ?? '',
    email: env.STRIPE_TEST_EMAIL ?? '',
    origin: env.STRIPE_TEST_ORIGIN ?? '',
    website: env.STRIPE_TEST_WEBSITE ?? '',
    country: env.STRIPE_TEST_COUNTRY ?? '',
    fee: Number(env.STRIPE_TEST_FEE_CENTS),
    thin: env.STRIPE_TEST_THIN_SECRET ?? '',
    snapshot: env.STRIPE_TEST_SNAPSHOT_SECRET ?? '',
  });
}
