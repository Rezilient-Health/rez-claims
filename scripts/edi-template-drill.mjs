import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createLocalClaims, createReceiptStore } from '@rez-claims/db';
import { wakeMedDraft } from '@rez-claims/contracts';
import { browserSandbox } from './lab-db.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { checkPhonePanel, checkResizing } from './phone-layout.mjs';

await browserSandbox(async ({ url, root, db }) => {
  const local = createLocalClaims(url);
  const receipts = createReceiptStore(url);
  try {
    const before = (await local.overview()).settings;
    await withControlBrowser(root, receipts, async (page, origin) => {
      page.setDefaultTimeout(10000);
      const api = origin + '/api/edi-drafts';
      const headers = { 'x-synthetic-run': '1', 'content-type': 'application/json' };
      const post = (profile, base = 0) => page.request.post(api, { headers, data: { profile, base } });
      assert.equal((await post({ ...wakeMedDraft(), password: 'ignored' })).status(), 400);
      assert.equal((await post({ ...wakeMedDraft(), partnerIsa: 'a'.repeat(16) })).status(), 400);
      assert.equal((await post({ ...wakeMedDraft(), routeAlias: '../test' })).status(), 400);
      assert.equal((await post({ ...wakeMedDraft(), institutional: false, professional: false, remittance: false })).status(), 400);
      assert.equal((await post({ ...wakeMedDraft(), guides: { ...wakeMedDraft().guides, '835': 'unknown' } })).status(), 400);
      await page.goto(origin + '/operations?tab=Settings');
      const panel = page.getByRole('region', { name: 'EDI templates' });
      const click = (name) => panel.getByRole('button', { name, exact: true }).click();
      const field = (name) => panel.getByLabel(name, { exact: true });
      await click('Review template');
      assert.equal(await field('Trading partner').inputValue(), 'FinThrive');
      assert.equal(await field('Employer group').inputValue(), 'WakeMed');
      for (const section of ['Transactions', 'Identifiers', 'Responses', 'Delivery']) {
        await click(section);
        await checkResizing(page, panel);
        await checkPhonePanel(page, panel);
      }
      await page.setViewportSize({ width: 320, height: 770 });
      await field('Route alias').fill('SYN-LAB');
      await click('Identifiers');
      await field('Partner ISA qualifier').fill('ZZ');
      await field('Partner interchange ID').fill('SYN-LAB');
      await click('Responses');
      await field('TA1 · Interchange').selectOption('On error');
      await click('Save draft');
      await panel.getByText(/Saved draft v1/).waitFor();
      await field('Response window (minutes)').fill('60');
      await click('Save draft');
      await panel.getByText(/Saved draft v2/).waitFor();
      await field('Version history').selectOption('1');
      await panel.getByText(/Earlier draft/).waitFor();
      await click('Restore as draft');
      await click('Save draft');
      await panel.getByText(/Saved draft v3/).waitFor();
      const download = page.waitForEvent('download');
      await click('Download guide');
      const guide = await readFile(await (await download).path(), 'utf8');
      assert.match(guide, /Draft v3/);
      assert.match(guide, /005010X223A2/);
      assert.match(guide, /TA1 · Interchange — On error/);
      await click('Copy template');
      await click('Identifiers');
      assert.equal(await field('Partner interchange ID').inputValue(), '');
      await field('Trading partner').fill('New Exchange');
      await field('Employer group').fill('Group B');
      await field('Environment').selectOption('Production');
      await click('Delivery');
      assert.equal(await field('Route alias').inputValue(), '');
      await click('Save draft');
      await panel.getByText(/Saved draft v1/).waitFor();
      await page.reload();
      await click('Review template');
      assert.equal(await field('Version history').inputValue(), '3');
      await field('Partner template').selectOption('new exchange|group b|production');
      assert.equal(await field('Environment').inputValue(), 'Production');
      const saved = (await local.ediVersions()).find((v) => v.profile.partner === 'New Exchange');
      assert.deepEqual(await Promise.all(['SFTP', 'HTTPS'].map(async (transport) =>
        (await post({ ...saved.profile, transport }, 1)).status())).then((s) => s.sort()), [200, 409]);
      await click('Delivery');
      await field('Route alias').fill('SYN-STALE');
      await click('Save draft');
      await panel.getByText(/Another version was saved/).waitFor();
      assert.equal(await field('Route alias').inputValue(), 'SYN-STALE');
      await page.request.post(origin + '/api/session', { headers: { ...headers, 'x-synthetic-operator': 'reviewer' } });
      assert.equal((await page.request.get(api)).status(), 403);
      assert.equal((await post(wakeMedDraft())).status(), 403);
      await page.reload();
      await page.getByText(/Environment and partner profile/).waitFor();
      assert.equal(await panel.count(), 0);
    }, local);
    assert.deepEqual((await local.overview()).settings, before);
    assert.equal((await db.query("SELECT 1 FROM audit_events WHERE action = 'EDI_DRAFT_SAVED'")).rowCount, 5);
    assert.equal((await db.query('SELECT 1 FROM edi_drafts')).rowCount, 5);
    console.log('Partner draft creation, mobile, download, restore, copy, role denial, stale saves and isolated settings passed.');
  } finally {
    await Promise.all([local.close(), receipts.close()]);
  }
});
