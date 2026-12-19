import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { checkPhonePanel, checkResizing } from './phone-layout.mjs';

await browserSandbox(lab => stage(lab, 1, async ({ store, rows: [original], ids: [batch] }) => {
  const { id, receipt, personId, version } = original;
  const { db } = lab;
  const receipts = createReceiptStore(lab.url);
  const run = async () => (await store.list(undefined, batch, true))[0];
  const get = async () => (await run()).claims.find(c => c.id === id);
  const other = (await run()).claims.find(c => c.personId && c.personId !== personId);
  const { rows: [{ canonical }] } = await db.query('SELECT canonical FROM local_claims WHERE id=$1', [id]);
  const change = (person, input = canonical) =>
    db.query('UPDATE local_claims SET person_id=$2,canonical=$3 WHERE id=$1', [id, person, input]);
  const approve = () => store.command({ id, version, action: 'approve' }, 'reviewer');
  const work = () => store.worklist({ kind: 'PATIENT_LINK_MISMATCH' });
  async function verify(...problems) {
    const current = await get();
    assert.deepEqual(current.patientLinkProblems, problems);
    assert.ok(current.referenceIssues.includes('PATIENT_LINK_MISMATCH'));
    assert.equal(current.personId, null);
    assert.equal(current.coverageLabel, undefined);
    assert.equal(current.version, version);
    assert.deepEqual(current.events, original.events);
    assert.doesNotMatch(JSON.stringify(current), /SYN-INVALID|memberId|payerId/);
    assert.equal((await work()).items[0].claim, id);
    await assert.rejects(approve, /INVALID_REMITTANCE_IDENTITY/);
  }
  try {
    await change(null);
    await verify('MISSING_LINK');
    await change(other.personId);
    await verify('REGISTRY');
    await change(personId, { ...canonical, memberId: 'SYN-INVALID' });
    await verify('MEMBER');
    await change(personId, { ...canonical, payerId: 'SYN-INVALID' });
    await verify('PAYER');
    await change(personId, { ...canonical, source: { ...canonical.source, receiptId: randomUUID() } });
    await verify('RECEIPT');
    await change(personId, { ...canonical, source: { ...canonical.source, sha256: '0'.repeat(64) } });
    await verify('ARCHIVE');
    await change(personId);
    const duplicate = otherReceipt =>
      db.query('UPDATE inbound_files SET duplicate_of=$2 WHERE receipt_id=$1', [receipt, otherReceipt]);
    await duplicate(other.receipt);
    await verify('DUPLICATE_RECEIPT');
    await duplicate(null);
    await change(other.personId, { ...canonical, payerId: 'SYN-INVALID' });
    await verify('REGISTRY', 'PAYER');
    await withControlBrowser(lab.root, receipts, async (page, origin) => {
      const url = origin + '/runs?batch=' + batch + '&claim=' + id;
      await page.setViewportSize({ width: 1440, height: 960 });
      await page.goto(url);
      const card = page.locator('[data-evidence="identity"]');
      await card.getByText('Registry link differs +1').waitFor();
      await card.locator('summary').click();
      const findings = card.getByRole('region', { name: 'Patient link verification' });
      await findings.getByText('Registry link differs', { exact: true }).waitFor();
      await findings.getByText('Payer ID differs', { exact: true }).waitFor();
      assert.equal(await findings.locator('.patient-link-check').count(), 2);
      const text = await card.innerText();
      assert.ok(!text.includes(other.personId) && !text.includes(personId));
      assert.doesNotMatch(text, /SYN-INVALID|Claims patient ID/);
      await checkPhonePanel(page, card);
      await checkResizing(page, card);
      const toggle = page.getByRole('switch', { name: 'Show AI investigation guidance' });
      const actions = page.getByRole('region', { name: 'Claim actions' });
      for (const on of [true, false]) {
        if ((await toggle.getAttribute('aria-checked')) !== String(on)) await toggle.click();
        await actions.getByText(/Operations · Registry link differs/).first().waitFor();
        assert.equal(await actions.getByRole('button', { name: 'Approve as priced' }).count(), 0);
      }
      await change(personId);
      await page.reload();
      await card.locator('summary').click();
      await card.getByText('Claims patient ID · ' + personId).waitFor();
      assert.equal(await findings.count(), 0);
    }, store);
    assert.equal((await work()).total, 0);
    assert.equal((await get()).patientLinkProblems, undefined);
    assert.equal((await get()).version, version);
    await approve();
    console.log('Seven patient link faults, combined holds, manual and assisted guidance and verified recovery passed.');
  } finally {
    await receipts.close();
  }
}));
