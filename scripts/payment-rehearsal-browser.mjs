import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalClaims } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { stripeSandbox } from '@rez-claims/integrations';
import { createApiServer, paymentRehearsal } from '@rez-claims/api';
import { checkPhonePanel } from './phone-layout.mjs';

await browserSandbox(runRehearsal);
async function runRehearsal({ url }) {
  const browser = await chromium.launch();
  const initial = createLocalClaims(url);
  const api = createApiServer(undefined, undefined, initial);
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  const root = 'http://127.0.0.1:' + Number(process.env.CLAIMS_DRILL_PORT ?? 4311);
  try {
    const page = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      viewport: { width: 320, height: 740 },
    });
    const path = '/api/payment-rehearsal';
    const local = 'http://127.0.0.1:' + api.address().port;
    let confirms = 0;
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      if (route.request().headers()['x-rehearsal-action'] === 'confirm') confirms++;
      const response = await route.fetch({ url: local + url.pathname + url.search });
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
    await page.goto('about:blank');
    await page.unrouteAll({ behavior: 'wait' });
    const config = {
      key: 'sk_test_' + 'x'.repeat(24),
      email: 'fixture@rezilienthealth.com',
      account: 'acct_SyntheticOnly',
      testBank: 'ba_SyntheticOnly',
      reference: crypto.randomUUID(),
    };
    const transfers = [];
    const payouts = [];
    let payoutVisible = false;
    let available = 0,
      visible = false;
    const stripe = stripeSandbox(config, async (url, options) => {
      const target = new URL(url);
      if (
        target.pathname ===
        '/v1/accounts/' + config.account + '/external_accounts/' + config.testBank
      )
        return Response.json({
          object: 'bank_account',
          id: config.testBank,
          account: config.account,
          currency: 'usd',
          country: 'US',
          status: 'new',
        });
      if (target.pathname === '/v1/accounts/' + config.account)
        return Response.json({
          object: 'account',
          id: config.account,
          email: config.email,
          capabilities: { transfers: 'active' },
          payouts_enabled: true,
        });
      if (target.pathname === '/v1/balance')
        return Response.json({
          object: 'balance',
          livemode: false,
          available: [{ currency: 'usd', amount: available }],
        });
      if (target.pathname === '/v1/payouts') {
        assert.equal(new Headers(options.headers).get('Stripe-Account'), config.account);
        if (options.method === 'POST') {
          const form = options.body;
          payouts.push({
            object: 'payout',
            id: 'po_fixture',
            livemode: false,
            automatic: false,
            type: 'bank_account',
            method: 'standard',
            status: 'pending',
            amount: Number(form.get('amount')),
            currency: form.get('currency'),
            destination: form.get('destination'),
            metadata: {
              rehearsal: form.get('metadata[rehearsal]'),
              transfer: form.get('metadata[transfer]'),
            },
          });
          throw Error('Lost payout reply');
        }
        return Response.json({
          object: 'list',
          data: payoutVisible ? payouts : [],
          has_more: false,
        });
      }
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
      return Response.json({ object: 'list', data: visible ? transfers : [], has_more: false });
    });
    await exerciseStripe();
    async function exerciseStripe() {
      const attempts = await mkdtemp(join(tmpdir(), 'claims-stripe-test-'));
      const store = createLocalClaims(url);
      let remote, host;
      const headers = { 'x-synthetic-run': '1', 'x-synthetic-operator': 'finance' };
      const start = async () => {
        remote = createApiServer(
          undefined,
          undefined,
          store,
          'sandbox',
          paymentRehearsal(stripe, Date.now, attempts),
        );
        remote.listen(0, '127.0.0.1');
        await once(remote, 'listening');
        host = 'http://127.0.0.1:' + remote.address().port;
        assert.equal(
          (
            await fetch(host + path, {
              method: 'POST',
              headers: { ...headers, 'x-rehearsal-action': 'check' },
            })
          ).status,
          409,
        );
      };
      const login = async () => {
        const result = await page.request.post(host + '/api/session', { headers });
        assert.ok(result.ok());
      };
      const stop = async () => {
        // Stop workspace polling and drain intercepted requests before taking the API offline.
        await page.goto('about:blank');
        await page.unrouteAll({ behavior: 'wait' });
        const closed = once(remote, 'close');
        remote.close();
        remote.closeAllConnections();
        await closed;
      };
      try {
        await start();
        const replies = [];
        // Serve the session, workspace evidence and payment from the same API.
        // The browser starts in sandbox and signs in only after the read-only check.
        const forward = async (route) => {
          const url = new URL(route.request().url());
          const response = await route.fetch({ url: host + url.pathname + url.search });
          if (url.pathname === path) replies.push(await response.text());
          await route.fulfill({ response });
        };
        await page.route('**/api/**', forward);
        await page.goto(root + '/operations?tab=Payments');
        await panel.getByText(/Switch to Finance/).waitFor();
        assert.equal(await panel.locator('button').count(), 0);
        await login();
        await page.reload();
        await page.getByRole('link', { name: 'Payment integrations' }).tap();
        await panel.getByText('Stripe Connect sandbox').waitFor();
        await button('Check recipient and funds').tap();
        await panel.getByText(/Insufficient test funds/).waitFor();
        assert.equal(transfers.length, 0);
        available = 100;
        await button('Check recipient and funds').tap();
        await button('Confirm $1.00 test transfer').waitFor();
        await checkPhonePanel(page, panel);
        await button('Confirm $1.00 test transfer').tap();
        const uncertain = panel.getByText(/Outcome uncertain/);
        await uncertain.waitFor();
        assert.equal(transfers.length, 1);
        await stop();
        await start();
        await login();
        await page.route('**/api/**', forward);
        await page.goto(root + '/operations?tab=Settings&section=payments&view=Finance&test=seller');
        await page.getByText('Stripe seller testing is unavailable in this workspace.').waitFor();
        assert.equal(await panel.count(), 0);
        assert.equal(await page.getByRole('combobox', { name: 'Test workflow' }).count(), 0);
        await page.getByRole('link', { name: 'Open transfer test' }).tap();
        await uncertain.waitFor();
        await panel.getByText('Test reference · ' + config.reference).waitFor();
        await checkPhonePanel(page, panel);
        assert.equal(await button('Confirm $1.00 test transfer').count(), 0);
        const pending = page.waitForResponse(
          (r) => r.url().endsWith(path) && r.request().method() === 'POST',
        );
        await button('Check transfer status').tap();
        assert.equal((await (await pending).json()).state, 'unknown');
        await uncertain.waitFor();
        visible = true;
        await button('Check transfer status').tap();
        await panel.getByText('Receipt · tr_fixture').waitFor();
        await checkPhonePanel(page, panel);
        assert.equal(transfers.length, 1);
        assert.equal(await button('New simulation').count(), 0);
        const capture = async (stage) => {
          await checkPhonePanel(page, panel);
          if (!process.env.SCOPE_SHOTS) return;
          for (const width of [320, 768, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            await panel.screenshot({ path: join(process.env.SCOPE_SHOTS, stage + width + '.png') });
          }
          await page.setViewportSize({ width: 320, height: 740 });
        };
        await button('Check payout status').tap();
        await button('Confirm $1.00 test payout').waitFor();
        await capture('ready');
        await button('Cancel').tap();
        assert.equal(payouts.length, 0);
        await button('Check payout status').tap();
        await button('Confirm $1.00 test payout').tap();
        await panel.getByText(/Payout uncertain/).waitFor();
        await stop();
        await start();
        await login();
        await page.route('**/api/**', forward);
        await page.goto(root + '/operations?tab=Payments');
        await page.getByRole('link', { name: 'Payment integrations' }).tap();
        await button('Check transfer status').tap();
        await button('Check payout status').tap();
        await panel.getByText(/Payout uncertain/).waitFor();
        payoutVisible = true;
        await button('Check payout status').tap();
        await panel.getByText(/Payout pending/).waitFor();
        payouts[0].status = 'paid';
        await button('Check payout status').tap();
        await panel.getByText(/reports this test payout as paid/).waitFor();
        await capture('paid');
        payouts[0].status = 'failed';
        await button('Check payout status').tap();
        await panel.getByText(/Test payout failed/).waitFor();
        assert.equal(payouts.length, 1);
        assert.equal(transfers.length, 1);
        for (const sensitive of [config.email, config.account, config.testBank, config.key])
          assert.ok(!replies.join('').includes(sensitive));
        console.log(
          'Mock Stripe Connect transfer and payout, Finance restriction, shortfall, restart, status changes and redaction passed.',
        );
      } finally {
        if (remote?.listening) await stop();
        await store.close();
        await rm(attempts, { recursive: true, force: true });
      }
    }
  } finally {
    await browser.close();
    api.close();
    api.closeAllConnections();
    await initial.close();
  }
}
