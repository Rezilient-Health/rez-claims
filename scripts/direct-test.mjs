import { preview } from 'vite';
import assert from 'node:assert/strict';
import { randomUUID, createHmac } from 'node:crypto';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { browserSandbox } from './lab-db.mjs';
import { createLocalClaims } from '@rez-claims/db';
import { createApiServer } from '@rez-claims/api';
import { merchantLab, configuredLab } from '../apps/api/dist/connect.js';
import { connectGateway, stripeVersion } from '@rez-claims/integrations';
import { checkPhonePanel } from './phone-layout.mjs';

const config = {
  key: 'sk_test_' + 'x'.repeat(25),
  seller: randomUUID(),
  email: 'fixture@rezilienthealth.com',
  website: 'https://example.org',
  origin: 'https://test.example.org',
  country: 'US',
  fee: 5,
  thin: 'whsec_thin',
  snapshot: 'whsec_snapshot',
};
assert.equal(configuredLab({}, undefined), undefined);
for (const bad of [
  { key: 'sk_live_' + 'x'.repeat(24) },
  { origin: 'http://localhost:4311' },
  { thin: '' },
  { fee: 100 },
])
  assert.throws(() => connectGateway({ ...config, ...bad }));
const account = 'acct_fixture';
let active = false;
const charged = [];
const adapter = connectGateway(config, async (input, options) => {
  const url = new URL(input);
  const headers = new Headers(options.headers);
  assert.equal(headers.get('stripe-version'), stripeVersion);
  assert.equal(url.host, 'api.stripe.com');
  if (options.method === 'POST') assert.ok(headers.get('idempotency-key'));
  const reply = (data, status = 200) =>
    Response.json(data, { status, headers: { 'request-id': 'req_test' } });
  const form = new URLSearchParams(options.body);
  if (url.pathname === '/v2/core/accounts') {
    const body = JSON.parse(options.body);
    assert.equal(body.dashboard, 'full');
    assert.deepEqual(body.defaults.responsibilities, {
      fees_collector: 'stripe',
      losses_collector: 'stripe',
    });
    assert.deepEqual(Object.keys(body.configuration).sort(), ['customer', 'merchant']);
    assert.equal(body.type, undefined);
    return reply({ id: account, livemode: false });
  }
  if (url.pathname === '/v2/core/accounts/' + account)
    return reply({
      id: account,
      livemode: false,
      dashboard: 'full',
      defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
      configuration: {
        merchant: {
          capabilities: {
            card_payments: { status: active ? 'active' : 'pending' },
            stripe_balance: { payouts: { status: 'active' } },
          },
        },
      },
    });
  if (url.pathname.endsWith('/external_accounts'))
    return reply({
      object: 'list',
      has_more: false,
      data: [
        {
          account,
          object: 'bank_account',
          status: 'verified',
          currency: 'usd',
          default_for_currency: true,
        },
      ],
    });
  if (url.pathname === '/v2/core/account_links') {
    assert.deepEqual(JSON.parse(options.body).use_case, {
      type: 'account_onboarding',
      account_onboarding: {
        refresh_url: config.origin + '/sandbox/refresh',
        return_url: config.origin + '/sandbox/return',
      },
    });
    return reply({ url: 'https://connect.stripe.com/fixture' });
  }
  assert.equal(headers.get('stripe-account'), account);
  if (url.pathname === '/v1/refunds') {
    assert.equal(form.get('payment_intent'), 'pi_payment');
    return reply({
      id: 're_test',
      payment_intent: 'pi_payment',
      amount: 100,
      currency: 'usd',
      status: 'succeeded',
    });
  }
  assert.equal(url.pathname, '/v1/payment_intents');
  assert.equal(form.get('return_url'), config.origin + '/sandbox/payment');
  assert.equal(form.get('amount'), '100');
  assert.equal(form.get('application_fee_amount'), '5');
  assert.equal(form.has('transfer_data[destination]'), false);
  const kind = {
    pm_card_createDispute: 'dispute',
    pm_card_visa: 'payment',
    pm_card_chargeDeclined: 'decline',
  }[form.get('payment_method')];
  assert.ok(kind);
  charged.push(kind);
  const intent = {
    id: 'pi_' + kind,
    livemode: false,
    status: 'succeeded',
    amount: 100,
    currency: 'usd',
    application_fee_amount: 5,
  };
  if (kind === 'decline')
    return reply(
      {
        error: {
          type: 'card_error',
          code: 'card_declined',
          message: 'Declined',
          payment_intent: intent,
        },
      },
      402,
    );
  return reply(intent);
});
await browserSandbox(async ({ url }) => {
  const lab = merchantLab(url, config, adapter);
  const local = createLocalClaims(url);
  const api = createApiServer(
    undefined,
    undefined,
    local,
    'sandbox',
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    lab,
  );
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  const host = 'http://127.0.0.1:' + api.address().port;
  const browser = await chromium.launch();
  let web;
  try {
    web = await preview({
      configFile: false,
      root: 'apps/web',
      preview: { host: '127.0.0.1', port: 0, strictPort: true },
    });
    const page = await browser.newPage();
    page.setDefaultTimeout(9000);
    await page.route('**/api/**', async (route) => {
      const target = new URL(route.request().url());
      const response = await route.fetch({ url: host + target.pathname + target.search });
      await route.fulfill({ response });
    });
    assert.equal((await fetch(host + '/api/direct-test')).status, 403);
    const signin = await page.request.post(host + '/api/session', {
      headers: { 'x-synthetic-run': '1', 'x-synthetic-operator': 'finance' },
    });
    assert.equal(signin.status(), 200);
    await page.goto(
      'http://127.0.0.1:' +
        web.httpServer.address().port +
        '/operations?tab=Payments',
    );
    await page.getByRole('link', { name: 'Payment integrations' }).click();
    const setup = page.getByRole('region', { name: 'Payment integrations' });
    const selector = setup.getByRole('combobox', { name: 'Test workflow' });
    await page.getByRole('region', { name: 'Payment authorization test' }).waitFor();
    await selector.selectOption('seller');
    await page.reload();
    await selector.waitFor();
    assert.equal(await selector.inputValue(), 'seller');
    assert.equal(await page.getByRole('region', { name: 'Payment authorization test' }).count(), 0);
    await checkPhonePanel(page, setup);
    if (process.env.SCOPE_SHOTS) {
      for (const width of [320, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        await setup.screenshot({ path: process.env.SCOPE_SHOTS + '/financeSetup' + width + '.png' });
      }
    }
    const panel = page.getByRole('region', { name: 'Direct charge sandbox' });
    const click = (name) => panel.getByRole('button', { name, exact: true }).click();
    const confirm = async (name) => {
      await click(name);
      await click('Confirm');
    };
    await click('Create test seller');
    await click('Cancel');
    assert.equal((await lab.view()).created, false);
    await confirm('Create test seller');
    await panel.getByText('Onboarding required').waitFor();
    await assert.rejects(lab.action('payment', 'finance'));
    assert.equal(charged.length, 0);
    assert.equal(
      (await lab.action('onboard', 'finance')).url,
      'https://connect.stripe.com/fixture',
    );
    await click('Guide me through setup');
    const capture = async (stage) => {
      await checkPhonePanel(page, panel);
      if (process.env.SCOPE_SHOTS)
        for (const width of [320, 1440]) {
          await page.setViewportSize({ width, height: 1000 });
          await panel.screenshot({ path: process.env.SCOPE_SHOTS + '/' + stage + width + '.png' });
        }
    };
    await capture('onboard');
    active = true;
    await click('Refresh status');
    await confirm('Test purchase');
    await panel.getByText('Payment succeeded').waitFor();
    await confirm('Refund purchase');
    await panel.getByText('Purchase refunded').waitFor();
    await confirm('Test declined card');
    await panel.getByText(/Card declined/).waitFor();
    await confirm('Test disputed purchase');
    await panel.getByText('Payment succeeded').waitFor();
    assert.deepEqual(charged, ['payment', 'decline', 'dispute']);
    await assert.rejects(lab.action('payment', 'finance'));
    const webhook = async (
      type,
      id,
      secret = config.snapshot,
      acct = account,
      route,
      live = false,
    ) => {
      const thin = type.startsWith('v2.');
      const payload = JSON.stringify({
        type,
        id,
        object: thin ? 'v2.core.event' : 'event',
        livemode: live,
        account: acct,
        related_object: { id: acct, type: 'v2.core.account' },
        data: { object: { object: 'dispute', payment_intent: 'pi_dispute' } },
      });
      const t = Math.floor(Date.now() / 1000);
      const sig = createHmac('sha256', secret)
        .update(t + '.' + payload)
        .digest('hex');
      const result = await fetch(host + (route ?? (thin ? '/webhook/thin' : '/webhook')), {
        method: 'POST',
        headers: { 'stripe-signature': 't=' + t + ',v1=' + sig },
        body: payload,
      });
      return result.status;
    };
    const thinType = 'v2.core.account[requirements].updated';
    const snapshotType = 'charge.dispute.created';
    for (const [type, secret, route] of [
      [thinType, config.snapshot, '/webhook/thin'],
      [snapshotType, config.thin, '/webhook'],
      [thinType, config.thin, '/webhook'],
      [snapshotType, config.snapshot, '/webhook/thin'],
      [thinType, config.snapshot, '/webhook'],
      [snapshotType, config.thin, '/webhook/thin'],
    ])
      assert.equal(await webhook(type, 'evt_mixed', secret, account, route), 400);
    assert.equal(
      await webhook(thinType, 'evt_live', config.thin, account, '/webhook/thin', true),
      400,
    );
    assert.equal(
      await webhook(snapshotType, 'evt_live', config.snapshot, account, '/webhook', true),
      400,
    );
    assert.equal(await webhook('charge.dispute.created', 'evt_bad', 'wrong'), 400);
    assert.equal(
      await webhook('charge.dispute.created', 'evt_other', config.snapshot, 'acct_other'),
      200,
    );
    assert.equal((await lab.view()).orders.find((o) => o.kind === 'dispute').state, 'paid');
    for (let i = 0; i < 2; i++)
      assert.equal(await webhook('charge.dispute.created', 'evt_dispute'), 200);
    assert.equal(
      await webhook('v2.core.account[requirements].updated', 'evt_thin', config.thin),
      200,
    );
    assert.equal(await webhook('payout.failed', 'evt_payout'), 200);
    const view = await lab.view();
    assert.equal(view.history.filter((h) => h.action === 'charge.dispute.created').length, 1);
    assert.ok(view.history.some((h) => h.action.includes('requirements')));
    assert.ok(view.history.some((h) => h.action === 'payout.failed'));
    const guide = await lab.guide();
    assert.deepEqual(Object.keys(guide), ['title', 'detail']);
    assert.match(guide.title, /failed payout/);
    assert.ok(!JSON.stringify(view).includes(account));
    await click('Refresh status');
    await panel.getByText(/Dispute opened/).waitFor();
    await capture('results');
    await page.goto('about:blank');
    await page.unrouteAll({ behavior: 'wait' });
    console.log(
      'Synthetic seller, capability gate, checkout, decline, refund, dispute, signed events, replay and mobile layout passed.',
    );
  } finally {
    await browser.close();
    await web?.close();
    api.close();
    api.closeAllConnections();
    await lab.close();
    await local.close();
  }
});
