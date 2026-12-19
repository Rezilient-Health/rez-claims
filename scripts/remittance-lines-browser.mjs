import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { paymentRegister, remittanceLinesAgree } from '@rez-claims/contracts';
import { createReceiptStore } from '@rez-claims/db';
import { stage } from './contention.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { browserSandbox } from './lab-db.mjs';
import { operatorLab } from './operator-lab.mjs';
import { checkPhonePanel, checkResizing } from './phone-layout.mjs';

await browserSandbox(lab => stage(lab, 1, async ({ store, worker, ids: [batch] }) => {
  const api = await operatorLab(store);
  const receipts = createReceiptStore(lab.url);
  const find = run => run.claims.find(c => c.scenario === 'multi-line');
  const read = async () => (await store.list(undefined, batch))[0];
  const file = c => c.documents.find(d => d.kind === '835');
  try {
    const { id } = find(await read());
    for (const action of ['approve', 'reserve', 'initiate']) {
      await api.run(action === 'approve' ? 'reviewer' : 'finance', {
        id, action, version: find(await read()).version,
      });
    }
    await worker.tick();
    const original = find(await read());
    assert.ok(remittanceLinesAgree(original));
    const doc = file(original);
    const alter = payload => {
      // Keep both the total and each line's arithmetic in balance.
      payload.lines[0].paid++;
      payload.lines[0].adjustment--;
      payload.lines[1].paid--;
      payload.lines[1].adjustment++;
    };
    for (const change of [
      c => alter(file(c).summary),
      c => file(c).summary.lines.reverse(),
      c => c.submission.lines[1].lineNo = 1,
      c => c.review.lines[1].hold = 'HOLD',
      c => file(c).summary.lines.pop(),
    ]) {
      const run = await read();
      change(find(run));
      assert.equal(remittanceLinesAgree(find(run)), false);
      assert.match(paymentRegister(run).rows.find(r => r.trace === id).issues, /Remittance mismatch/);
    }
    await withControlBrowser(lab.root, receipts, async (page, origin) => {
      const focus = origin + '/operations?tab=Payments&run=' + batch + '&claim=' + id;
      const local = origin + '/runs?batch=' + batch + '&claim=' + id;
      const comparison = page.locator('.claim-payment .remittance-lines');
      await page.goto(focus);
      await comparison.locator('summary').click();
      await comparison.getByText(/Bank settlement is pending/).waitFor();
      assert.deepEqual(await comparison.locator('h3').allTextContents(),
        ['Claim totals · 2 services', 'Line 1 · VISIT × 1', 'Line 2 · LAB × 1']);
      assert.deepEqual(await comparison.locator('dd').allTextContents(), [
        '$350.00', '$200.00', '$150.00', '$150.00',
        '$300.00', '$300.00', '$175.00', '$175.00', '$125.00', '$125.00',
        '$50.00', '$50.00', '$25.00', '$25.00', '$25.00', '$25.00',
      ]);
      await checkPhonePanel(page, comparison);
      await checkResizing(page, comparison);
      const openFiles = async () => {
        await page.goto(local);
        await page.locator('summary').filter({ hasText: 'Files and history' }).first().click();
      };
      await openFiles();
      await page.locator('summary').filter({ hasText: 'Review 835' }).first().click();
      const match = page.getByRole('region', { name: 'Claim and remittance match' });
      await checkPhonePanel(page, match);
      const compare = match.getByRole('link', { name: 'Compare service payments' });
      assert.equal(await compare.evaluate(link => link.href), focus);
      await match.getByRole('link', { name: 'Open original 837' }).click();
      assert.equal(new URL(page.url()).pathname, '/operations/intake');
      await page.getByRole('dialog').getByText(id, { exact: true }).waitFor();

      const path = '**/api/local-runs*';
      await page.route(path, async route => {
        const response = await route.fetch();
        const runs = await response.json();
        alter(file(find(runs.find(r => r.id === batch))).summary);
        await route.fulfill({ response, json: runs });
      });
      await openFiles();
      await page.getByText(/835 service details do not match/).waitFor();
      assert.equal(await page.locator('.remit-identity').count(), 0);
      await page.goto(focus);
      await page.getByRole('heading', { name: 'Payment unavailable' }).waitFor();
      assert.equal(await comparison.count(), 0);
      await page.unroute(path);

      await api.run('finance', {
        action: 'settle', id, version: find(await read()).version,
        bankReference: randomUUID(), confirmedCents: 15000,
      });
      const replace = payload => lab.db.query(
        'UPDATE local_documents SET payload=$1::jsonb WHERE id=$2', [JSON.stringify(payload), doc.id],
      );
      const { rows: [{ payload }] } = await lab.db.query(
        'SELECT payload FROM local_documents WHERE id=$1', [doc.id],
      );
      const invalid = structuredClone(payload);
      alter(invalid);
      await replace(invalid);
      const held = find(await read());
      assert.equal(file(held).summary, null);
      assert.equal(held.responseProblem, 'CONTENTS');
      await page.goto(focus);
      await page.getByText('835 contents could not be verified', { exact: true }).waitFor();
      assert.equal(await comparison.count(), 0);
      await replace(payload);
      await page.reload();
      await comparison.locator('summary').click();
      await comparison.getByText(/Bank settlement recorded/).waitFor();
      assert.ok(remittanceLinesAgree(find(await read())));
    }, store);
    console.log('Multi-line totals, original receipt, browser mismatch, withheld 835 and recovery passed.');
  } finally {
    api.close();
    await receipts.close();
  }
}, 'INITIATION'));
