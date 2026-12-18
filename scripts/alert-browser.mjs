import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { createApiServer } from '@rez-claims/api';
import { createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { checkPhonePanel } from './phone-layout.mjs';

await browserSandbox((lab) =>
  stage(lab, 2, async ({ store, ids, rows }) => {
    await lab.db.query("UPDATE local_events SET at=now()-interval '2 days' WHERE revision=0");
    await lab.db.query('UPDATE roster_snapshots SET source_hash=$1 WHERE id=$2', [
      '2'.repeat(64),
      rows[0].review.roster,
    ]);
    const original = await store.alerts({});
    assert.equal(original.total, 44);
    assert.equal(
      (await store.alerts({ team: 'Reviewer', batch: ids[0], page: '1' })).rows.length,
      1,
    );
    const benefits = await store.alerts({ team: 'Benefits', page: '2' });
    assert.equal(benefits.total, 22);
    assert.equal(benefits.rows.length, 2);
    const receipts = createReceiptStore(lab.url);
    const server = createApiServer(undefined, receipts, store);
    const browser = await chromium.launch();
    try {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const api = 'http://127.0.0.1:' + server.address().port;
      for (const invalid of ['team=Other', 'team=Reviewer&team=Finance']) {
        assert.equal((await fetch(api + '/api/local-alerts?' + invalid)).status, 400);
      }
      const page = await browser.newPage({
        hasTouch: true,
        isMobile: true,
        viewport: { width: 320, height: 760 },
      });
      await page.route('**/api/**', async (route) => {
        const url = new URL(route.request().url());
        assert.equal(route.request().method(), 'GET');
        await route.fulfill({
          response: await route.fetch({ url: api + url.pathname + url.search }),
        });
      });
      await page.goto('http://127.0.0.1:4311/operations');
      const panel = page.locator('details').filter({ has: page.getByLabel('Suggested team') });
      const count = (n) => panel.getByText('Operational alerts · ' + n, { exact: true });
      await count(44).tap();
      const team = panel.getByLabel('Suggested team');
      await team.selectOption('Benefits');
      await count(22).waitFor();
      const matches = panel.getByRole('button', { name: /Roster mismatch.*Ask Benefits/ });
      assert.equal(await matches.count(), 10);
      await checkPhonePanel(page, panel);
      const more = panel.getByRole('button', { name: 'More alerts' });
      await more.tap();
      await panel.getByText('Page 2', { exact: true }).waitFor();
      await matches.nth(9).waitFor();
      await more.tap();
      await panel.getByText('Page 3', { exact: true }).waitFor();
      await matches.first().waitFor();
      assert.equal(await matches.count(), 2);
      assert.ok(await more.isDisabled());
      await team.selectOption('Finance');
      await count(0).waitFor();
      assert.ok(await panel.getByRole('button', { name: 'Previous alerts' }).isDisabled());
      await team.selectOption('Reviewer');
      await count(22).waitFor();
      await more.tap();
      await panel.getByText('Page 2', { exact: true }).waitFor();
      const first = (await store.alerts({ team: 'Reviewer', page: '1' })).rows[0];
      await panel
        .getByRole('button', { name: /Review overdue/ })
        .first()
        .tap();
      await page.locator('.op-detail').getByRole('link', { name: 'Open claim' }).waitFor();
      const params = new URL(page.url()).searchParams;
      assert.equal(params.get('tab'), 'Claims');
      assert.equal(params.get('claim'), first.claim);
      assert.equal(params.get('run'), first.batch);
      await page.getByRole('button', { name: 'Back to alerts' }).tap();
      await panel.getByText('Page 2', { exact: true }).waitFor();
      assert.equal(await team.inputValue(), 'Reviewer');
      await page.reload();
      await panel.getByText('Page 2', { exact: true }).waitFor();
      assert.equal(await team.inputValue(), 'Reviewer');
      await count(22).tap();
      await page.waitForURL((url) => !url.searchParams.has('alerts'));
      assert.deepEqual(await store.alerts({}), original);
      console.log(
        'Verified 44 mixed alerts, team and run filters, phone pagination and read-only claim navigation.',
      );
    } finally {
      await browser.close();
      server.closeAllConnections();
      server.close();
      await receipts.close();
    }
  }),
);
