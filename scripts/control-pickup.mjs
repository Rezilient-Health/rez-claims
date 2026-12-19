import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, unlink, writeFile } from 'node:fs/promises';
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
    await pickup(samples);
    assert.deepEqual((await receipts.list()).flatMap((row) => row.controlExample ?? []).sort(),
      ['changed', 'distinct', 'initial', 'repeat']);
    assert.deepEqual(await readdir(join(root, 'inbound')), []);
    const archiveEvent = (await db.query(`
      SELECT a.id FROM audit_events a JOIN inbound_files f ON f.receipt_id=a.entity_id
      WHERE f.sha256=$1 AND a.action='FILE_ARCHIVED'
    `, [hash(samples[0].bytes)])).rows[0];
    await db.query("UPDATE audit_events SET actor='unknown' WHERE id=$1", [archiveEvent.id]);
    await assert.rejects(run(), /INVALID_CONTROL_SOURCE/);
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
    assert.equal(duplicate.testControl, undefined);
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
    console.log('Archived pickup resumed after interruption. Two controls, one conflict, one duplicate and one transport-only receipt.');
  } finally {
    await receipts.close();
  }
});
