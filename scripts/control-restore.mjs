import assert from 'node:assert/strict';
import { cp, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { archiveDatabase, sandbox } from './recovery-lab.mjs';

export async function restoreControls(source, rejected, separate, repeat, broken) {
  const dump = archiveDatabase('pg_dump', source.name, ['-Fc', '--no-owner', '--no-acl']);
  const evidence = async (db) => (await db.query(`
    SELECT c.*, a.id, a.action FROM test_interchange_controls c JOIN audit_events a
      ON a.entity_id=c.receipt_id WHERE a.action LIKE 'TEST_837_CONTROL_%' ORDER BY c.receipt_id
  `)).rows;
  const expected = await evidence(source.db);
  assert.equal(expected.length, 4);
  await sandbox(async ({ name, db, root, url }) => {
    archiveDatabase('pg_restore', name,
      ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'], dump);
    await cp(source.root, root, { recursive: true });
    const start = async () => {
      const worker = await localRuns(url, root);
      await worker.close();
    };
    const fail = () => assert.rejects(start, /LOCAL_ARCHIVE_PREFLIGHT_FAILED/);
    await start();
    assert.deepEqual(await evidence(db), expected);
    const conflict = expected.find((row) => row.receipt_id === rejected);
    const other = expected.find((row) => row.receipt_id === separate);
    const path = join(root, 'archive', conflict.sha256 + '.bin');
    const original = await readFile(path);
    await unlink(path);
    await fail();
    await writeFile(path, Buffer.alloc(original.length));
    await fail();
    await writeFile(path, original);

    const change = async (sql, args) => assert.equal((await db.query(sql, args)).rowCount, 1);
    const link = 'UPDATE inbound_files SET duplicate_of=$1 WHERE receipt_id=$2';
    const prior = (await source.db.query('SELECT duplicate_of FROM inbound_files WHERE receipt_id=$1', [repeat])).rows[0];
    await change(link, [broken, repeat]);
    await fail();
    await change(link, [prior.duplicate_of, repeat]);
    // The foreign key still passes after substituting both reference and scope.
    const relink = 'UPDATE test_interchange_controls SET conflict_with=$1, scope_hash=$2 WHERE receipt_id=$3';
    await change(relink, [separate, other.scope_hash, rejected]);
    await fail();
    await change(relink, [conflict.conflict_with, conflict.scope_hash, rejected]);
    await change("UPDATE audit_events SET actor='other' WHERE id=$1", [conflict.id]);
    await fail();
    await change("UPDATE audit_events SET actor='system' WHERE id=$1", [conflict.id]);
    await change("UPDATE audit_events SET action='UNKNOWN' WHERE id=$1", [conflict.id]);
    await fail();
    await change('UPDATE audit_events SET action=$1 WHERE id=$2', [conflict.action, conflict.id]);
    await start();
    assert.deepEqual(await evidence(db), expected);
    await change('DELETE FROM test_interchange_controls WHERE receipt_id=$1', [rejected]);
    await fail();
    assert.deepEqual(await readdir(join(root, 'outbound')), []);
    assert.deepEqual(await readdir(join(root, 'rehearsal', 'outbound')), []);
    for (const table of ['claim_jobs', 'local_claims', 'local_mixed_claims'])
      assert.equal((await db.query('SELECT 1 FROM ' + table)).rowCount, 0);
    console.log('Restored control records and audits matched. Seven damaged restore cases blocked startup.');
  }, { migrate: false });
  assert.deepEqual(await evidence(source.db), expected);
}
