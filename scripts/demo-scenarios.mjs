import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPreview, createApiServer } from '@rez-claims/api';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { presentationActions } from './presentation-actions.mjs';

const dir = await mkdtemp(join(tmpdir(), 'claims-handoff-'));
const demo = createPreview(dir);
const server = createApiServer(demo);
let web;
let browser;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  web = await preview({
    configFile: false,
    root: 'apps/web',
    preview: {
      host: '127.0.0.1',
      port: 0,
      proxy: { '/api': 'http://127.0.0.1:' + server.address().port },
    },
  });
  const root = 'http://127.0.0.1:' + web.httpServer.address().port + '/demo/flow?claim=';
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const button = (name) => page.getByRole('button', { name, exact: true });
  const card = page.locator('.flow-detail .next-step');
  const click = async (name) => {
    if (await card.getByRole('button', { name: 'Review manually' }).isVisible())
      await button('Review manually').click();
    const expected = {
      'Archive file': 'Automation',
      'Price claim': 'Automation',
      'Approve claim': 'Claims reviewer',
      'Confirm provider match': 'Benefits',
      'Confirm active coverage': 'Benefits',
      'Confirm schedule entry': 'Pricing',
      'Confirm separate encounter': 'Claims specialist',
      'Prepare payment run': 'Finance · Preparer',
      'Replenish account': 'WakeMed funding team',
      'Approve & reserve funds': 'Finance · Approver',
      'Pay provider via Demo Bank': 'Finance · Approver',
      'Send simulated 835': 'Automation',
      'Match 999 response': 'Automation',
      'Simulate bank settlement': 'Demo Bank',
      'Reconcile payment': 'Finance · Reviewer',
    }[name];
    await button(name).waitFor();
    if (expected) assert.equal(await page.locator('.flow-role strong').innerText(), expected, name);
    await button(name).click();
  };
  const fixtures = demo.list();
  assert.equal(fixtures.length, 24);
  for (const [index, c] of fixtures.entries()) {
    try {
      await page.goto(root + c.id);
      await card.waitFor();
      if (c.stage === 'receipt') {
        for (const name of presentationActions.slice(0, 4)) await click(name);
      }
      const pair = {
        'Provider unmatched': ['Request updated provider roster', 'Confirm provider match'],
        'Eligibility gap': ['Request coverage history', 'Confirm active coverage'],
        'Rate missing': ['Request fee schedule entry', 'Confirm schedule entry'],
      }[c.reason];
      if (c.reason === 'Rate missing') await click('Price claim');
      if (pair) for (const name of pair) await click(name);
      if (c.stage === 'receipt' || pair) await click('Price claim');
      const toggle = page.getByRole('switch', { name: 'Show AI investigation guidance' });
      await toggle.waitFor();
      if ((await toggle.getAttribute('aria-checked')) !== (index % 2 ? 'true' : 'false'))
        await toggle.click();
      if (c.reason === 'Potential duplicate') {
        if (c.stage === 'receipt') {
          if (index % 2 === 0) await toggle.click();
          const confirm = button('Confirm separate encounter');
          await confirm.waitFor();
          assert.ok(await confirm.isDisabled());
          const sizes = async () =>
            Promise.all(
              ['Escalate with AI', 'Confirm separate encounter', 'Escalate review'].map((name) =>
                button(name).evaluate((el) => [el.offsetWidth, el.offsetHeight]),
              ),
            );
          const initial = await sizes();
          assert.ok(initial[0][0] > 180);
          for (const size of initial) assert.deepEqual(size, [initial[0][0], 44]);
          const check = page.getByLabel(/I reviewed both/);
          await check.check();
          assert.deepEqual(await sizes(), initial);
          await check.uncheck();
          if (index % 2 === 0) await toggle.click();
          await click('Escalate review');
        }
        if (index % 2 === 0) await button('Review manually').click();
        await page.getByLabel(/I reviewed both/).check();
        await click('Confirm separate encounter');
      }
      if (index % 2 === 0) await button('Review manually').click();
      await click('Approve claim');
      for (const name of presentationActions.slice(8)) await click(name);
      await page.getByRole('heading', { name: 'Reconciled', exact: true }).waitFor();
      await page.locator('.ai-controls + .bank').waitFor();
      const main = await page.locator('section.flow-detail').boundingBox();
      const panel = await page.locator('aside.workflow-panel').boundingBox();
      assert.ok(
        panel.x >= main.x + main.width && panel.x + panel.width <= page.viewportSize().width,
      );
      const row = demo.list().find((r) => r.id === c.id);
      assert.equal(row.stage, 'complete');
      const payout = row.history.find((e) => e.action === 'Prepare payment run').payout;
      const route = page.getByRole('region', { name: 'Payment route' });
      await route.getByText('WakeMed', { exact: true }).waitFor();
      await route.getByText(payout.payee, { exact: true }).waitFor();
      const exchange = page.getByRole('region', { name: 'Clearinghouse file exchange' });
      await exchange.getByText('FinThrive → S3 → Rezilient').waitFor();
      await exchange.getByText('Rezilient → S3 → FinThrive').waitFor();
      assert.equal(row.run, 1);
      assert.equal(row.history.filter((e) => e.action === 'Record initiation').length, 1);
      assert.equal(row.history.filter((e) => e.action === 'Send remittance').length, 1);
      if (c.id === 'WM-10481') {
        page.once('dialog', (d) => d.accept());
        await click('Restart demo');
        for (const name of [
          ...presentationActions.slice(0, 5),
          ...presentationActions.slice(7, 15),
        ])
          await click(name);
        await click('Simulate 999 rejection');
        const review = button('Record 835 rejection review');
        await review.waitFor();
        assert.ok(await review.isDisabled());
        await page.getByLabel(/I compared the reply/).check();
        await click('Record 835 rejection review');
        await click('Simulate bank settlement');
        await card.getByText(/Demo Bank · Settled/).waitFor();
        page.once('dialog', (d) => d.accept());
        await click('Restart demo');
        await button('Archive file').waitFor();
        await page.goto(new URL('/demo/pipeline?view=outbound&review=WM-10481-2-835', root).href);
        await page
          .getByRole('dialog')
          .getByText(/Operations reviewed this reply/)
          .waitFor();
      }
    } catch (error) {
      console.error(c.id, c.reason, await card.innerText().catch(() => ''));
      throw error;
    }
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(createPreview(dir).list(), demo.list());
  console.log(
    'All 24 Demo claims completed via browser controls, including funding recovery and independent approvals.',
  );
} finally {
  await browser?.close();
  await web?.close();
  server.close();
  server.closeAllConnections();
  await rm(dir, { recursive: true, force: true });
}
