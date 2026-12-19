import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';

await browserSandbox((lab) =>
  stage(lab, 1, async ({ store, rows: [claim], ids: [batch] }) => {
    const api = await operatorLab(store);
    const browser = await chromium.launch();
    const page = await browser.newPage({
      viewport: { width: 320, height: 740 },
      isMobile: true,
      hasTouch: true,
    });
    let web;
    try {
      web = await preview({
        configFile: false,
        root: 'apps/web',
        preview: { host: '127.0.0.1', port: 0, strictPort: true },
      });
      const exp = Math.floor(Date.now() / 1000) + 240;
      const first = await api.issue('reviewer', { exp });
      const second = await api.issue('reviewer', { exp });
      const finance = await api.issue('finance', { exp });
      let current = first;
      let replace;
      let delayDenial = false;
      const held = Promise.withResolvers();
      const submissions = [];
      // Switch the gateway session between a tap and receipt of the request.
      // Preserve the workspace header sent by the actual browser.
      await page.route('**/api/**', async (route) => {
        const req = route.request();
        const url = new URL(req.url());
        const post = req.method() === 'POST';
        if (post) {
          assert.equal(url.pathname, '/api/local-runs');
          assert.equal(req.postDataJSON().action, 'approve');
          assert.ok(req.headers()['x-claims-workspace']);
          if (replace) current = replace;
          replace = undefined;
        }
        const res = await fetch(api.endpoint + url.pathname.slice(5) + url.search, {
          method: req.method(),
          headers: {
            authorization: 'Bearer ' + current.jwt,
            ...(post && {
              'content-type': 'application/json',
              'x-synthetic-run': '1',
              'x-claims-workspace': req.headers()['x-claims-workspace'],
            }),
          },
          ...(post && { body: req.postData() }),
        });
        if (post) submissions.push(res.status);
        const reply = {
          status: res.status,
          contentType: 'application/json',
          body: await res.text(),
        };
        if (post && delayDenial) {
          delayDenial = false;
          held.resolve(() => route.fulfill(reply));
          return;
        }
        await route.fulfill(reply);
      });

      const url =
        'http://127.0.0.1:' +
        web.httpServer.address().port +
        '/runs?batch=' +
        batch +
        '&claim=' +
        claim.id;
      const button = (name) => page.getByRole('button', { name, exact: true });
      const actions = button('Claim actions');
      const approve = button('Approve as priced');
      const snapshot = async () =>
        (await store.list(undefined, batch))[0].claims.find((c) => c.id === claim.id);
      const before = await snapshot();
      await page.goto(url);
      for (const next of [second, finance]) {
        await actions.tap();
        await approve.waitFor({ timeout: 5000 });
        replace = next;
        const refresh = page.waitForResponse((r) => r.url().endsWith('/api/session'), {
          timeout: 5000,
        });
        await approve.tap();
        assert.equal(
          (await (await refresh).json()).role,
          next === finance ? 'finance' : 'reviewer',
        );
        await page.getByText(/Access changed.*action was declined/).waitFor();
        await actions.waitFor();
        assert.equal(await actions.getAttribute('aria-expanded'), 'false');
        assert.equal(await approve.isVisible(), false);
        assert.deepEqual(await snapshot(), before);
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          true,
        );
        await button('Dismiss').tap();
      }
      await actions.tap();
      assert.equal(await approve.count(), 0);
      assert.deepEqual(submissions, [401, 401]);

      // The replacement opens a new review before the old request returns.
      // A late rejection must leave their open drawer alone.
      current = first;
      await page.reload();
      await actions.tap();
      delayDenial = true;
      replace = second;
      await approve.tap();
      const release = await held.promise;
      const refreshed = page.waitForResponse((r) => r.url().endsWith('/api/session'));
      await page.evaluate(() => {
        const channel = new BroadcastChannel('rez-claims-session');
        channel.postMessage('changed');
        channel.close();
      });
      await refreshed;
      await actions.tap();
      await approve.waitFor();
      const rejected = page.waitForResponse((r) => r.request().method() === 'POST');
      await release();
      assert.equal((await rejected).status(), 401);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.equal(await page.locator('.session-interrupted').count(), 0);
      assert.equal(await approve.isVisible(), true);
      assert.deepEqual(await snapshot(), before);
      await approve.tap();
      await page.locator('.local-drawer').waitFor({ state: 'detached' });
      assert.deepEqual(submissions, [401, 401, 401, 200]);
      assert.equal((await snapshot()).claim, 'APPROVED');
      const observer = await api.issue('observer');
      const audit = await api.request(observer.jwt, undefined, 'audit?search=' + claim.id);
      const approvals = (await audit.json()).rows.filter((r) => r.action === 'APPROVE');
      assert.equal(approvals.length, 1);
      assert.equal(approvals[0].employee_id, second.employeeId);
      console.log(
        'Mobile workspace changes rejected stale approvals. One fresh approval was attributed to the replacement reviewer.',
      );
    } finally {
      await page.unrouteAll({ behavior: 'wait' });
      await browser.close();
      await web?.close();
      api.close();
    }
  }),
);
