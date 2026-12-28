import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { createLocalClaims, paymentSetup } from '@rez-claims/db';
import { mockBank } from '@rez-claims/integrations';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';
import { checkPhonePanel } from './phone-layout.mjs';

await browserSandbox(lab => stage(lab, 1, async ({ ids: [account] }) => {
  const bank = await mockBank();
  const id = randomUUID();
  const routes = paymentSetup(lab.url, [{
    profile: {
      id, account, organization: 'SYN-TEST', provider: 'sandbox-bank',
      destination: '•••• 0101', environment: 'sandbox', credentialRef: randomUUID(), endpointRef: randomUUID(),
    },
    bank: {
      id, account, enabled: () => true, adapter: bank.client,
      capabilities: ['claimPayouts', 'funding', 'lookup', 'settlement', 'returns'],
    },
  }], () => true);
  const store = createLocalClaims(lab.url, undefined, false, routes);
  const api = await operatorLab(store);
  const browser = await chromium.launch();
  let web;
  try {
    const admin = await api.issue('admin');
    const finance = await api.issue('finance');
    let viewer = admin;
    web = await preview({
      configFile: false, root: 'apps/web',
      preview: {
        host: '127.0.0.1', port: 0, strictPort: true,
        proxy: { '/api/': {
          target: new URL(api.endpoint).origin,
          configure(proxy) {
            proxy.on('proxyReq', outgoing => outgoing.setHeader('authorization', 'Bearer ' + viewer.jwt));
          },
        } },
      },
    });
    const root = 'http://127.0.0.1:' + web.httpServer.address().port + '/operations?tab=';
    const page = await browser.newPage({ hasTouch: true });
    page.setDefaultTimeout(9000);
    page.on('pageerror', e => console.error(e.message));
    const settings = root + 'Settings&section=payments&view=Integration';
    const panel = page.getByRole('region', { name: 'Payment integrations' });
    const button = name => panel.getByRole('button', { name, exact: true });
    const tap = name => button(name).tap();
    const capture = async name => {
      await checkPhonePanel(page, panel);
      for (const width of [320,390,430,768,1440]) {
        await page.setViewportSize({ width, height: 1050 });
        assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        for (const label of await panel.locator('.payment-attestation').all()) {
          assert.ok(await label.evaluate(el => {
            const check = el.querySelector('input').getBoundingClientRect();
            const text = el.querySelector('span').getBoundingClientRect();
            return check.right < text.left && text.top < check.bottom && text.bottom > check.top;
          }), 'Keep each verification checkbox beside its label');
        }
        if (process.env.SCOPE_SHOTS)
          await panel.screenshot({ path: process.env.SCOPE_SHOTS + '/' + name + width + '.png' });
      }
    };
    await page.goto(settings);
    await tap('Connect');
    await tap('Cancel');
    await tap('Connect');
    await tap('Confirm connection');
    await tap('Test connection');
    await tap('Confirm test');
    await panel.getByText('Finance review', { exact: true }).waitFor();
    assert.equal(await button('Verify readiness').count(), 0);
    viewer = finance;
    await page.goto(root + 'Payments');
    await page.getByRole('link', { name: 'Payment integrations' }).tap();
    await tap('Verify readiness');
    assert.equal(await button('Disable connection').count(), 0);
    const confirm = button('Confirm verification');
    for (const checkbox of await panel.getByRole('checkbox').all()) {
      assert.equal(await confirm.isDisabled(), true);
      await checkbox.tap();
    }
    await capture('verify');
    await confirm.tap();
    await panel.getByText('Verified', { exact: true }).waitFor();
    viewer = admin;
    await page.goto(settings);
    await tap('Use for new reservations');
    await tap('Confirm selection');
    await panel.getByText('Selected for payments').waitFor();
    await panel.locator('summary').tap();
    await capture('selected');
    await tap('Disable connection');
    await tap('Confirm deactivation');
    await button('Reconnect').waitFor();
    assert.equal(bank.submissions(), 0);
    console.log('Admin setup, Finance verification, selection, history, disable and phone layout passed.');
  } finally {
    await browser.close();
    await web?.close();
    api.close();
    await store.close();
    await routes.close();
    bank.close();
  }
}));
