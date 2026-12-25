import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { cp, readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { referenceTemplate } from '@rez-claims/contracts';
import { createLocalClaims } from '@rez-claims/db';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { stage } from './contention.mjs';
import { archiveDatabase, sandbox } from './recovery-lab.mjs';

const run = async (store, id) => (await store.list(undefined, id))[0];
const find = (batch, scenario) => batch.claims.find((c) => c.scenario === scenario);
const events = async (store, search) =>
  (await store.audit({ search })).rows.filter((e) => e.action === 'REPLAY_STARTED');
const actor = { role: 'admin', employeeId: randomUUID() };
const referenceVersion = 'SYN-LAB-REPLAY-RESTORE';
const start = (store, command) => store.command(command, actor.role, actor);

async function inventory(root) {
  const result = {};
  for (const file of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const path = join(file.parentPath, file.name);
    result[relative(root, path)] = createHash('sha256')
      .update(await readFile(path))
      .digest('hex');
  }
  return result;
}

async function finish(store, worker, id) {
  const deadline = Date.now() + 30000;
  while ((await store.pending()).length) {
    assert.ok(Date.now() < deadline, 'Reprocessing stalled');
    await worker.tick();
    await delay(100);
  }
  const batch = await run(store, id);
  assert.equal(batch.problem, null);
  assert.equal(batch.ready, true);
  assert.equal(batch.claims.length, 14);
  assert.ok(batch.claims.every((c) => c.payment === 'NONE' && c.remit === 'NONE'));
  return batch;
}

async function compare(store, batch, original, scenario, status) {
  const src = find(original, scenario);
  const dest = find(batch, scenario);
  assert.equal(dest.claim, status);
  assert.notEqual(dest.receipt, src.receipt);
  assert.notEqual(dest.id, src.id);
  assert.equal(batch.replayOf, src.id);
  const audit = await events(store, src.id);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].entity_id, batch.id);
  assert.equal(audit[0].employee_id, actor.employeeId);
  assert.equal(audit[0].employee_role, actor.role);
  assert.deepEqual(audit[0].replay, {
    original: src.id,
    replacement: dest.id,
    originalVersion: null,
    replayVersion: batch.referenceVersion,
  });
  assert.deepEqual(await events(store, dest.id), audit);
  assert.deepEqual(await events(store, find(batch, 'zero-pay').id), []);
  return audit[0];
}

await sandbox(async (source) => {
  const snapshot = await stage(source, 1, async ({ ids: [id], store, worker }) => {
    const original = await run(store, id);
    const command = (scenario) => ({
      action: 'start',
      id: randomUUID(),
      trigger: 'SETTLEMENT',
      replayOf: find(original, scenario).id,
    });
    const correction = command('bad-isa');
    await start(store, correction);
    const completed = await finish(store, worker, correction.id);
    const audit = await compare(store, completed, original, 'bad-isa', 'REVIEW');
    await store.importReference({ ...referenceTemplate, version: referenceVersion });
    const pending = { ...command('unlisted'), referenceVersion };
    await start(store, pending);
    const [queued] = await events(store, pending.replayOf);
    assert.equal(queued.replay.replacement, null);
    assert.deepEqual(await run(store, id), original);
    return { original, correction, completed, audit, pending, queued };
  });
  const { original, correction, completed, audit, pending, queued } = snapshot;
  const dump = archiveDatabase('pg_dump', source.name, ['-Fc', '--no-owner', '--no-acl']);
  const before = await inventory(source.root);
  await sandbox(
    async (target) => {
      archiveDatabase(
        'pg_restore',
        target.name,
        ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'],
        dump,
      );
      await cp(source.root, target.root, { recursive: true });
      const store = createLocalClaims(target.url);
      let worker = await localRuns(target.url, target.root);
      try {
        const originalIntact = async () => {
          assert.deepEqual(await run(store, original.id), original);
          assert.deepEqual(await run(store, completed.id), completed);
          assert.deepEqual(await compare(store, completed, original, 'bad-isa', 'REVIEW'), audit);
        };
        await originalIntact();
        assert.deepEqual(await events(store, pending.replayOf), [queued]);
        await start(store, correction);
        await start(store, pending);
        await assert.rejects(
          start(store, { ...pending, replayOf: correction.replayOf }),
          /BATCH_CONFLICT/,
        );
        await assert.rejects(
          start(store, { ...pending, referenceVersion: undefined }),
          /BATCH_CONFLICT/,
        );
        for (const sql of [
          'UPDATE local_replay_starts SET original_id=original_id WHERE batch_id=$1',
          'DELETE FROM local_replay_starts WHERE batch_id=$1',
        ]) {
          await assert.rejects(
            target.db.query(sql, [pending.id]),
            /Replay start evidence is immutable/,
          );
        }
        // Switch to another eligible claim of the very same scenario in a different run.
        const substitute = find(completed, 'unlisted');
        assert.equal(substitute.claim, 'HELD');
        const receipt = find(original, 'unlisted').receipt;
        const extra = (await target.db.query(`INSERT INTO audit_events(actor,entity,entity_id,action)
          VALUES ('system','inbound_file',$1,'DUPLICATE_RECEIVED') RETURNING id`, [receipt])).rows[0];
        await assert.rejects(localRuns(target.url, target.root), /LOCAL_ARCHIVE_PREFLIGHT_FAILED/);
        await target.db.query('DELETE FROM audit_events WHERE id=$1', [extra.id]);
        const hash = (
          await target.db.query('SELECT sha256 FROM inbound_files WHERE receipt_id=$1', [receipt])
        ).rows[0].sha256;
        const replaceHash =
          "UPDATE inbound_files SET sha256=$2::text,archive_ref=$2::text||'.bin' WHERE receipt_id=$1";
        // Change one fact at a time only in the restored copy. Restore exact evidence before retry.
        for (const [expected, breakSql, restoreSql, key, changed, saved] of [
          ['RECEIPT', replaceHash, replaceHash, receipt, '0'.repeat(64), hash],
          [
            'SOURCE',
            'UPDATE local_batches SET replay_of=$2 WHERE id=$1',
            'UPDATE local_batches SET replay_of=$2 WHERE id=$1',
            pending.id,
            substitute.id,
            pending.replayOf,
          ],
          [
            'REPLAY_VERSION',
            'UPDATE local_batches SET reference_version=NULL WHERE id=$1',
            'UPDATE local_batches SET reference_version=$2 WHERE id=$1',
            pending.id,
            undefined,
            referenceVersion,
          ],
          [
            'ORIGINAL_VERSION',
            'UPDATE local_batches SET reference_version=$2 WHERE id=$1',
            'UPDATE local_batches SET reference_version=NULL WHERE id=$1',
            original.id,
            referenceVersion,
          ],
          [
            'OPERATOR',
            'UPDATE audit_events SET employee_id=$2 WHERE id=$1',
            'UPDATE audit_events SET employee_id=$2 WHERE id=$1',
            queued.id,
            randomUUID(),
            actor.employeeId,
          ],
          [
            'START',
            "UPDATE audit_events SET action='LOST_START' WHERE id=$1",
            "UPDATE audit_events SET action='REPLAY_STARTED' WHERE id=$1",
            queued.id,
          ],
          [
            'OPERATOR',
            "UPDATE audit_events SET employee_role='reviewer' WHERE id=$1",
            "UPDATE audit_events SET employee_role='admin' WHERE id=$1",
            queued.id,
          ],
          [
            'START',
            "INSERT INTO audit_events(id,actor,action,entity,entity_id) VALUES($1,'local operator','REPLAY_STARTED','local_batch',$2)",
            'DELETE FROM audit_events WHERE id=$1',
            randomUUID(),
            pending.id,
          ],
          [
            'SOURCE',
            'UPDATE local_batches SET replay_of=NULL WHERE id=$1',
            'UPDATE local_batches SET replay_of=$2 WHERE id=$1',
            pending.id,
            undefined,
            pending.replayOf,
          ],
        ]) {
          assert.equal(
            (await target.db.query(breakSql, changed ? [key, changed] : [key])).rowCount,
            1,
          );
          await worker.tick();
          const stopped = await run(store, pending.id);
          assert.equal(stopped.failureStage, 'REPLAY_CHECK');
          assert.equal(stopped.claims.length, 0);
          assert.equal(stopped.replayIssue, 'CONFLICT');
          assert.equal(stopped.replayOf, null);
          const summary = (await store.overview()).runs.find((r) => r.id === pending.id);
          assert.equal(summary.replayIssue, 'CONFLICT');
          assert.deepEqual(summary.replayFindings, [expected]);
          assert.equal(summary.replay, null);
          assert.deepEqual(await events(store, substitute.id), []);
          assert.ok((await events(store, pending.id)).every((e) => !e.replay));
          await assert.rejects(start(store, pending), /BATCH_CONFLICT/);
          assert.deepEqual(await inventory(target.root), before);
          assert.equal(
            (await target.db.query(restoreSql, saved ? [key, saved] : [key])).rowCount,
            1,
          );
          const retry = { action: 'retry', id: pending.id };
          await assert.rejects(store.command(retry, 'reviewer'), /ROLE_DENIED/);
          await start(store, retry);
        }
        await worker.close();
        worker = await localRuns(target.url, target.root);
        const resumed = await finish(store, worker, pending.id);
        assert.equal(resumed.referenceVersion, referenceVersion);
        const linked = await compare(store, resumed, original, 'unlisted', 'HELD');
        assert.deepEqual(linked, {
          ...queued,
          replay: { ...queued.replay, replacement: find(resumed, 'unlisted').id },
        });
        const after = await inventory(target.root);
        for (const [key, digest] of Object.entries(before)) assert.equal(after[key], digest);
        await worker.close();
        worker = await localRuns(target.url, target.root);
        await Promise.all([start(store, pending), start(store, pending), start(store, correction)]);
        await worker.tick();
        await originalIntact();
        assert.deepEqual(await run(store, pending.id), resumed);
        assert.deepEqual(await compare(store, resumed, original, 'unlisted', 'HELD'), linked);
        assert.deepEqual(await inventory(target.root), after);
        console.log(
          'Restored both replay paths, blocked a conflicting receipt and nine replay evidence faults and verified repeat requests after restart.',
        );
      } finally {
        await worker.close();
        await store.close();
      }
    },
    { migrate: false },
  );
});
