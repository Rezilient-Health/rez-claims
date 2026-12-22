import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';

await browserSandbox((lab) =>
  stage(lab, 1, async ({ store }) => {
    const api = await operatorLab(store);
    const browser = await chromium.launch();
    let page;
    try {
      page = await browser.newPage({
        viewport: { width: 320, height: 760 },
        isMobile: true,
        hasTouch: true,
      });
      await page.clock.install();
      const exp = Math.floor(Date.now() / 1000) + 240;
      const first = await api.issue('reviewer', { exp });
      const second = await api.issue('reviewer', { exp });
      let current = first;
      // Only the loopback test gateway sees synthetic credentials. Never place them in page state.
      await page.route('**/api/**', async (route) => {
        const request = route.request();
        assert.equal(request.method(), 'GET');
        const url = new URL(request.url());
        const response = await fetch(
          api.endpoint + url.pathname.slice('/api/'.length) + url.search,
          {
            headers: { authorization: 'Bearer ' + current.jwt },
          },
        );
        const body = await response.text();
        assert.ok(!body.includes(current.jwt));
        await route.fulfill({ status: response.status, contentType: 'application/json', body });
      });
      const session = () => page.waitForResponse((r) => r.url().endsWith('/api/session'));
      const search = page.getByLabel('Search across runs');
      const claim = (await store.list())[0].claims.find((c) => c.scenario === 'unlisted');
      await page.goto('http://127.0.0.1:' + Number(process.env.CLAIMS_DRILL_PORT ?? 4311) + '/?search=' + claim.id + '&unrelated=discard');
      await page.locator('.live-list tbody tr td a').first().tap();
      const back = page.locator('main.runs').getByRole('link', { name: 'Review queue' });
      await back.waitFor();
      assert.equal(await back.getAttribute('href'), '/?search=' + claim.id);
      assert.ok(!page.url().includes('search='));
      current = second;
      await page.reload();
      await back.waitFor();
      assert.equal(await back.getAttribute('href'), '/');
      current = first;
      const start = session();
      await page.goto('http://127.0.0.1:' + Number(process.env.CLAIMS_DRILL_PORT ?? 4311) + '/operations?tab=Claims');
      const initial = await (await start).json();
      assert.deepEqual(Object.keys(initial).sort(), ['expiresAt', 'mode', 'role', 'workspaceKey']);
      assert.equal(initial.expiresAt, exp * 1000);
      await search.fill('first-reviewer');
      await page.getByRole('button', { name: 'Employee session' }).tap();
      await page.getByText(/Your identity provider manages/).waitFor();
      assert.equal(await page.getByLabel('Employee role').count(), 0);
      const replacement = session();
      const refreshed = page.waitForResponse((r) => r.url().endsWith('/api/operations'));
      current = second;
      await page.clock.fastForward(16000);
      const updated = await (await replacement).json();
      assert.equal(updated.role, initial.role);
      assert.equal(updated.expiresAt, initial.expiresAt);
      assert.notEqual(updated.workspaceKey, initial.workspaceKey);
      assert.equal((await refreshed).status(), 200);
      await search.waitFor();
      assert.equal(await search.inputValue(), '');
      assert.equal(await page.getByRole('dialog').count(), 0);
      current.revoke();
      const denied = session();
      await page.clock.fastForward(16000);
      assert.equal((await denied).status(), 401);
      await page.getByText(/Session unavailable/).waitFor();
      assert.equal(await search.count(), 0);
      assert.equal(await page.locator('.employee-trigger').count(), 0);
      current = await api.issue('reviewer', { exp });
      await page.getByRole('button', { name: 'Retry' }).tap();
      await search.waitFor();
      await page.context().setOffline(true);
      await page.clock.fastForward(241000);
      await page.getByText('Offline. Reconnect to verify employee access.').waitFor();
      assert.equal(await search.count(), 0);
      console.log(
        'Signed mobile sessions cleared same-role workspaces and rejected revoked and expired access.',
      );
    } finally {
      // Finish gateway reads before closing the disposable employee API.
      try {
        await page?.unrouteAll({ behavior: 'wait' });
      } finally {
        await browser.close();
        api.close();
      }
    }
  }),
);
