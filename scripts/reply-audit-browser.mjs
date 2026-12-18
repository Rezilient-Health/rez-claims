import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { createApiServer, createPreview } from '@rez-claims/api';
import { createReceiptStore } from '@rez-claims/db';
import { checkPhonePanel } from './phone-layout.mjs';

export async function checkReplyAudit({ root, url, store, id, claim, receiptId, setEvidence }) {
  const receipts = createReceiptStore(url);
  const server = createApiServer(createPreview(root), receipts, store);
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
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    const origin = 'http://127.0.0.1:' + web.httpServer.address().port;
    const trail = page.getByRole('dialog', { name: 'Claim audit trail' });
    const entry = trail.getByRole('listitem').filter({ hasText: '835 response · 999 rejected' });
    const open = async () => {
      await page.goto(origin + '/runs?batch=' + id + '&claim=' + claim.id);
      await page.getByRole('button', { name: 'Audit trail', exact: true }).click();
      await trail.getByLabel('Search claim audit trail').fill('835 response');
      await entry.waitFor();
      assert.equal(await entry.count(), 1);
    };
    const doc = claim.documents.find((d) => d.kind === '835');
    await open();
    await entry.getByText('835 and reply evidence').click();
    for (const value of [receiptId, doc.id, claim.id, doc.sha256])
      await entry.getByText(value).waitFor();
    await checkPhonePanel(page, entry);
    await setEvidence(null);
    try {
      await open();
      await entry.getByText(/Response evidence needs verification/).waitFor();
      assert.equal(await entry.locator('details').count(), 0);
      assert.ok(!(await entry.textContent()).includes(receiptId));
    } finally {
      await setEvidence(receiptId);
    }
    console.log('Verified 835 reply audit details, mobile widths and disputed receipt handling.');
  } finally {
    await browser?.close();
    await web?.close();
    server.close();
    server.closeAllConnections();
    await receipts.close();
  }
}
