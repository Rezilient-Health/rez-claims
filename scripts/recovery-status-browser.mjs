import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createApiServer } from '@rez-claims/api';
import { checkPhonePanel } from './phone-layout.mjs';

const root = 'http://127.0.0.1:' + Number(process.env.CLAIMS_DRILL_PORT ?? 4311);
const folder = await mkdtemp(join(tmpdir(), 'claims-recovery-ui-'));
const server = createApiServer(undefined, undefined, undefined, 'sandbox', undefined, folder);
const browser = await chromium.launch();
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const api = 'http://127.0.0.1:' + server.address().port + '/api/recovery-status';
  const page = await browser.newPage({
    viewport: { width: 320, height: 760 },
    isMobile: true,
    hasTouch: true,
  });
  page.setDefaultTimeout(45000);
  await page.route('**/api/recovery-status', async (route) => {
    assert.equal(route.request().method(), 'GET');
    await route.fulfill({ response: await route.fetch({ url: api }) });
  });
  const panel = page.getByRole('region', { name: 'Recovery drill' });
  const refresh = panel.getByRole('button', { name: 'Refresh result' });
  await page.goto(root + '/operations?tab=Tests');
  await panel.getByText('No completed drill recorded.').waitFor();
  const write = (data) => writeFile(join(folder, 'latest.json'), JSON.stringify(data));
  const set = async (data) => {
    await write(data);
    const response = page.waitForResponse((r) => r.url().endsWith('/api/recovery-status'));
    await refresh.tap();
    return (await response).status();
  };
  const checkedAt = new Date().toISOString();
  const success = { state: 'verified', version: 2, checkedAt };
  assert.equal(await set(success), 200);
  const payment = panel.getByText('$125.00 simulated settlement');
  await payment.waitFor();
  await checkPhonePanel(page, panel);
  const family = panel.getByText('Family history verified');
  assert.equal(await family.count(), 0);
  assert.equal(await set({ ...success, version: 3 }), 200);
  await family.waitFor();
  await panel.getByText('12 claims across 3 additional files').waitFor();
  await payment.waitFor();
  await checkPhonePanel(page, panel);
  const review = panel.getByText('Open escalation verified');
  assert.equal(await review.count(), 0);
  assert.equal(await set({ ...success, version: 4 }), 200);
  await review.waitFor();
  await family.waitFor();
  await payment.waitFor();
  await checkPhonePanel(page, panel);
  const bank = panel.getByText('Bank instructions verified');
  assert.equal(await bank.count(), 0);
  assert.equal(await set({ ...success, version: 5 }), 200);
  await bank.waitFor();
  await review.waitFor();
  await checkPhonePanel(page, panel);
  const transfers = panel.getByText('Specialist follow-up verified');
  assert.equal(await transfers.count(), 0);
  assert.equal(await set({ ...success, version: 6 }), 200);
  await transfers.waitFor();
  await panel.getByText(/duplicate finding blocked/).waitFor();
  await bank.waitFor();
  await checkPhonePanel(page, panel);
  const comparison = panel.getByText('Prior claim comparison verified');
  assert.equal(await comparison.count(), 0);
  assert.equal(await set({ ...success, version: 7 }), 200);
  await comparison.waitFor();
  await panel.getByText(/Duplicate review remains on hold/).waitFor();
  await transfers.waitFor();
  await checkPhonePanel(page, panel);
  const reassessment = panel.getByText(/Original finding and reassessment/);
  assert.equal(await reassessment.count(), 0);
  assert.equal(await set({ ...success, version: 8 }), 200);
  await reassessment.waitFor();
  const service = panel.getByText('835 service review verified');
  assert.equal(await service.count(), 0);
  await checkPhonePanel(page, panel);
  assert.equal(await set({ ...success, version: 9 }), 200);
  await service.waitFor();
  const clock = panel.getByText('Service handoff verified');
  assert.equal(await clock.count(), 0);
  assert.equal(await set({ ...success, version: 10 }), 200);
  await clock.waitFor();
  const payee = panel.getByText('Payee history verified');
  assert.equal(await payee.count(), 0);
  assert.equal(await set({ ...success, version: 11 }), 200);
  await payee.waitFor();
  const links = panel.getByText('Review history verified');
  assert.equal(await links.count(), 0);
  assert.equal(await set({ ...success, version: 12 }), 200);
  await links.waitFor();
  if(process.env.RECOVERY_SHOTS)for(const width of [1440,768,320]){
    await page.setViewportSize({width,height:820});
    await links.locator('..').screenshot({path:process.env.RECOVERY_SHOTS+width+'.png'});
  }
  await checkPhonePanel(page, panel);
  assert.equal(await set({ ...success, unexpected: 'SYN-HIDDEN' }), 503);
  await panel.getByText(/Result unavailable/).waitFor();
  assert.equal(await payee.count(), 0);
  assert.equal(await service.count(), 0);
  assert.equal(await transfers.count(), 0);
  assert.equal(await comparison.count(), 0);
  assert.equal(await bank.count(), 0);
  assert.equal(await family.count(), 0);
  assert.equal(await review.count(), 0);
  assert.equal(await payment.count(), 0);
  assert.doesNotMatch(await panel.innerText(), /SYN-HIDDEN|Restore verified/);
  assert.equal(await set({ state: 'failed', checkedAt }), 200);
  await panel.getByText('Verification failed').waitFor();
  await checkPhonePanel(page, panel);
  assert.equal(await set({ ...success, version: 1 }), 200);
  await panel.getByText(/outside this drill/).waitFor();
  assert.equal(await review.count(), 0);
  assert.equal(await payment.count(), 0);
  assert.equal(await set(success), 200);
  await payment.waitFor();
  const session = page.getByRole('button', { name: 'Employee session' });
  await session.tap();
  await page.getByRole('button', { name: 'Sign out' }).tap();
  await page.getByRole('heading', { name: 'Sign in to Operations' }).waitFor();
  assert.equal(await panel.count(), 0);
  assert.equal((await page.request.get(api)).status(), 401);
  await write({ state: 'failed', checkedAt });
  await session.tap();
  await page.getByRole('dialog').getByRole('button', { name: 'Return to sandbox' }).tap();
  await panel.getByText('Verification failed').waitFor();
  assert.equal(await review.count(), 0);
  assert.equal(await payment.count(), 0);
  console.log(
    'Recovery history: empty, verified, invalid, failed, archive-only, sign-out and re-entry checks passed on mobile.',
  );
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
  await rm(folder, { recursive: true, force: true });
}
