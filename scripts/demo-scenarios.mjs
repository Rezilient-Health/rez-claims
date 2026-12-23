import { confirmEvidence } from './investigation-steps.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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
  async function verifyHold(id, area, team, impact) {
    const current = page.getByRole('region', { name: 'Payment hold details' });
    await current.getByText(area + ' · ' + team, { exact: true }).waitFor();
    const before = structuredClone(demo.list());
    await page.goto(new URL('/demo/queue', root).href);
    await page.locator('.cards button').filter({ hasText: 'Escalated' }).click();
    const filter = page.getByLabel('Payment hold', { exact: true });
    await filter.selectOption(area === 'Funding' ? '835 response' : 'Funding');
    const row = page.locator('tbody tr').filter({ hasText: id });
    assert.equal(await row.count(), 0);
    await filter.selectOption(area);
    await row.getByText(new RegExp('^' + team + ' wait · ')).waitFor();
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await button('Details for ' + id).click();
    const modal = page.getByRole('dialog', { name: 'Claim details' });
    const hold = modal.getByLabel('Payment hold details');
    await hold.getByText(impact).waitFor();
    assert.doesNotMatch(await hold.innerText(), /Resolved/);
    await modal.getByRole('link', { name: 'Continue claim flow' }).click();
    await card.waitFor();
    await page.locator('.flow-picker').getByRole('link', { name: 'Review queue' }).click();
    assert.equal(await filter.inputValue(), area);
    await row.getByRole('link', { name: id, exact: true }).click();
    await card.waitFor();
    assert.deepEqual(demo.list(), before);
  }
  async function verifyTeamClock(id) {
    const aged = structuredClone(demo.list());
    const history = aged.find((c) => c.id === id).history;
    const now = Date.now();
    for (const [i, event] of history.entries()) {
      const hours =
        i === history.length - 1
          ? 2
          : i === history.length - 2
            ? 9
            : i === history.length - 3
              ? 30
              : 48;
      event.at = new Date(now - hours * 3600000 - 60000 + i).toISOString();
    }
    await page.route('**/api/preview', (route) => route.fulfill({ json: aged }));
    try {
      await page.goto(new URL('/demo/queue', root).href);
      await page.locator('.cards button').filter({ hasText: 'Escalated' }).click();
      await page.getByLabel('Payment hold', { exact: true }).selectOption('835 response');
      const row = page.locator('tbody tr').filter({ hasText: id });
      await row.getByText(/Escalated · 30 hr/).waitFor();
      await row.getByText(/Operations wait · 2 hr/).waitFor();
      await page.getByLabel('Escalation age', { exact: true }).selectOption('24');
      await row.waitFor();
      await page.getByLabel('Measure wait from').selectOption('team');
      await page.getByLabel('Current team wait', { exact: true }).selectOption('24');
      await row.waitFor({ state: 'detached' });
    } finally {
      await page.unroute('**/api/preview');
    }
    await page.goto(root + id);
    await button('Restart demo').waitFor();
  }
  async function confirmInvestigation(id, label, action, stage) {
    const current = () => demo.list().find((row) => row.id === id);
    const before = structuredClone(current());
    await click('Investigate with AI');
    const panel = page.getByRole('dialog', { name: 'AI investigation' });
    const decision = (name) => panel.getByRole('button', { name, exact: true });
    await decision('Show evidence').click();
    if (label === 'Confirm separate encounter') {
      await panel.getByText(/Checked in at 9 AM/).waitFor();
      await panel.getByText(/Checked in at 3 PM/).waitFor();
    }
    await confirmEvidence(panel, true);
    await decision('Approve suggestion').click();
    if (label === 'Confirm separate encounter') {
      assert.ok(await decision(label).isDisabled());
      await panel.getByLabel(/I reviewed both/).check();
      await decision('Reconsider').click();
      await decision('Approve suggestion').click();
      assert.ok(await decision(label).isDisabled());
      await panel.getByLabel(/I reviewed both/).check();
    }
    assert.deepEqual(current(), before);
    await decision(label).click();
    await panel.waitFor({ state: 'detached' });
    assert.equal(current().history.length, before.history.length + 1);
    assert.equal(current().history.at(-1).action, action);
    assert.ok(!current().history.at(-1).assisted);
    assert.equal(current().stage, stage);
  }
  const fixtures = demo.list();
  assert.equal(fixtures.length, 24);
  for (const [index, c] of fixtures.entries()) {
    try {
      await page.goto(root + c.id);
      await card.waitFor();
      if (c.id === 'WM-10482') {
        await page.locator('.claim-id-tools').getByRole('button', { name: 'Audit trail' }).waitFor();
        await page.locator('.review-checks > summary').click();
        await button('Analyze 837').click();
        const received = page.getByRole('dialog', { name: 'Demo 837' });
        await received.getByText(/Demo fields only/).waitFor();
        assert.equal(await received.getByRole('alert').count(), 0);
        await received.getByRole('searchbox').fill('DTP03');
        await received.locator('.x12-list button').last().click();
        await received.getByRole('button', { name: /Service · LX/ }).click();
        await received.locator('.x12-detail').getByText(String(c.lines.length), { exact: true }).waitFor();
        for (const [query, expected] of [
          ['SV102', '185.00'], ['DTP03', '20261208'], ['CLM02', '267.50'], [c.member, c.member],
        ]) {
          await received.getByRole('searchbox').fill(query);
          await received.locator('.x12-list button').first().click();
          await received.locator('.x12-detail').getByText(expected, { exact: true }).waitFor();
        }
        await received.getByRole('button', { name: 'Close analysis' }).click();
        await page.locator('.review-checks > summary').click();
        assert.equal(await button('Analyze 835').count(), 0);
      }
      if (c.stage === 'receipt') {
        const checks = page.locator('.review-checks');
        await checks.locator('summary').click();
        await checks.getByRole('button', { name: /999 and 277CA/ }).click();
        const evidence = page.locator('aside.workflow-panel > .check-detail');
        await evidence.getByText(/999 · Pending technical validation/).waitFor();
        await evidence.getByText(/277CA · Waiting for file acceptance/).waitFor();
        assert.ok((await evidence.innerText()).includes(c.facility));
        assert.ok(
          (
            await evidence.getByRole('link', { name: 'Review submitted 837' }).getAttribute('href')
          ).includes(c.id + '-' + c.run + '-837'),
        );
        await button('Close check details').click();
        await checks.locator('summary').click();
        for (const name of presentationActions.slice(0, 4)) await click(name);
      }
      const pair = {
        'Provider unmatched': ['Request updated provider roster', 'Confirm provider match'],
        'Eligibility gap': ['Request coverage history', 'Confirm active coverage'],
        'Rate missing': ['Request fee schedule entry', 'Confirm schedule entry'],
      }[c.reason];
      if (c.reason === 'Rate missing') await click('Price claim');
      if (pair) {
        for (const name of pair) await click(name);
        const checks = page.locator('.review-checks');
        await checks.locator('summary').click();
        await checks.getByRole('button', { name: /Exception history/ }).click();
        const evidence = page.locator('aside.workflow-panel > .check-detail');
        await evidence
          .getByText(/^Original /)
          .first()
          .waitFor();
        await evidence
          .getByText(/^Updated /)
          .first()
          .waitFor();
        await button('Close check details').click();
        await checks.locator('summary').click();
      }
      if (c.stage === 'receipt' || pair) await click('Price claim');
      const toggle = page.getByRole('switch', { name: 'Show AI investigation guidance' });
      await toggle.waitFor();
      if ((await toggle.getAttribute('aria-checked')) !== (index % 2 ? 'true' : 'false'))
        await toggle.click();
      if (c.id === 'WM-10472') {
        assert.equal(await button('Analyze 835').count(), 0);
        await page.locator('.review-checks > summary').click();
        await button('Analyze 837').click();
        const projection = page.getByRole('dialog', { name: 'Demo 837' });
        await projection.getByText(/No original file was received/).waitFor();
        await projection.locator('.x12-detail').getByText(c.id, { exact: true }).waitFor();
        await projection.getByText('Close analysis').click();
        await page.locator('.review-checks > summary').click();
        if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click();
        const current = () => demo.list().find((row) => row.id === c.id);
        const panel = page.getByRole('dialog', { name: 'AI investigation' });
        const decline = async () => {
          const before = structuredClone(current());
          await click('Investigate with AI');
          await confirmEvidence(panel);
          await panel.getByRole('button', { name: 'Decline suggestion' }).click();
          await panel.getByText(/Suggestion declined/).waitFor();
          assert.equal(await panel.getByRole('button', { name: 'Approve claim' }).count(), 0);
          assert.deepEqual(current(), before);
        };
        const evidenceChecks = page.locator('.review-checks');
        await evidenceChecks.locator('summary').click();
        await evidenceChecks.getByRole('button', { name: /Exception history/ }).click();
        const evidence = page.locator('aside.workflow-panel > .check-detail');
        await evidence.getByText(/Checked in at 9 AM/).waitFor();
        await evidence.getByText(/Checked in at 3 PM/).waitFor();
        assert.ok((await evidence.innerText()).includes(c.evidence));
        await button('Close check details').click();
        await evidenceChecks.locator('summary').click();
        await decline();
        assert.equal(await panel.getByRole('button', { name: 'Escalate review' }).count(), 0);
        await panel.getByRole('link', { name: 'Keep on hold and return to queue' }).click();
        await page.waitForURL('**/demo/queue');
        assert.deepEqual(current(), c);
        await page.goto(root + c.id);
        await card.waitFor();
        await confirmInvestigation(c.id, 'Confirm separate encounter', 'Resolve hold', 'review');
        await decline();
        const prior = current().history.length;
        await panel.getByRole('button', { name: 'Escalate review', exact: true }).click();
        await panel.waitFor({ state: 'detached' });
        assert.equal(current().stage, 'held');
        assert.equal(current().history.length, prior + 1);
        assert.equal(current().history.at(-1).action, 'Escalate review');
        assert.ok(!current().history.at(-1).assisted);
        assert.ok(!current().flowActions.includes('Approve claim'));
        await confirmInvestigation(c.id, 'Resolve hold', 'Resolve hold', 'review');
        await confirmInvestigation(c.id, 'Approve claim', 'Approve claim', 'approved');
      } else if (c.id === 'WM-10473') {
        const snapshot = () => demo.list().find((row) => row.id === c.id).history;
        const before = structuredClone(snapshot());
        await click('Escalate with AI');
        const panel = page.getByRole('dialog', { name: 'AI investigation' });
        await confirmEvidence(panel);
        await panel.getByRole('button', { name: 'Decline suggestion' }).click();
        await panel.getByText(/Suggestion declined/).waitFor();
        assert.deepEqual(snapshot(), before);
        await panel.getByRole('button', { name: 'Approve claim', exact: true }).click();
        await panel.waitFor({ state: 'detached' });
        assert.equal(snapshot().length, before.length + 1);
        assert.equal(snapshot().at(-1).action, 'Approve claim');
        assert.ok(!snapshot().at(-1).assisted);
      } else {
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
      }
      for (const name of presentationActions.slice(8)) {
        await click(name);
        if (c.id === 'WM-10481' && name === 'Simulate shortfall')
          await verifyHold(c.id, 'Funding', 'WakeMed funding team', /No funds reserved/);
      }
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
        const checks = page.locator('.review-checks');
        const order = () =>
          page
            .locator('.evidence-grid > details')
            .evaluateAll((cards) => cards.map((card) => card.dataset.evidence));
        const handle = checks.locator('summary');
        assert.equal(await page.locator('.evidence-card > summary > :is(svg,button)').count(), 0);
        await handle.dragTo(page.locator('.rates > summary'));
        assert.deepEqual(await order(), ['identity', 'rates', 'review-checks']);
        await page.reload();
        await handle.waitFor();
        assert.deepEqual(await order(), ['identity', 'rates', 'review-checks']);
        await handle.press('ArrowLeft');
        assert.deepEqual(await order(), ['identity', 'review-checks', 'rates']);
        const previousSize = page.viewportSize();
        await page.setViewportSize({ width: 320, height: 440 });
        await handle.evaluate(el => el.scrollIntoView({ block: 'end' }));
        await page.keyboard.press('ArrowDown');
        assert.deepEqual(await order(), ['identity', 'rates', 'review-checks']);
        assert.ok(await handle.evaluate(el => el === document.activeElement &&
          el.getBoundingClientRect().bottom <= innerHeight && el.getBoundingClientRect().top >= 0));
        await page.getByText('Review checks moved to position 3 of 3.').waitFor({ state: 'attached' });
        await page.keyboard.press('Enter');
        await page.keyboard.press('ArrowDown');
        assert.ok(await checks.evaluate(el => el.open));
        await page.keyboard.press('ArrowUp');
        assert.deepEqual(await order(), ['identity', 'review-checks', 'rates']);
        await page.setViewportSize(previousSize);
        await checks.locator('summary').click();
        const detail = page.locator('aside.workflow-panel > .check-detail');
        for (const check of await checks.locator('.check-row').all()) {
          await check.click();
          await detail.waitFor();
          // Compare the two cards in the same frame while the sidebar scrolls.
          assert.ok(
            await detail.evaluate(
              (el) =>
                el.getBoundingClientRect().top >
                el.parentElement.querySelector('.workflow-actions').getBoundingClientRect().bottom,
            ),
          );
          assert.equal(
            await detail.locator(':scope > b').innerText(),
            await check.locator('span').innerText(),
          );
          assert.ok(await checks.evaluate((el) => el.open));
        }
        await detail.getByText(/Approved amount/).waitFor();
        await button('Close check details').click();
        await detail.waitFor({ state: 'detached' });
        await checks.locator('summary').click();
        await checks.locator('summary').dragTo(page.locator('.identity > summary'));
        assert.deepEqual(await order(), ['review-checks', 'identity', 'rates']);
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
        await verifyHold(c.id, '835 response', 'Demo Bank', /Confirm only the original transfer/);
        await click('Simulate bank settlement');
        await card.getByText(/Demo Bank · Settled/).waitFor();
        await verifyHold(c.id, '835 response', 'Operations', /The original payment settled/);
        await verifyTeamClock(c.id);
        page.once('dialog', (d) => d.accept());
        await click('Restart demo');
        await button('Archive file').waitFor();
        for (const name of [
          ...presentationActions.slice(0, 5),
          ...presentationActions.slice(7, 15),
        ])
          await click(name);
        await click('Simulate TA1 rejection');
        await card.getByText(/FinThrive · TA1 rejected/).waitFor();
        const historyBefore = structuredClone(demo.list());
        await page.goto(new URL('/demo/queue', root).href);
        await page.getByRole('link', { name: 'View open corrections' }).click();
        const results = page.locator('.pipeline li');
        await results.getByText('Run 3 · Operations review needed').waitFor();
        await results.getByText('Run 2 · Awaiting correction').waitFor();
        assert.equal(await results.count(), 2);
        const search = page.getByRole('searchbox');
        await search.fill('835-WM-10481-2');
        await page
          .getByRole('group', { name: 'Pipeline views' })
          .getByRole('button', { name: /Payments/ })
          .click();
        await results.getByText('999 rejected · Reviewed').waitFor();
        assert.equal(await results.count(), 1);
        await page.reload();
        await results.getByText('Run 2 · Awaiting correction').waitFor();
        assert.equal(await results.count(), 1);
        for (const width of [320, 390, 820, 1280]) {
          await page.setViewportSize({ width, height: 790 });
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          await results.getByRole('button', { name: 'Review 835' }).click();
          const drawer = page.getByRole('dialog', { name: '835' });
          await drawer.getByText('Demo · Run 2').waitFor();
          await drawer.getByRole('button', { name: 'Analyze 835' }).click();
          const advice = page.getByRole('dialog', { name: 'Demo 835' });
          await advice.getByText(/Demo fields only/).waitFor();
          assert.equal(await advice.getByRole('alert').count(), 0);
          await advice.getByRole('searchbox').fill('DTM02');
          await advice.locator('.x12-list button').first().click();
          await advice.getByRole('button', { name: /Service · SVC/ }).click();
          await advice.getByRole('button', { name: /Claim · CLP/ }).click();
          assert.equal(await advice.locator('.x12-missing').count(), 0);
          if (process.env.EDI_SHOTS) await advice.screenshot({path:process.env.EDI_SHOTS+'demo-'+width+'.png'});
          await advice.getByRole('searchbox').fill('TRN02');
          if (width === 390) await advice.locator('.x12-list button').click();
          else {
            await page.keyboard.press('Tab');
            assert.equal(await advice.locator('.x12-list button:focus').count(), 1);
            await page.keyboard.press('Enter');
            assert.equal(await advice.locator('.x12-slots button[aria-label^="TRN02 "]:focus').count(), 1);
          }
          await advice.locator('.x12-detail').getByText('DEMO-WM-10481-2', { exact: true }).waitFor();
          await advice.getByRole('button', { name: 'Close analysis' }).click();
          await advice.waitFor({ state: 'detached' });
          assert.ok(await drawer.getByRole('button', { name: 'Analyze 835' }).evaluate(
            button => document.activeElement === button,
          ));
          await drawer.getByText(/Partner acceptance pending/).click();
          await drawer.getByText(/Verify dedicated S3 paths/).waitFor();
          assert.ok(await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth));
          await drawer.getByRole('button', { name: 'Audit trail' }).click();
          const audit = page.getByRole('dialog', { name: 'Claim audit trail' });
          assert.equal(await audit.getByLabel('Audit run').inputValue(), '2');
          await audit.getByText('Record 835 rejection review', { exact: true }).waitFor();
          assert.equal(await audit.getByText('Simulate TA1 rejection', { exact: true }).count(), 0);
          const exportButton = audit.getByRole('button', { name: 'Export payment evidence' });
          await exportButton.waitFor();
          if (width === 320) {
            const changed = structuredClone(historyBefore);
            changed.find((row) => row.id === c.id).history.find((e) => e.payout?.run === 2).payout
              .amount++;
            const stale = (route) => route.fulfill({ json: changed });
            await page.route('**/api/preview', stale);
            await exportButton.click();
            await audit.getByRole('alert').waitFor();
            await page.unroute('**/api/preview', stale);
          }
          const [file] = await Promise.all([page.waitForEvent('download'), exportButton.click()]);
          const report = JSON.parse(await readFile(await file.path(), 'utf8'));
          assert.equal(report.run, 2);
          assert.equal(report.stage, 'awaitingCorrection');
          assert.equal(report.delivery, '835-WM-10481-2');
          assert.equal(
            report.events.find((e) => e.action === 'Approve payment').role,
            'Finance · Approver',
          );
          assert.doesNotMatch(
            JSON.stringify(report),
            /Simulate TA1 rejection|DEMO-PT-|SYN-P|snapshot|patient/,
          );
          await audit.getByLabel('Audit run').selectOption('');
          assert.equal(await exportButton.count(), 0);
          await audit.getByRole('button', { name: 'Close audit trail' }).click();
          await drawer.getByRole('button', { name: 'Close', exact: true }).click();
          await drawer.waitFor({ state: 'detached' });
        }
        await results.getByRole('button', { name: /DEMO-WM-10481-2/ }).click();
        const paid = page.getByRole('dialog', { name: 'Payment details' });
        await paid.getByText(/Operations reviewed this reply/).waitFor();
        await paid.getByText('835-WM-10481-2', { exact: false }).first().waitFor();
        await paid.getByRole('button', { name: 'Close', exact: true }).click();
        await search.fill('TA1');
        await results.getByText('Run 3 · Operations review needed').waitFor();
        assert.equal(await results.count(), 1);
        await search.fill('');
        assert.equal(await results.count(), 2);
        await button('Open 835 corrections · 2').click();
        assert.ok((await results.count()) > 2);
        assert.deepEqual(demo.list(), historyBefore);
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
    'All 24 Demo claims passed, including funding recovery, independent approvals and multi-run 835 corrections.',
  );
} finally {
  await browser?.close();
  await web?.close();
  server.close();
  server.closeAllConnections();
  await rm(dir, { recursive: true, force: true });
}
