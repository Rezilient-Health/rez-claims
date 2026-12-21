import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { createApiServer, createPreview } from '@rez-claims/api';
import { checkResizing, checkPhonePanel } from './phone-layout.mjs';

export async function withControlBrowser(root, intake, visit, local, outDir = 'dist', managed) {
  const server = createApiServer(createPreview(root), intake, local, managed?.access, undefined, undefined, undefined, managed?.schedule, managed?.monitor);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let web, browser;
  try {
    web = await preview({
      configFile: false,
      root: 'apps/web',
      build: { outDir },
      preview: {
        host: '127.0.0.1',
        port: 0,
        proxy: { '/api': 'http://127.0.0.1:' + server.address().port },
      },
    });
    browser = await chromium.launch();
    const page = await browser.newPage({ hasTouch: true });
    page.setDefaultTimeout(6000);
    const origin = 'http://127.0.0.1:' + web.httpServer.address().port;
    await visit(page, origin);
  } finally {
    await browser?.close();
    await web?.close();
    server.close();
    server.closeAllConnections();
  }
}

export async function reviewControls(root, intake, winner, rejected, repeat, first, guided = false) {
  await withControlBrowser(root, intake, async (page, origin) => {
    const dialog = page.getByRole('dialog');
    const button = (name) => page.getByRole('button', { name });
    const requests = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/intake/')) requests.push(r.url());
    });
    {
      const path = '/operations/intake';
      await page.goto(origin + path);
      await button(/Control conflicts/).tap();
      await button(rejected).waitFor();
      assert.equal(await page.locator('.receipt-id').count(), 1);
      await checkResizing(page, page.locator('.intake'));
      await checkPhonePanel(page, page.locator('.intake'));
      await page.setViewportSize({ width: 320, height: 760 });
      const guide = page.locator('.control-comparison');
      if (guided) {
        await guide.getByText('Compare test submissions · 4 of 4 received').tap();
        await guide.getByText('TA1 · Interchange rejected').waitFor();
        await guide.getByText('SECOND → CHANGE').waitFor();
        await guide.getByText('000800001', { exact: true }).waitFor();
        await checkPhonePanel(page, guide);
        await checkResizing(page, guide);
        await guide.getByRole('button', { name: 'Inspect linked original' }).tap();
        await dialog.getByText('999 · File structure passed').waitFor();
        await dialog.getByText(/277CA waits/).waitFor();
        await dialog.getByText('Control number registered', { exact: true }).waitFor();
        assert.equal(await dialog.locator('time').count(), 2);
        await dialog.locator('code').getByText(winner).waitFor();
        await page.keyboard.press('Escape');
        await button(/New control/).tap();
        await guide.getByText('000800001 → 000800002').waitFor();
        await guide.getByText('999 · File structure passed').waitFor();
        await guide.getByText('SECOND → FOURTH').waitFor();
        await button(/Same content/).tap();
        await guide.getByText('No new response').waitFor();
        await guide.getByText(/archived bytes match/).waitFor();
        await guide.getByRole('button', { name: 'Inspect receipt' }).tap();
        await dialog.locator('code').getByText(repeat).waitFor();
        await dialog.getByText(/Identical test file/).waitFor();
        await dialog.getByText('Duplicate linked to original').waitFor();
        assert.equal(await dialog.locator('time').count(), 1);
        await page.keyboard.press('Escape');
        await button(/First file/).tap();
        await guide.getByText(/registered the control number/).waitFor();
        await guide.locator('summary').tap();
      } else {
        assert.equal(await guide.count(), 0);
      }
      await button(rejected).tap();
      if (guided) {
        await dialog.getByText('TA1 · Interchange rejected').waitFor();
        const audit = dialog.getByRole('region', { name: 'Receipt audit trail' });
        await audit.getByText('Control number reuse detected').waitFor();
        assert.equal(await audit.getByText('Automation').count(), 2);
        assert.equal(await audit.locator('time[datetime]').count(), 2);
      }
      else assert.equal(await dialog.locator('.intake-preview').count(), 0);
      await dialog.getByText('Content differs').waitFor();
      await dialog.getByText(winner).waitFor();
      await checkResizing(page, dialog);
      await checkPhonePanel(page, dialog);
      await button('Open original receipt').tap();
      await dialog.getByText('Original interchange registered').waitFor();
      await dialog.getByText(winner).waitFor();
      assert.equal(new URL(page.url()).pathname, path);
      await page.keyboard.press('Escape');
      await button(/Duplicates/).tap();
      await button(repeat).tap();
      await button('Open original receipt').tap();
      await dialog.locator('code').getByText(first).waitFor();
      await page.keyboard.press('Escape');
      await page.setViewportSize({ width: 1280, height: 900 });
    }
    if (guided) assert.deepEqual(requests, []);
    assert.ok(requests.every((url) => url === origin + '/api/intake/' + repeat));
    const data = await (await page.request.get(origin + '/api/intake')).json();
    assert.deepEqual(data.receipts.find((r) => r.id === rejected).testControl, { conflictWith: winner });
    assert.doesNotMatch(JSON.stringify(data), /sha256|scope_hash|archive_ref|000000001|CLM\*/);
    console.log('Operations control comparison, duplicate links and mobile layout passed.');
  });
}
