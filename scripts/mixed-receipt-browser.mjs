import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { createApiServer, createPreview } from '@rez-claims/api';
import { checkPhonePanel } from './phone-layout.mjs';

export async function reviewMixedFiles(root, intake, original, duplicate) {
  const server = createApiServer(createPreview(root), intake);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let web, browser;
  try {
    web = await preview({
      configFile: false,
      root: 'apps/web',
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
    await page.goto(origin + '/demo/intake?receipt=' + original.id);
    await page.getByRole('dialog').getByText('3 claims · $1,250.00 billed').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    for (const receipt of [original, duplicate]) {
      await page.getByLabel('Search receipt ID').fill(receipt.id);
      await page.getByRole('button', { name: receipt.id, exact: true }).tap();
      const dialog = page.getByRole('dialog');
      await dialog.getByText('3 claims · $1,250.00 billed').waitFor();
      if (receipt.duplicateOf) await dialog.getByText(/Showing the original receipt/).waitFor();
      for (const claim of ['Claim A · 837P', 'Claim B · 837P', 'Claim C · 837I']) {
        await dialog.locator('summary').filter({ hasText: claim }).tap();
      }
      assert.equal(await dialog.getByText('Intake passed').count(), 3);
      await dialog.getByText('Line 2 · LAB').waitFor();
      await dialog.getByText('Transaction 02 · Claim segment 11').waitFor();
      assert.equal(await dialog.locator('pre').count(), 0);
      await checkPhonePanel(page, dialog);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      await page.setViewportSize({ width: 320, height: 760 });
    }
    console.log(
      'Original and duplicate mixed detail, all claims, service lines and mobile dialog passed.',
    );
  } finally {
    await browser?.close();
    await web?.close();
    server.close();
    server.closeAllConnections();
  }
}
