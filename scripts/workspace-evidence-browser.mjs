import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { createReceiptStore } from '@rez-claims/db';
import { createApiServer } from '@rez-claims/api';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

await browserSandbox((lab) =>
  stage(lab, 1, async ({ store, ids: [batch], rows: [claim] }) => {
    const intake = createReceiptStore(lab.url);
    const api = createApiServer(undefined, intake, store);
    const browser = await chromium.launch();
    let web;
    try {
      await store.command({ action: 'approve', id: claim.id, version: claim.version }, 'reviewer');
      api.listen(0, '127.0.0.1');
      await once(api, 'listening');
      web = await preview({
        configFile: false,
        root: 'apps/web',
        preview: {
          host: '127.0.0.1',
          port: 0,
          strictPort: true,
          proxy: { '/api': 'http://127.0.0.1:' + api.address().port },
        },
      });
      const root = 'http://127.0.0.1:' + web.httpServer.address().port;
      const page = await browser.newPage({
        viewport: { width: 320, height: 760 },
        isMobile: true,
        hasTouch: true,
      });
      page.setDefaultTimeout(8000);
      const signIn = async (role) => {
        const response = await page.request.post(root + '/api/session', {
          headers: { 'x-synthetic-operator': role, 'x-synthetic-run': '1' },
        });
        assert.equal(response.status(), 200);
      };
      const held = async (pattern, role, trigger) => {
        // Let the API finish under the original role, then replace the session
        // without a cross-tab notification before delivering the valid bytes.
        const response = Promise.withResolvers();
        await page.route(
          pattern,
          async (route) => {
            try {
              const file = await route.fetch();
              assert.equal(file.status(), 200);
              assert.match(route.request().headers()['x-claims-workspace'], /^admin:/);
              await signIn(role);
              await route.fulfill({ response: file });
              response.resolve();
            } catch (error) {
              response.reject(error);
              await route.abort();
            }
          },
          { times: 1 },
        );
        await trigger();
        await response.promise;
        await page.getByText(/Access changed. Open the record again/).waitFor();
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          true,
        );
      };
      const failConfirmation = (path) =>
        page.route(
          path,
          async (route) => {
            const file = await route.fetch();
            assert.equal(file.status(), 200);
            await page.route(
              '**/api/session',
              (check) => check.fulfill({ status: 503, json: { error: 'unavailable' } }),
              { times: 1 },
            );
            await route.fulfill({ response: file });
          },
          { times: 1 },
        );
      const button = (name) => page.getByRole('button', { name, exact: true });
      await signIn('admin');
      await page.goto(root + '/demo/intake');
      const open = () => page.getByText(claim.receipt, { exact: true }).tap();
      await held('**/api/intake/' + claim.receipt, 'admin', open);
      await page.locator('.received-file').waitFor({ state: 'detached' });
      assert.equal(await page.getByText(claim.id, { exact: true }).count(), 0);
      await button('Dismiss').tap();
      await failConfirmation('**/api/intake/' + claim.receipt);
      await open();
      await page.getByText(/Could not verify this file/).waitFor();
      assert.equal(await button('File text').count(), 0);
      assert.equal(await page.getByText(claim.id, { exact: true }).count(), 0);
      await button('Retry').tap();
      await page.locator('.received-file').getByText(claim.id, { exact: true }).waitFor();
      await button('File text').tap();
      await page.locator('.received-file pre').waitFor();
      await button('Close').tap();

      const downloads = [];
      page.on('download', (item) => downloads.push(item.suggestedFilename()));
      await page.goto(root + '/runs?batch=' + batch);
      const showRegister = async () => {
        await button('Run tools').tap();
        await page.locator('.payment-register summary').tap();
      };
      await showRegister();
      const download = () => button('Export full register · cents').tap();
      await held('**/api/payment-register.csv?*', 'finance', download);
      await page.locator('.employee-trigger').getByText('Finance').waitFor();
      assert.deepEqual(downloads, []);
      await button('Dismiss').tap();
      await showRegister();
      await failConfirmation('**/api/payment-register.csv?*');
      await download();
      await page.getByText(/Download interrupted/).waitFor();
      assert.deepEqual(downloads, []);
      await Promise.all([page.waitForEvent('download'), download()]);
      assert.deepEqual(downloads, ['synthetic-payments-' + batch + '.csv']);
      console.log(
        'Mobile file and payment handoffs withheld stale bytes and allowed fresh requests.',
      );
    } finally {
      await browser.close();
      await web?.close();
      api.close();
      api.closeAllConnections();
      await intake.close();
    }
  }),
);
