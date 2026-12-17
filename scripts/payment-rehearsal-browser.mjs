import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { stripeSandbox } from '@rez-claims/integrations';
import { createApiServer, paymentRehearsal } from '@rez-claims/api';
import { checkPhonePanel } from './phone-layout.mjs';

const browser = await chromium.launch();
const api = createApiServer();
api.listen(0, '127.0.0.1');
await once(api, 'listening');
const root = 'http://127.0.0.1:4311';
try {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 320, height: 740 },
  });
  const path = '/api/payment-rehearsal';
  const local = 'http://127.0.0.1:' + api.address().port + path;
  let confirms = 0;
  await page.route('**' + path, async (route) => {
    if (route.request().headers()['x-rehearsal-action'] === 'confirm') confirms++;
    const response = await route.fetch({ url: local });
    await route.fulfill({ response });
  });
  await page.goto(root + '/operations?tab=Payments');
  const panel = page.getByRole('region', { name: 'Payment authorization test' });
  const button = (name) => panel.getByRole('button', { name, exact: true });
  await panel.getByText('Local bank simulation').waitFor();
  await checkPhonePanel(page, panel);
  await button('Check recipient and funds').tap();
  await button('Cancel').tap();
  assert.equal(confirms, 0);
  await button('Check recipient and funds').tap();
  await button('Confirm $1.00 test transfer').waitFor();
  await checkPhonePanel(page, panel);
  await button('Confirm $1.00 test transfer').tap();
  await panel.getByText(/Transfer accepted and verified/).waitFor();
  const proof = await panel.getByText(/^Receipt ·/).innerText();
  await checkPhonePanel(page, panel);
  await page.reload();
  await panel.getByText(proof).waitFor();
  const checked = page.waitForResponse(
    (r) => r.url().endsWith(path) && r.request().method() === 'POST',
  );
  await button('Check transfer status').tap();
  assert.equal((await (await checked).json()).state, 'accepted');
  await panel.getByText(proof).waitFor();
  assert.equal(confirms, 1);
  await button('New simulation').tap();
  await button('Check recipient and funds').waitFor();
  assert.equal(await panel.getByText(/^Receipt ·/).count(), 0);
  console.log(
    'Mobile authorization, cancel, single local transfer, recovered receipt, status check and reset passed.',
  );
  await page.unroute('**' + path);
  const config = {
    key: 'sk_test_' + 'x'.repeat(24),
    email: 'fixture@rezilienthealth.com',
    account: 'acct_SyntheticOnly',
    reference: crypto.randomUUID(),
  };
  const transfers = [];
  let available = 0;
  const stripe = stripeSandbox(config, async (url, options) => {
    const target = new URL(url);
    if (target.pathname === '/v1/accounts/' + config.account)
      return Response.json({
        object: 'account',
        id: config.account,
        email: config.email,
        capabilities: { transfers: 'active' },
      });
    if (target.pathname === '/v1/balance')
      return Response.json({
        object: 'balance',
        livemode: false,
        available: [{ currency: 'usd', amount: available }],
      });
    assert.equal(target.pathname, '/v1/transfers');
    if (options.method === 'POST') {
      const form = options.body;
      transfers.push({
        id: 'tr_fixture',
        object: 'transfer',
        amount: Number(form.get('amount')),
        currency: form.get('currency'),
        destination: form.get('destination'),
        transfer_group: form.get('transfer_group'),
        amount_reversed: 0,
        reversed: false,
        livemode: false,
      });
      throw Error('Simulated lost response');
    }
    return Response.json({ object: 'list', data: transfers, has_more: false });
  });
  const remote = createApiServer(
    undefined,
    undefined,
    undefined,
    'sandbox',
    paymentRehearsal(stripe),
  );
  remote.listen(0, '127.0.0.1');
  await once(remote, 'listening');
  try {
    const host = 'http://127.0.0.1:' + remote.address().port;
    const headers = { 'x-synthetic-run': '1', 'x-synthetic-operator': 'finance' };
    assert.equal(
      (
        await fetch(host + path, {
          method: 'POST',
          headers: { ...headers, 'x-rehearsal-action': 'check' },
        })
      ).status,
      409,
    );
    const login = await fetch(host + '/api/session', { method: 'POST', headers });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const replies = [];
    await page.route('**' + path, async (route) => {
      const request = route.request();
      const response = await fetch(host + path, {
        method: request.method(),
        headers: {
          cookie,
          ...Object.fromEntries(
            Object.entries(request.headers()).filter(([k]) => k.startsWith('x-')),
          ),
        },
      });
      const body = await response.text();
      replies.push(body);
      await route.fulfill({ status: response.status, contentType: 'application/json', body });
    });
    await page.reload();
    await panel.getByText(/Switch to Finance/).waitFor();
    assert.equal(await panel.locator('button').count(), 0);
    await page.request.post(root + '/api/session', { headers });
    await page.reload();
    await panel.getByText('Stripe Connect sandbox').waitFor();
    await button('Check recipient and funds').tap();
    await panel.getByText(/Insufficient test funds/).waitFor();
    assert.equal(transfers.length, 0);
    available = 100;
    await button('Check recipient and funds').tap();
    await button('Confirm $1.00 test transfer').waitFor();
    await checkPhonePanel(page, panel);
    await button('Confirm $1.00 test transfer').tap();
    await panel.getByText('Receipt · tr_fixture').waitFor();
    assert.equal(transfers.length, 1);
    assert.equal(await button('New simulation').count(), 0);
    for (const sensitive of [config.email, config.account, config.key])
      assert.ok(!replies.join('').includes(sensitive));
    console.log(
      'Mock Stripe Connect finance restriction, shortfall, verification after response loss and redaction passed.',
    );
  } finally {
    remote.close();
    remote.closeAllConnections();
  }
} finally {
  await browser.close();
  api.close();
  api.closeAllConnections();
}
