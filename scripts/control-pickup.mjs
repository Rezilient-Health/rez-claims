import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { controlExamples, createReceiptStore } from '@rez-claims/db';
import { InboundReceiptPoller } from '@rez-claims/domain';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';

import { localRuns } from '../apps/worker/dist/localRuns.js';
import { browserSandbox } from './lab-db.mjs';

await browserSandbox(async ({ url, db, root }) => {
  const files = await LocalFolderExchangeAdapter.create(root);
  const receipts = createReceiptStore(url);
  const poller = new InboundReceiptPoller(files, receipts);
  const samples = controlExamples();
  const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const pickup = async (drops) => {
    for (const { key, bytes } of drops) await files.publishFixture(key, bytes);
    const now = Date.now();
    assert.equal((await poller.poll(now)).recorded, 0);
    assert.equal((await poller.poll(now + 1)).recorded, drops.length);
    for (const { key } of drops) await unlink(join(root, 'inbound', key));
  };
  const run = async () => {
    const worker = await localRuns(url, root);
    try { await worker.tick(); } finally { await worker.close(); }
  };
  try {
    // A plausible file under a reserved name must remain transport-only.
    const unexpected = Buffer.from(samples[0].bytes.toString().replace('FIRST', 'OTHER'));
    await pickup([{ key: samples[0].key, bytes: unexpected }]);
    await run();
    assert.equal((await receipts.list())[0].testControl, undefined);
    assert.equal((await receipts.list())[0].controlExample, undefined);
    assert.equal((await receipts.list())[0].preview, undefined);
    await pickup(samples);
    const outcomes = async () => Object.fromEntries((await receipts.list())
      .filter((row) => row.controlExample).map((row) => [row.controlExample, row.preview]));
    assert.deepEqual(await outcomes(), {
      initial: 'PENDING', repeat: 'DUPLICATE', changed: 'PENDING', distinct: 'PENDING',
    });
    assert.deepEqual((await receipts.list()).flatMap((row) => row.controlExample ?? []).sort(),
      ['changed', 'distinct', 'initial', 'repeat']);
    assert.deepEqual(await readdir(join(root, 'inbound')), []);
    const archiveEvent = (await db.query(`
      SELECT a.id FROM audit_events a JOIN inbound_files f ON f.receipt_id=a.entity_id
      WHERE f.sha256=$1 AND a.action='FILE_ARCHIVED'
    `, [hash(samples[0].bytes)])).rows[0];
    await db.query("UPDATE audit_events SET actor='unknown' WHERE id=$1", [archiveEvent.id]);
    await assert.rejects(run(), /INVALID_CONTROL_SOURCE/);
    assert.equal((await outcomes()).initial, 'UNVERIFIED');
    assert.equal((await outcomes()).repeat, 'UNVERIFIED');
    assert.equal((await db.query('SELECT 1 FROM test_interchange_controls')).rowCount, 0);
    await db.query("UPDATE audit_events SET actor='system' WHERE id=$1", [archiveEvent.id]);
    const path = join(root, 'archive', hash(samples[2].bytes) + '.bin');
    await unlink(path);
    await assert.rejects(run(), /ARCHIVE_READ_FAILED/);
    assert.equal((await receipts.list()).filter((r) => r.testControl).length, 1);
    await writeFile(path, samples[2].bytes, { flag: 'wx' });
    await Promise.all([run(), run()]);
    const rows = await receipts.list();
    assert.equal(rows.length, 5);
    const duplicate = rows.find((r) => r.duplicateOf);
    const conflict = rows.find((r) => r.testControl?.conflictWith);
    assert.equal(conflict.testControl.conflictWith, duplicate.duplicateOf);
    assert.equal(rows.filter((r) => r.testControl?.conflictWith === null).length, 2);
    const expected = {
      initial: 'STRUCTURE', repeat: 'DUPLICATE', changed: 'REUSE', distinct: 'STRUCTURE',
    };
    assert.deepEqual(await outcomes(), expected);
    const distinct = rows.find((row) => row.controlExample === 'distinct');
    await db.query('UPDATE inbound_files SET duplicate_of=$1 WHERE receipt_id=$2', [distinct.id, duplicate.id]);
    assert.deepEqual(await outcomes(), { ...expected, repeat: 'UNVERIFIED' });
    await db.query('UPDATE inbound_files SET duplicate_of=$1 WHERE receipt_id=$2', [duplicate.duplicateOf, duplicate.id]);
    await db.query("UPDATE audit_events SET actor='unknown' WHERE id=$1", [archiveEvent.id]);
    assert.deepEqual(await outcomes(), {
      initial: 'UNVERIFIED', repeat: 'UNVERIFIED', changed: 'UNVERIFIED', distinct: 'STRUCTURE',
    });
    await assert.rejects(receipts.archiveMetadata(conflict.id), /INVALID_CONTROL_SOURCE/);
    await assert.rejects(receipts.archiveMetadata(duplicate.id), /INVALID_DUPLICATE_RECEIPT/);
    assert.ok(await receipts.archiveMetadata(distinct.id));
    if (process.argv.includes('--browser')) {
      const { withControlBrowser } = await import('./control-browser.mjs');
      await withControlBrowser(root, receipts, async (page, origin) => {
        await page.goto(origin + '/operations/intake?receipt=' + conflict.id);
        const dialog = page.getByRole('dialog');
        await dialog.getByText('Response withheld').waitFor();
        await dialog.getByText(/linked original has inconsistent evidence/).waitFor();
        assert.equal(await dialog.locator('time').count(), 0);
        // The receipt UUID can contain 999. Check response labels as whole words.
        assert.equal(await dialog.getByText(/\b(?:TA1|999)\b|Content differs/).count(), 0);
        assert.equal(await dialog.getByRole('button', { name: 'Open original receipt' }).count(), 0);
      });
    }
    await db.query("UPDATE audit_events SET actor='system' WHERE id=$1", [archiveEvent.id]);
    await db.query("UPDATE test_interchange_controls SET sha256=repeat('0',64) WHERE receipt_id=$1", [conflict.id]);
    assert.deepEqual(await outcomes(), { ...expected, changed: 'UNVERIFIED' });
    await db.query('UPDATE test_interchange_controls SET sha256=$1 WHERE receipt_id=$2', [hash(samples[2].bytes), conflict.id]);
    for (const action of ['FILE_ARCHIVED', 'TEST_837_CONTROL_REGISTERED']) {
      const attribute = (employee) => db.query(
        `UPDATE audit_events SET employee_id=$1,employee_role=$2 WHERE entity_id=$3 AND action=$4`,
        [employee, employee ? 'admin' : null, duplicate.duplicateOf, action]);
      assert.equal((await attribute('00000000-0000-4000-8000-000000000010')).rowCount, 1);
      assert.deepEqual(await outcomes(), {
        initial: 'UNVERIFIED', repeat: 'UNVERIFIED', changed: 'UNVERIFIED', distinct: 'STRUCTURE',
      });
      await assert.rejects(receipts.archiveMetadata(conflict.id), /INVALID_CONTROL_SOURCE/);
      await assert.rejects(receipts.archiveMetadata(duplicate.id), /INVALID_DUPLICATE_RECEIPT/);
      await attribute(null);
      assert.ok(await receipts.archiveMetadata(conflict.id));
      assert.deepEqual(await outcomes(), expected);
    }
    assert.equal(duplicate.testControl, undefined);
    const registered = rows.find((r) => r.id === duplicate.duplicateOf);
    assert.deepEqual(registered.receiptHistory.map((e) => e.step), ['ARCHIVED', 'REGISTERED']);
    assert.deepEqual(duplicate.receiptHistory.map((e) => e.step), ['RESEND']);
    assert.deepEqual(conflict.receiptHistory.map((e) => e.step), ['ARCHIVED', 'REUSED']);
    const changeTime = (at) => db.query(
      "UPDATE audit_events SET at=$1 WHERE entity_id=$2 AND action='TEST_837_CONTROL_REUSED'",
      [at, conflict.id]);
    await changeTime('2000-01-01T00:00:00Z');
    const invalid = (await receipts.list()).find((r) => r.id === conflict.id);
    assert.equal(invalid.previewIssue, 'ORDER');
    assert.equal(invalid.receiptHistory, undefined);
    await assert.rejects(run(), /LOCAL_ARCHIVE_PREFLIGHT_FAILED/);
    await changeTime(conflict.receiptHistory[1].at);
    await run();
    assert.deepEqual(await receipts.list(), rows);
    assert.equal((await db.query("SELECT 1 FROM audit_events WHERE action LIKE 'TEST_837_CONTROL_%'")).rowCount, 3);
    assert.deepEqual(await readdir(join(root, 'outbound')), []);
    for (const table of ['claim_jobs', 'local_claims', 'local_mixed_claims'])
      assert.equal((await db.query('SELECT 1 FROM ' + table)).rowCount, 0);
    if (process.argv.includes('--browser')) {
      const { reviewControls } = await import('./control-browser.mjs');
      await reviewControls(root, receipts, duplicate.duplicateOf, conflict.id, duplicate.id, duplicate.duplicateOf, true);
    }
    // A copy of the reused submission depends on both earlier receipts.
    await pickup([{ key: 'changed-copy.837', bytes: samples[2].bytes }]);
    const copy = (await receipts.list()).find(r => r.duplicateOf === conflict.id);
    assert.equal((await receipts.archiveMetadata(copy.id)).duplicate_of, conflict.id);
    await db.query("UPDATE audit_events SET actor='unknown' WHERE id=$1", [archiveEvent.id]);
    await assert.rejects(receipts.archiveMetadata(copy.id), /INVALID_DUPLICATE_RECEIPT/);
    await assert.rejects(receipts.testControlEvidence(), /INVALID_CONTROL_EVIDENCE/);
    await db.query("UPDATE audit_events SET actor='system' WHERE id=$1", [archiveEvent.id]);
    assert.equal((await receipts.archiveMetadata(copy.id)).duplicate_of, conflict.id);
    assert.equal((await receipts.testControlEvidence()).length, 3);
    console.log('Archived pickup resumed after interruption. Two controls, one conflict, one duplicate and one transport-only receipt.');
  } finally {
    await receipts.close();
  }
});

if (process.argv.includes('--browser')) await browserSandbox(async ({ url, db, root }) => {
  const { withControlBrowser } = await import('./control-browser.mjs');
  const { checkPhonePanel } = await import('./phone-layout.mjs');
  const files = await LocalFolderExchangeAdapter.create(root);
  const receipts = createReceiptStore(url);
  const poller = new InboundReceiptPoller(files, receipts);
  const worker = await localRuns(url, root);
  try {
    await withControlBrowser(root, receipts, async (page, origin) => {
      const example = page.getByRole('region', { name: 'Intake example' });
      const button = (name) => page.getByRole('button', { name, exact: true });
      await page.goto(origin + '/demo/intake');
      await page.getByRole('heading',{name:'File intake'}).waitFor();
      assert.equal(await example.count(), 0);
      await page.goto(origin + '/operations/intake');
      await button('Run intake example').waitFor();
      await checkPhonePanel(page, example);
      await page.setViewportSize({ width: 320, height: 760 });
      const api = origin + '/api/intake-exercise';
      const headers = { 'x-synthetic-run': '1' };
      assert.equal((await page.request.post(api)).status(), 400);
      assert.equal((await page.request.post(api, { headers, data: 'unexpected' })).status(), 400);
      assert.equal((await receipts.exerciseStatus()).state, 'idle');
      const existing = join(root, 'inbound', controlExamples()[0].key);
      await writeFile(existing, 'other test content', { flag: 'wx' });
      await button('Run intake example').tap();
      await example.getByText(/Waiting for the local worker/).waitFor();
      await worker.tick();
      assert.equal((await receipts.exerciseStatus()).state, 'blocked');
      assert.equal(await readFile(existing, 'utf8'), 'other test content');
      await unlink(existing);
      await button('Retry intake example').tap();
      await example.getByText(/Waiting for the local worker/).waitFor();
      await Promise.all([receipts.requestExercise(), receipts.requestExercise()]);
      assert.deepEqual(await receipts.exerciseStatus(), { state: 'queued', attempt: 2 });
      await worker.tick();
      await button('Refresh status').tap();
      await example.getByText(/Four files staged/).waitFor();
      await unlink(existing);
      await button('Restage missing files').tap();
      await example.getByText(/Waiting for the local worker/).waitFor();
      await worker.tick();
      await receipts.requestExercise(2);
      assert.deepEqual(await receipts.exerciseStatus(), { state: 'staged', attempt: 3 });
      const now = Date.now();
      assert.equal((await poller.poll(now)).recorded, 0);
      assert.equal((await poller.poll(now + 1)).recorded, 4);
      await worker.tick();
      await button('Refresh status').tap();
      await page.getByText('Compare test submissions · 4 of 4 received').tap();
      await page.getByText('SECOND → CHANGE').waitFor();
      assert.equal(await example.count(), 0);
      assert.equal((await receipts.list()).length, 4);
      assert.equal((await db.query("SELECT 1 FROM audit_events WHERE entity='intake_exercise'")).rowCount, 6);
      await page.request.post(origin + '/api/session', { headers: { ...headers, 'x-synthetic-operator': 'reviewer' } });
      assert.equal((await page.request.post(api, { headers })).status(), 403);
      assert.equal((await page.request.get(api)).status(), 403);
      assert.deepEqual(await readdir(join(root, 'outbound')), []);
      console.log('Sandbox request, no-overwrite protection, retry, polling, comparison and reviewer denial passed.');
    });
  } finally {
    await worker.close();
    await receipts.close();
  }
});
