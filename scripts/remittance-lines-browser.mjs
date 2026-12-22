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
      c => {
        // Even identical approval and 835 amounts cannot authorize a zero service.
        const summary = file(c).summary;
        for (const lines of [c.review.lines, summary.lines]) {
          lines[0].paid = 0;
          lines[0].adjustment = lines[0].billed;
        }
        summary.amount = c.review.total = summary.lines[1].paid;
        assert.ok(summary.amount > 0);
      },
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
      for (const extra of [{ trace: randomUUID() }, { claim: 'OTHER' },
        { documentId: randomUUID() }, { lines: invalid.lines.slice(1) }]) {
        await replace({ ...invalid, ...extra });
        const ambiguous = find(await read());
        assert.equal(file(ambiguous).summary, null);
        assert.deepEqual(ambiguous.serviceFindings, []);
      }
      const changed = structuredClone(payload);
      Object.assign(changed.lines[1], {
        code: 'UNTRUSTED-LABEL', units: '9', serviceDate: '2000-01-01',
        modifiers: ['UNTRUSTED-MODIFIER'], billed: 6000, rate: 7500,
      });
      await replace(changed);
      const disputed = find(await read());
      assert.deepEqual(disputed.serviceFindings, [
        { position: 2, checks: ['SERVICE', 'UNITS', 'DATE', 'MODIFIERS', 'BILLED', 'PRICING'] },
      ]);
      assert.ok(!JSON.stringify(disputed).includes('UNTRUSTED'));
      changed.lines[1] = null;
      await replace(changed);
      assert.deepEqual(find(await read()).serviceFindings, [{ position: 2, checks: ['FORMAT'] }]);
      await replace(invalid);
      const held = find(await read());
      assert.equal(file(held).summary, null);
      assert.equal(held.responseProblem, 'CONTENTS');
      assert.deepEqual(held.serviceFindings, [1, 2].map(position => ({
        position, checks: ['ADJUSTMENT', 'PAYMENT'],
      })));
      await page.goto(focus);
      await page.getByText('835 contents could not be verified', { exact: true }).waitFor();
      assert.equal(await comparison.count(), 0);
      const panel = page.getByRole('region', { name: 'Service discrepancies' });
      assert.deepEqual(await panel.locator('dt').allTextContents(), ['Line 1', 'Line 2']);
      assert.deepEqual(await panel.locator('dd').allTextContents(),
        ['Adjustment · Payment', 'Adjustment · Payment']);
      assert.ok(!(await panel.innerText()).includes('$'));
      await checkPhonePanel(page, panel);
      await checkResizing(page, panel);
      await panel.getByRole('link', { name: 'Review source 837' }).click();
      assert.equal(new URL(page.url()).pathname, '/operations/intake');
      await page.getByRole('dialog').getByText(id, { exact: true }).waitFor();
      async function assertWork(state) {
        const row = (await store.overview()).rows.find(c => c.id === id);
        assert.equal(row.serviceWork, state);
        assert.equal(row.serviceReviewKey, undefined);
        assert.equal(row.serviceFindings, undefined);
        const all = await store.worklist({ kind: 'REMITTANCE_MISMATCH' });
        assert.equal(all.total, state ? 1 : 0);
        if (state) {
          const filtered = await store.worklist({ kind: state });
          assert.equal(filtered.total, 1);
          assert.equal(filtered.items[0].claim, id);
          assert.deepEqual(filtered.items[0].flags.filter(flag => flag.startsWith('SERVICE_')), [state]);
        }
      }
      await assertWork('SERVICE_REVIEW_REQUIRED');
      const queue = origin + '/?team=admin&search=' + id;
      await page.goto(queue);
      await page.getByText('Operations · Review 835 services', { exact: true }).waitFor();
      await page.getByRole('link', { name: 'Open service review' }).click();
      await page.getByRole('button', { name: 'Record correction needed' }).waitFor();
      await page.getByRole('button', { name: 'Back to review queue' }).click();
      await page.getByText('Operations · Review 835 services', { exact: true }).waitFor();
      const command = {
        action: 'review_services', id, version: held.version, confirmed: true, evidenceKey: held.serviceReviewKey,
      };
      for (const role of ['observer', 'pricing', 'benefits', 'finance', 'reviewer'])
        await api.denied(role, command, 'operations');
      await api.revokeDuringSubmission('admin', command, 'operations');
      await assert.rejects(api.run('admin', { ...command, confirmed: false }, 'operations'), /invalid_request/);
      await assert.rejects(api.run('admin', { ...command, version: held.version - 1 }, 'operations'), /operation_conflict/);
      await replace(changed);
      await assert.rejects(api.run('admin', command, 'operations'), /operation_conflict/);
      await replace(invalid);
      await page.goto(focus);
      await page.getByRole('link', { name: 'Operations service review' }).click();
      const task = page.getByRole('region', { name: 'Operations service review' });
      const record = task.getByRole('button', { name: 'Record correction needed' });
      await record.waitFor();
      assert.ok(await record.isDisabled());
      await checkPhonePanel(page, task);
      await task.getByRole('checkbox').check();
      await record.click();
      await task.getByText('Operations · Correction pending').waitFor();
      assert.equal(await record.count(), 0);
      const reviewed = find(await read());
      assert.equal(reviewed.serviceReviews.length, 1);
      assert.equal(reviewed.serviceReviews[0].current, true);
      assert.deepEqual(reviewed.serviceReviews[0].findings, held.serviceFindings);
      assert.deepEqual(reviewed.events, held.events);
      assert.deepEqual(reviewed.documents, held.documents);
      assert.equal(reviewed.version, held.version);
      assert.equal(reviewed.responseProblem, 'CONTENTS');
      await task.getByRole('button', { name: 'Audit trail' }).click();
      const trail = page.getByRole('dialog', { name: 'Claim audit trail' });
      await trail.getByText('835 service correction needed').waitFor();
      await trail.getByText('Reviewed services').click();
      await trail.getByText('Line 2 · Adjustment · Payment').waitFor();
      await page.keyboard.press('Escape');
      await assert.rejects(api.run('admin', command, 'operations'), /operation_conflict/);
      await assertWork('SERVICE_CORRECTION_PENDING');
      await page.goto(queue);
      await page.getByText('Operations · 835 correction pending', { exact: true }).waitFor();
      await page.goto(origin + '/runs');
      await page.getByRole('button', { name: 'Run tools', exact: true }).click();
      await page.getByRole('button', { name: /Open worklist/ }).click();
      await page.getByLabel('Needs attention').selectOption('SERVICE_REVIEW_REQUIRED');
      await page.getByText('No items on this page.').waitFor();
      await page.getByLabel('Needs attention').selectOption('SERVICE_CORRECTION_PENDING');
      const card = page.locator('.work-item').filter({ hasText: '835 correction pending' });
      await card.waitFor();
      await checkPhonePanel(page, card);
      await card.click();
      await task.getByText('Operations · Correction pending').waitFor();
      const other = structuredClone(invalid);
      alter(other);
      await replace(other);
      await assertWork('SERVICE_REVIEW_REQUIRED');
      const next = find(await read());
      assert.equal(next.serviceReviews[0].current, false);
      assert.notEqual(next.serviceReviewKey, held.serviceReviewKey);
      const updated = { ...command, evidenceKey: next.serviceReviewKey };
      const results = await Promise.allSettled([api.run('admin', updated, 'operations'),
        api.run('admin', updated, 'operations')]);
      assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
      const audit = await lab.db.query(
        "SELECT employee_role,employee_id FROM audit_events WHERE entity_id=$1 AND action='SERVICE_CORRECTION_NEEDED'", [id]);
      assert.equal(audit.rowCount, 2);
      assert.equal(audit.rows.filter(r => r.employee_role === 'admin' && r.employee_id).length, 1);
      await assert.rejects(lab.db.query('DELETE FROM local_service_reviews WHERE claim_id=$1', [id]), /immutable/);
      const eventId = reviewed.serviceReviews[0].eventId;
      const actor = name => lab.db.query('UPDATE audit_events SET actor=$1 WHERE id=$2', [name, eventId]);
      await actor('unverified');
      await assertWork('SERVICE_AUDIT_REQUIRED');
      assert.equal(find(await read()).serviceReviewIssue, true);
      await replace(payload);
      await assertWork('SERVICE_AUDIT_REQUIRED');
      await page.goto(queue);
      await page.getByText('Operations · Verify 835 review history', { exact: true }).waitFor();
      await page.getByRole('link', { name: 'Open service review' }).click();
      await task.getByRole('alert').filter({ hasText: 'Recording another review is paused' }).waitFor();
      assert.equal(await record.count(), 0);
      await checkPhonePanel(page, task);
      await task.getByRole('button', { name: 'Audit trail' }).click();
      await trail.getByText('835 service review history could not be verified.').waitFor();
      await page.keyboard.press('Escape');
      await actor('simulated operations');
      await assertWork(undefined);
      assert.equal(find(await read()).serviceReviews.filter(r => r.current).length, 0);
      await page.goto(focus);
      await comparison.locator('summary').click();
      await comparison.getByText(/Bank settlement recorded/).waitFor();
      assert.equal(await panel.count(), 0);
      assert.ok(remittanceLinesAgree(find(await read())));
    }, store);
    console.log('Multi-line totals, original receipt, browser mismatch, withheld 835 and recovery passed.');
  } finally {
    api.close();
    await receipts.close();
  }
}, 'INITIATION'));
