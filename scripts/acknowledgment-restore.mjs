import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, readFile, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createLocalClaims } from '@rez-claims/db';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { stage } from './contention.mjs';
import { archiveDatabase, sandbox } from './recovery-lab.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

await sandbox(async source => {
  const original = await stage(source, 1, async ({ rows }) => rows[0]);
  const { id, version } = original;
  const { rows } = await source.db.query('SELECT * FROM local_documents WHERE claim_id=$1', [id]);
  assert.deepEqual(rows.map(d => d.kind).sort(), ['277CA', '999']);
  const audit = "entity='local_document' AND action='LOCAL_PUBLICATION' AND entity_id=$1";
  const baseline = archiveDatabase('pg_dump', source.name, ['-Fc', '--no-owner', '--no-acl']);

  // Roll back each confirmation independently on a restored copy. Exercise
  // both interruption points without changing the original files or dump.
  for (const pending of rows) {
    const sibling = rows.find(d => d.id !== pending.id);
    const dump = await sandbox(async copy => {
      archiveDatabase('pg_restore', copy.name,
        ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'], baseline);
      assert.equal((await copy.db.query('DELETE FROM audit_events WHERE ' + audit, [pending.id])).rowCount, 1);
      await copy.db.query('UPDATE local_documents SET sent_at=NULL,sha256=NULL WHERE id=$1', [pending.id]);
      return archiveDatabase('pg_dump', copy.name, ['-Fc', '--no-owner', '--no-acl']);
    }, { migrate: false });
    for (const written of [false, true]) {
      await sandbox(async target => {
        archiveDatabase('pg_restore', target.name,
          ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'], dump);
        await cp(source.root, target.root, { recursive: true });
        const file = doc => join(target.root, 'rehearsal', 'outbound', doc.id + '.json');
        const stamp = async doc => (await stat(file(doc), { bigint: true })).mtimeNs;
        const first = await stamp(sibling);
        const prior = await stamp(pending);
        if (!written) await unlink(file(pending));
        const store = createLocalClaims(target.url);
        let worker;
        try {
          const approve = () => store.command({ action: 'approve', id, version }, 'reviewer');
          await assert.rejects(approve, /^Error: BLOCKED$/);
          worker = await localRuns(target.url, target.root);
          const [doc] = await store.unsent();
          assert.equal(doc.id, pending.id);
          await store.verifyOutbound(doc);
          // Lose the sibling's valid attribution after startup and preflight.
          const actor = value => target.db.query('UPDATE audit_events SET actor=$2 WHERE ' + audit,
            [sibling.id, value]);
          await store.sent(sibling.id, sibling.sha256);
          assert.equal((await store.unsent()).length, 1);
          assert.equal((await actor('unexpected')).rowCount, 1);
          await assert.rejects(store.sent(sibling.id, sibling.sha256), /INVALID_ACKNOWLEDGMENT/);
          await assert.rejects(store.sent(doc.id, pending.sha256), /INVALID_ACKNOWLEDGMENT/);
          await assert.rejects(store.verifyOutbound(doc), /INVALID_ACKNOWLEDGMENT/);
          await worker.tick();
          const [held] = await store.unsent();
          assert.equal(held.id, doc.id);
          assert.ok(held.failed_at && !held.sent_at && !held.sha256);
          assert.equal((await store.worklist({ kind: 'ACKNOWLEDGMENT_MISMATCH' })).items[0].claim, id);
          if (written) assert.equal(await stamp(pending), prior);
          else await assert.rejects(stat(file(pending)), { code: 'ENOENT' });
          await worker.close();
          worker = undefined;
          await assert.rejects(localRuns(target.url, target.root), /LOCAL_PUBLICATION_PREFLIGHT_FAILED/);
          await actor('worker');
          for (let pass = 0; pass < 2; pass++) {
            worker = await localRuns(target.url, target.root);
            await worker.tick();
            await worker.close();
            worker = undefined;
            assert.equal((await store.unsent()).length, 0);
            assert.equal(await stamp(sibling), first);
            if (written) assert.equal(await stamp(pending), prior);
            for (const d of rows) {
              assert.equal(digest(await readFile(file(d))), d.sha256);
              const result = await target.db.query('SELECT actor FROM audit_events WHERE ' + audit, [d.id]);
              assert.deepEqual(result.rows, [{ actor: 'worker' }]);
            }
            assert.equal((await store.worklist({ kind: 'ACKNOWLEDGMENT_MISMATCH' })).total, 0);
          }
          const current = (await store.list())[0].claims.find(c => c.id === id);
          assert.deepEqual(current.events, original.events);
          assert.equal(current.version, version);
          await approve();
        } finally {
          await worker?.close();
          await store.close();
        }
      }, { migrate: false });
    }
  }
});
console.log('Recovered interrupted 999 and 277CA before and after file write. Invalid paired evidence blocked delivery and approval.');
