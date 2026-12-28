import assert from 'node:assert/strict';
import { once } from 'node:events';
import { presentationActions } from './presentation-actions.mjs';
import { confirmEvidence } from './investigation-steps.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPreview, createApiServer } from '@rez-claims/api';
import { demoPaymentAudit } from '@rez-claims/contracts';
import { chromium } from 'playwright';
import { preview } from 'vite';

async function walkthrough(assisted) {
  const dir = await mkdtemp(join(tmpdir(), 'claims-parity-'));
  let demo = createPreview(dir);
  const server = createApiServer({
    list: () => demo.list(),
    update: (command) => demo.update(command),
  });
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
    const url = 'http://127.0.0.1:' + web.httpServer.address().port + '/demo/flow?claim=WM-10481';
    browser = await chromium.launch();
    const page = await browser.newPage({ hasTouch: true, viewport: { width: 1440, height: 940 } });
    page.setDefaultTimeout(5000);
    const errors = [];
    let submissions = 0;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      const path = new URL(r.url()).pathname;
      if (path === '/api/preview' && r.method() === 'POST') submissions++;
      if (path.startsWith('/api/') && path != '/api/preview') errors.push(path);
    });
    const button = (name, root = page) => root.getByRole('button', { name, exact: true });
    const toggle = page.getByRole('switch', { name: 'Show AI investigation guidance' });
    await page.goto(url);
    if (!assisted) await toggle.click();
    const balances = page.locator('.bank-balances');
    for (const action of presentationActions) {
      if (assisted && ['Escalate review', 'Resolve hold'].includes(action)) {
        const refer = action === 'Escalate review';
        // A click can finish before the preceding price or escalation request commits.
        // Snapshot the actual decision point, then require zero writes until confirmation.
        const investigate = button(refer ? 'Escalate with AI' : 'Investigate with AI');
        await investigate.waitFor();
        const before = structuredClone(demo.list());
        const current = before.find((row) => row.id === 'WM-10481');
        assert.equal(current.stage, refer ? 'review' : 'held');
        assert.ok(current.flowActions.includes(action));
        const submitted = submissions;
        await investigate.click();
        const dialog = page.getByRole('dialog', { name: 'AI investigation' });
        await confirmEvidence(dialog);
        await button('Approve suggestion', dialog).click();
        const next = button(refer ? 'Send demo escalation' : action, dialog);
        await next.waitFor();
        assert.equal(submissions, submitted);
        assert.deepEqual(demo.list(), before);
        await next.click();
        await dialog.waitFor({ state: 'detached' });
        await button(refer ? 'Investigate with AI' : 'Approve claim').waitFor();
        assert.equal(submissions, submitted + 1);
        const after = demo.list().find((row) => row.id === current.id);
        assert.equal(after.stage, refer ? 'held' : 'review');
        assert.equal(after.history.length, current.history.length + 1);
        assert.equal(after.history.at(-1).action, action);
      } else {
        if (!assisted) {
          await button('Review manually').or(button(action)).first().waitFor();
          if (await button('Review manually').isVisible()) await button('Review manually').click();
        }
        await button(action).click();
      }
    }
    await button('Simulate bank return').waitFor();
    await balances.getByText('$1,060.00').waitFor();
    await button('Simulate bank return').click();
    await button('Record return review').click();
    await button('Resolve bank return').waitFor();
    const beforeRecovery = structuredClone(demo.list());
    const drawer = page.getByRole('dialog', { name: 'Claim actions' });
    const resume = async () => {
      await toggle.waitFor();
      assert.equal(await toggle.getAttribute('aria-checked'), String(assisted));
      await button('Claim actions').tap();
      await button('Resolve bank return', drawer).waitFor();
      await page.waitForFunction(
        () => {
          const el = document.querySelector('.workflow-panel[role="dialog"]');
          if (!el) return false;
          const box = el.getBoundingClientRect();
          return (
            box.left >= -1 && box.right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1
          );
        },
        null,
        { timeout: 5000 },
      );
      assert.deepEqual(demo.list(), beforeRecovery);
    };
    await page.setViewportSize({ width: 320, height: 740 });
    const breakdown = page.locator('.priced-lines');
    await breakdown.waitFor();
    assert.deepEqual(await breakdown.locator('div:last-child > strong > b:visible').allTextContents(),
      ['Billed', 'Adjusted', 'On 835']);
    await page.getByText('The bank returned $1,060.00 in full. Net paid is $0.00.', {exact:true}).waitFor();
    assert.ok(await breakdown.evaluate(el => el.scrollWidth <= el.clientWidth));
    if (process.env.PARITY_SHOTS)
      await breakdown.screenshot({path: process.env.PARITY_SHOTS + '/return-' + assisted + '.png'});
    await resume();
    await button('Close claim actions', drawer).tap();
    await drawer.waitFor({ state: 'detached' });
    await resume();
    // Interrupt the open decision without submitting it. Rebuild from disk.
    demo = createPreview(dir);
    await page.reload();
    await resume();
    if (process.env.PARITY_SHOTS)
      await page.screenshot({
        path: process.env.PARITY_SHOTS + (assisted ? 'assisted' : 'manual') + '.png',
      });
    // A request that never arrived must not look like a verified return.
    const drop = route => route.request().method() === 'POST' ? route.abort('failed') : route.continue();
    await page.route('**/api/preview', drop);
    await button('Resolve bank return', drawer).tap();
    await drawer.getByText(/Last recorded action · Record return review/).waitFor();
    assert.deepEqual(demo.list(), beforeRecovery);
    assert.equal(await drawer.getByText('Return confirmed in payment history').count(), 0);
    await page.unroute('**/api/preview', drop);
    // The server records the return, but the response and first refresh are lost.
    const beforePosts = submissions;
    let offline = false;
    const interrupt = async route => {
      if (route.request().method() === 'POST') {
        const reply = await route.fetch();
        assert.equal(reply.status(), 200);
        offline = true;
        return route.abort('failed');
      }
      if (offline) return route.fulfill({ status: 503, json: { error: 'offline' } });
      return route.continue();
    };
    await page.route('**/api/preview', interrupt);
    await button('Resolve bank return', drawer).tap();
    await drawer.getByText('Claim status unavailable').waitFor();
    assert.ok(await button('Resolve bank return', drawer).isDisabled());
    demo = createPreview(dir);
    await page.unroute('**/api/preview', interrupt);
    await button('Refresh claim', drawer).tap();
    await drawer.getByText('Return confirmed in payment history').waitFor();
    assert.equal(await button('Resolve bank return', drawer).count(), 0);
    assert.equal(submissions, beforePosts + 1);
    assert.ok(await drawer.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (process.env.PARITY_SHOTS)
      await page.screenshot({path: process.env.PARITY_SHOTS + (assisted ? 'verified-ai' : 'verified-manual') + '.png'});
    await button('Close claim actions', drawer).tap();
    await drawer.waitFor({ state: 'detached' });
    await page.getByText('Resolved · Unpaid').waitFor();
    await page.setViewportSize({width: 1440, height: 940});
    const confirmation = page.getByText('Return confirmed in payment history');
    await confirmation.waitFor();
    if (process.env.PARITY_SHOTS)
      await page.locator('aside.workflow-panel').screenshot({
        path: process.env.PARITY_SHOTS + (assisted ? 'desktop-ai' : 'desktop-manual') + '.png',
      });
    await page.setViewportSize({width: 320, height: 740});
    await balances.getByText('$5,000.00').waitFor();
    assert.equal(await balances.getByText('$0.00').count(), 2);
    const claim = demo.list().find((c) => c.id === 'WM-10481');
    const actions = claim.history.map((h) => h.action);
    assert.equal(claim.stage, 'returnResolved');
    assert.equal(
      Boolean(claim.history.find((h) => h.action === 'Escalate review')?.assisted),
      assisted,
    );
    for (const name of ['Record initiation', 'Send remittance', 'Resolve bank return'])
      assert.equal(actions.filter((a) => a === name).length, 1);
    const final = { actions, balances: await balances.innerText(), lines: claim.pricedLines };
    page.once('dialog', (d) => d.accept());
    await button('Restart demo').click();
    await button('Restart demo').waitFor({ state: 'detached' });
    await button('Claim actions').tap();
    await button('Archive file', drawer).waitFor();
    await button('Close claim actions', drawer).tap();
    await drawer.waitFor({ state: 'detached' });
    assert.equal(await toggle.getAttribute('aria-checked'), String(assisted));
    const restarted = createPreview(dir)
      .list()
      .find((c) => c.id === claim.id);
    assert.equal(restarted.run, claim.run + 1);
    assert.deepEqual(restarted.history.slice(0, actions.length), claim.history);
    // Review and settlement may arrive in either order. A changed bank state
    // invalidates a draft attestation, even when the delivery ID stays the same.
    await page.setViewportSize({ width: 1440, height: 940 });
    const corrections = [];
    const audits = [demoPaymentAudit(claim, claim.run)];
    assert.equal(audits[0].netPaid, 0);
    for (const [kind, settleFirst] of [
      ['TA1', true],
      ['999', false],
      ['999', true],
      ['TA1', false],
    ]) {
      if (corrections.length) {
        page.once('dialog', (d) => d.accept());
        await button('Restart demo').click();
        await button('Archive file').waitFor();
      }
      for (const action of [
        ...presentationActions.slice(0, 5),
        ...presentationActions.slice(7, 15),
      ]) {
        if (!assisted) {
          await button('Review manually').or(button(action)).first().waitFor();
          if (await button('Review manually').isVisible()) await button('Review manually').click();
        }
        await button(action).click();
      }
      await button('Simulate ' + kind + ' rejection').click();
      const evidence = page.getByRole('region', { name: '835 rejection evidence' });
      await evidence.getByText('FinThrive · ' + kind + ' rejected').waitFor();
      const current = () => demo.list().find((row) => row.id === claim.id);
      const run = current().run;
      const delivery = '835-' + claim.id + '-' + run;
      await evidence.getByText(delivery, { exact: false }).first().waitFor();
      const confirm = page.getByLabel(/I compared the reply/);
      const review = button('Record 835 rejection review');
      assert.ok(await review.isDisabled());
      await confirm.check();
      if (settleFirst) {
        await button('Bank · Simulate bank settlement').click();
        await evidence.getByText('Demo Bank · Settled').waitFor();
        assert.equal(current().stage, 'settledRejected835');
        assert.ok(!(await confirm.isChecked()));
        assert.ok(await review.isDisabled());
        await confirm.check();
        const saved = structuredClone(current());
        demo = createPreview(dir);
        await page.reload();
        await review.waitFor();
        assert.deepEqual(current(), saved);
        assert.ok(!(await confirm.isChecked()));
        assert.ok(await review.isDisabled());
        await confirm.check();
      }
      await review.click();
      if (!settleFirst) {
        await button('Simulate bank settlement').waitFor();
        assert.equal(current().stage, 'reviewed835');
        await button('Simulate bank settlement').click();
      }
      await evidence.getByText('Demo Bank · Settled').waitFor();
      await review.waitFor({ state: 'detached' });
      await page.getByText('Awaiting 835 correction', { exact: true }).first().waitFor();
      assert.equal(await toggle.getAttribute('aria-checked'), String(assisted));
      for (const forbidden of [
        'Reconcile payment',
        'Pay provider via Demo Bank',
        'Send simulated 835',
      ])
        assert.equal(await button(forbidden).count(), 0);
      const persisted = createPreview(dir)
        .list()
        .find((row) => row.id === claim.id);
      const report = demoPaymentAudit(persisted, run);
      assert.equal(report.stage, 'awaitingCorrection');
      assert.equal(report.delivery, delivery);
      assert.equal(report.netPaid, 106000);
      const steps = report.events.map((event) => event.action);
      for (const action of [
        'Record initiation',
        'Send remittance',
        'Confirm settlement',
        'Record 835 rejection review',
      ])
        assert.equal(steps.filter((step) => step === action).length, 1);
      assert.deepEqual(
        report.events.filter((event) => event.replyDelivery).map((event) => event.replyDelivery),
        [delivery, delivery],
      );
      for (const prior of audits) assert.deepEqual(demoPaymentAudit(persisted, prior.run), prior);
      audits.push(report);
      corrections.push({ steps, delivery, netPaid: report.netPaid });
    }
    assert.deepEqual(errors, []);
    return { ...final, corrections };
  } finally {
    await browser?.close();
    await web?.close();
    server.close();
    server.closeAllConnections();
    await rm(dir, { recursive: true, force: true });
  }
}
assert.deepEqual(await walkthrough(false), await walkthrough(true));
console.log(
  'Manual and assisted returns, TA1 and 999 rejections passed in both settlement orders. Prior audits preserved.',
);
