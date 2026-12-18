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

export async function checkPendingReply({ operators, id, claim, command, withdrawAudit, restoreAudit, mobile }) {
  const web = await preview({
    configFile: false,
    root: 'apps/web',
    preview: {
      host: '127.0.0.1', port: 0,
      proxy: { '/api': new URL(operators.endpoint).origin },
    },
  });
  let browser;
  try {
    browser = await chromium.launch();
    const origin = 'http://127.0.0.1:' + web.httpServer.address().port;
    for (const role of ['finance', 'admin']) {
      const { jwt } = await operators.issue(role);
      const compact = mobile && role === 'admin';
      const page = await browser.newPage(compact
        ? { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true }
        : { viewport: { width: 1440, height: 960 } });
      page.setDefaultTimeout(7000);
      await page.route(origin + '/api/**', (route) => route.continue({
        headers: { ...route.request().headers(), authorization: 'Bearer ' + jwt },
      }));
      const openDrawer = async () => {
        if (compact) await page.getByRole('button', { name: 'Claim actions', exact: true }).tap();
      };
      if (role === 'admin') {
        await page.goto(origin + '/operations?alerts=0&alertTeam=Operations');
        const alerts = page.locator('.operational-alerts');
        const late = alerts.getByRole('button', { name: /835 confirmation overdue/ });
        await late.waitFor();
        assert.equal(await alerts.getByText('Response overdue', { exact: true }).count(), 0);
        await checkPhonePanel(page, alerts);
        await late.click();
        const detail = page.locator('.op-detail');
        await detail.getByRole('region', { name: 'Archived 835 reply' }).waitFor();
        assert.equal(new URL(page.url()).searchParams.get('claim'), claim.id);
        await detail.getByRole('link', { name: 'Open claim', exact: true }).click();
        assert.equal(new URL(page.url()).searchParams.get('claim'), claim.id);
        await openDrawer();
      } else {
        await page.goto(origin + '/runs?batch=' + id + '&claim=' + claim.id);
      }
      const panel = page.getByRole('region', { name: 'Archived 835 reply' }).first();
      await panel.getByText('Compare reply and sent 835').click();
      for (const value of [command.receiptId, command.documentId, claim.id])
        await panel.getByText(value, { exact: false }).waitFor();
      const record = page.getByRole('button', { name: 'Record 999 rejected' });
      assert.equal(await page.getByText(/Simulate matching 999|Reject with (999|TA1)/).count(), 0);
      if (role === 'finance') {
        assert.equal(await record.count(), 0);
        await page.getByRole('button', { name: 'Run tools', exact: true }).click();
        await page.getByRole('button', { name: /Open worklist/ }).click();
        const work = page.locator('.worklist');
        await work.getByLabel('Needs attention').selectOption('CONFIRM_835_REPLY');
        await work.getByText('1 matching items · Oldest first').waitFor();
        await work.getByRole('button', { name: /Confirm 835 reply/ }).waitFor();
        const register = page.locator('.payment-register');
        await register.locator('summary').click();
        await register.getByLabel('Payment view').selectOption({ label: '835 reply to confirm' });
        await register.locator('tbody tr').filter({ hasText: claim.id }).waitFor();
        assert.equal(await register.locator('tbody tr').count(), 1);
        await page.goto(origin + '/operations?tab=Payments&run=' + id);
        await page.getByText(/Operations · Confirm archived 835 reply/).first().waitFor();
        await page.goto(origin + '/operations?tab=Reports');
        const outcomes = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Review outcomes' }) });
        await outcomes.getByText('835 replies to confirm', { exact: false }).waitFor();
        const count = (label) => outcomes.locator('.op-line').filter({ hasText: label }).locator('strong').innerText();
        assert.equal(await count('835 replies to confirm'), '1');
        assert.equal(await count('835 acknowledged'), '0');
        await checkPhonePanel(page, outcomes);
        const csv = await operators.request(jwt, undefined, 'daily-report.csv?source=local');
        assert.equal(csv.status, 200);
        const text = await csv.text();
        assert.match(text, /acknowledged,repliesToConfirm/);
        assert.match(text, /,0,1(\r?\n|$)/);
        assert.ok(!text.includes(command.receiptId));
      } else {
        await record.waitFor();
        await checkPhonePanel(page, panel);
        // Interrupt the first POST after confirmation so background polling
        // cannot clear the pending action before the stale request is sent.
        let interrupt = true;
        await page.route(origin + '/api/local-runs', async (route) => {
          if (interrupt && route.request().method() === 'POST') {
            interrupt = false;
            await withdrawAudit();
          }
          await route.fallback();
        });
        for (const status of [409, 200]) {
          page.once('dialog', (dialog) => dialog.accept());
          const posted = page.waitForResponse((res) =>
            res.url().endsWith('/api/local-runs') && res.request().method() === 'POST');
          await record.click();
          const result = await posted;
          assert.deepEqual(result.request().postDataJSON(), command);
          assert.equal(result.status(), status);
          await record.waitFor({ state: 'detached' });
          if (status === 409) {
            await page.getByText('835 response · Verification required').first().waitFor();
            assert.equal(await page.getByText(/Simulate matching 999|Reject with (999|TA1)/).count(), 0);
            await restoreAudit();
            await page.reload();
            await openDrawer();
            await record.waitFor();
          }
        }
      }
      await page.close();
    }
    console.log('Verified pending reply evidence, Finance handoff and administrator action.');
  } finally {
    await browser?.close();
    await web.close();
  }
}
