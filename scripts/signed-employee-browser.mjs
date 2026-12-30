import assert from 'node:assert/strict';
import { commandWorkspace } from '@rez-claims/contracts';
import { preview } from 'vite';
import { chromium } from 'playwright';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';

await browserSandbox((lab) =>
  stage(lab, 1, async ({ store }) => {
    const api = await operatorLab(store);
    const browser = await chromium.launch();
    let web;
    try {
      const page = await browser.newPage({
        viewport: { width: 320, height: 760 },
        isMobile: true,
        hasTouch: true,
      });
      await page.clock.install();
      const exp = Math.floor(Date.now() / 1000) + 240;
      const first = await api.issue('reviewer', { exp });
      const second = await api.issue('reviewer', { exp });
      let current = first;
      const sessions = new Map();
      // Only the loopback test gateway sees synthetic credentials. Never place them in page state.
      // A real proxy lets Chromium cancel reads on navigation or offline transitions
      // without leaving an intercepted browser route waiting for a late response.
      web = await preview({
        configFile: false,
        root: 'apps/web',
        preview: {
          host: '127.0.0.1',
          port: 0,
          strictPort: true,
          proxy: {
            '/api/': {
              target: new URL(api.endpoint).origin,
              configure(proxy) {
                proxy.on('proxyReq', (outgoing, incoming) => {
                  assert.equal(incoming.method, 'GET');
                  const { employeeId, jwt: token } = current;
                  outgoing.setHeader('authorization', 'Bearer ' + token);
                  outgoing.on('response', (response) => {
                    let body = '';
                    response.on('data', (chunk) => { body += chunk; });
                    response.on('end', () => {
                      assert.ok(!body.includes(token));
                      if (incoming.url === '/api/session' && response.statusCode === 200)
                        sessions.set(employeeId, JSON.parse(body));
                    });
                  });
                });
              },
            },
          },
        },
      });
      const origin = 'http://127.0.0.1:' + web.httpServer.address().port;
      const session = () => page.waitForResponse((r) => r.url().endsWith('/api/session'));
      const search = page.getByLabel('Search across runs');
      const claim = (await store.list())[0].claims.find((c) => c.scenario === 'unlisted');
      await page.goto(origin + '/?search=' + claim.id + '&unrelated=discard');
      await page.locator('.live-list tbody tr td a').first().tap();
      const back = page.locator('main.runs').getByRole('link', { name: 'Review queue' });
      await back.waitFor();
      assert.equal(await back.getAttribute('href'), '/review?search=' + claim.id);
      assert.ok(!page.url().includes('search='));
      current = second;
      await page.reload();
      await back.waitFor();
      assert.equal(await back.getAttribute('href'), '/review');
      current = first;
      const start = session();
      await page.goto(origin + '/operations?tab=Claims');
      const initial = await (await start).json();
      assert.deepEqual(Object.keys(initial).sort(), ['expiresAt', 'mode', 'role', 'workspaceKey']);
      assert.equal(initial.expiresAt, exp * 1000);
      await search.fill('first-reviewer');
      await page.getByRole('button', { name: 'Employee session' }).tap();
      await page.getByText(/Your identity provider manages/).waitFor();
      assert.equal(await page.getByLabel('Employee role').count(), 0);
      // A rejected poll can reset the session query while Chromium is reading
      // its response. Check the fresh gateway body and the workspace actually
      // used by the browser, even if Chromium discarded the first response.
      const prior = commandWorkspace(initial.role, initial.workspaceKey);
      sessions.delete(second.employeeId);
      current = second;
      const [replacement, read] = await Promise.all([
        session(),
        page.waitForResponse((r) =>
          r.url().endsWith('/api/operations') &&
          r.request().headers()['x-claims-workspace'] !== prior,
        ),
        page.clock.fastForward(16000),
      ]);
      assert.equal(replacement.status(), 200);
      const updated = sessions.get(second.employeeId);
      assert.ok(updated);
      assert.deepEqual(Object.keys(updated).sort(), Object.keys(initial).sort());
      assert.equal(updated.role, initial.role);
      assert.equal(updated.expiresAt, initial.expiresAt);
      assert.notEqual(updated.workspaceKey, initial.workspaceKey);
      assert.equal(read.request().headers()['x-claims-workspace'],
        commandWorkspace(updated.role, updated.workspaceKey));
      assert.equal(read.status(), 200);
      const stale = await page.request.get(origin + '/api/operations', {
        headers: { 'X-Claims-Workspace': prior },
      });
      assert.equal(stale.status(), 401);
      assert.deepEqual(await stale.json(), { error: 'workspace_changed' });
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
      // The search renders before its data arrives. Finish the new workspace
      // read before going offline and expiring the session.
      const restored = page.waitForResponse((r) => r.url().endsWith('/api/operations'));
      await page.getByRole('button', { name: 'Retry' }).tap();
      const operations = await restored;
      assert.equal(operations.status(), 200);
      assert.equal(await operations.finished(), null);
      await search.waitFor();
      await page.context().setOffline(true);
      await page.waitForFunction(() => !navigator.onLine);
      await page.clock.fastForward(241000);
      await page.getByText('Offline. Reconnect to verify employee access.').waitFor();
      assert.equal(await search.count(), 0);
      console.log(
        'Signed mobile sessions cleared same-role workspaces and rejected revoked and expired access.',
      );
    } finally {
      // Finish gateway reads before closing the disposable employee API.
      try {
        await browser.close();
        await web?.close();
      } finally {
        api.close();
      }
    }
  }),
);
