import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { defaults, Overview } from '@rez-claims/contracts';

// Route every API request to a browser-local fixture. Release an earlier
// response only after its page has gone away and the new access check ran.
const server = await preview({
  configFile: false, root: 'apps/web', preview: { host: '127.0.0.1', port: 0 },
});
let browser;
try {
  browser = await chromium.launch();
  const root = 'http://127.0.0.1:' + server.httpServer.address().port;
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 840 } });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.name));
    const batch = randomUUID();
    const row = {
      id: randomUUID(), batch, receipt: randomUUID(), version: 1, scenario: 'reused-control',
      at: new Date().toISOString(), reference: 'SYN-NAV', member: 'SYN-BEFORE', type: '837P',
      billed: 5000, amount: null, owner: null, escalated: false, claim: 'REJECTED',
      payment: 'NONE', remit: 'NONE', reasons: ['REUSED_CONTROL'], bank: [], returned: false, docs: [],
    };
    let role = 'sandbox';
    let status = 200;
    let hold;
    let writes = 0;
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() !== 'GET') {
        writes++;
        return route.abort();
      }
      if (path === '/api/session')
        return route.fulfill({ json: { mode: 'simulation', role: 'sandbox', expiresAt: null } });
      if (path === '/api/operator') return route.fulfill({ json: { role: 'sandbox' } });
      if (path === '/api/local-alerts') return route.fulfill({ json: { total: 0, rows: [] } });
      if (path !== '/api/operations') return route.fulfill({ json: [] });
      if (status !== 200) return route.fulfill({ status, json: {} });
      const json = Overview.parse({ role, version: 1, settings: defaults, runs: [], rows: [row] });
      if (hold) {
        const barrier = hold;
        hold = undefined;
        barrier.started.resolve();
        await barrier.release.promise;
        await route.fulfill({ json });
        barrier.finished.resolve();
        return;
      }
      await route.fulfill({ json });
    });
    await page.clock.install();
    const refresh = () => page.clock.fastForward(10500);
    const queue = page.locator('tbody');
    const dialog = page.getByRole('dialog', { name: 'Review reason' });
    await page.goto(root + '/?team=admin&stage=Intake');
    await queue.getByText('SYN-BEFORE').waitFor();
    await queue.getByRole('button', { name: /Control number reused/ }).click();
    await dialog.getByText('Control number reused').waitFor();
    row.reasons = ['EXACT_DUPLICATE'];
    await refresh();
    await dialog.getByText('Duplicate', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: 'Close' }).click();

    const delayed = {
      started: Promise.withResolvers(), release: Promise.withResolvers(), finished: Promise.withResolvers(),
    };
    hold = delayed;
    await refresh();
    await delayed.started.promise;
    const canceled = page.waitForEvent('requestfailed', (req) => req.url().endsWith('/api/operations'));
    await queue.locator('a').first().click();
    await canceled;
    assert.equal(new URL(page.url()).searchParams.get('claim'), row.id);
    status = 403;
    await page.locator('main.runs').getByRole('link', { name: 'Review queue' }).click();
    assert.equal(new URL(page.url()).searchParams.get('team'), 'admin');
    assert.equal(new URL(page.url()).searchParams.get('stage'), 'Intake');
    await page.getByText(/Could not verify queue access/).waitFor();
    delayed.release.resolve();
    await delayed.finished.promise;
    assert.equal(await queue.count(), 0);
    status = 200;
    role = 'finance';
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.getByText(/Your role changed/).waitFor();
    assert.equal(await queue.count(), 0);
    role = 'sandbox';
    row.member = 'SYN-AFTER';
    await page.getByRole('button', { name: 'Retry' }).click();
    await queue.getByText('SYN-AFTER').waitFor();
    assert.equal(await page.getByText('SYN-BEFORE').count(), 0);
    assert.equal(await dialog.count(), 0);
    await queue.getByRole('button', { name: /Duplicate/ }).click();
    await dialog.waitFor();
    status = 403;
    await refresh();
    await page.getByText(/Could not verify queue access/).waitFor();
    assert.equal(await dialog.count(), 0);
    status = 200;
    await page.getByRole('button', { name: 'Retry' }).click();
    await queue.getByText('SYN-AFTER').waitFor();
    assert.equal(await dialog.count(), 0);
    status = 503;
    await refresh();
    await page.getByText(/Refresh delayed/).waitFor();
    await queue.getByText('SYN-AFTER').waitFor();
    await queue.getByRole('button', { name: /Duplicate/ }).click();
    await dialog.waitFor();
    status = 409;
    await refresh();
    await page.getByText(/Could not verify the queue records/).waitFor();
    assert.equal(await dialog.count(), 0);
    assert.equal(await queue.count(), 0);
    status = 200;
    await page.getByRole('button', { name: 'Retry' }).click();
    await queue.getByText('SYN-AFTER').waitFor();
    assert.equal(writes, 0);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(width + 'px queue cancellation, evidence refresh, access denial and filter recovery passed.');
  }
} finally {
  await browser?.close();
  await server.close();
}
