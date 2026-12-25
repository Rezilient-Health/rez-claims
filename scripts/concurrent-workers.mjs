import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createJobStore, createLocalClaims, createReceiptStore, fixture } from '@rez-claims/db';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { browserSandbox } from './lab-db.mjs';

await browserSandbox(async ({ root, url, db }) => {
  const id = randomUUID();
  const store = createLocalClaims(url);
  const directory = join(root, 'rehearsal');
  const files = await LocalFolderExchangeAdapter.create(directory);
  const workers = [];
  const start = async () => {
    for (let i = 0; i < 2; i++) workers.push(await localRuns(url, root));
  };
  const stop = () => Promise.all(workers.splice(0).map((worker) => worker.close()));
  const tick = () => Promise.all(workers.map((worker) => worker.tick()));
  const batch = async () => (await store.list(undefined, id))[0];
  const professional = async () =>
    (await batch()).claims.find((c) => c.scenario === 'professional');
  const count = async (sql, args = []) => (await db.query(sql, args)).rowCount;
  try {
    await store.command({ action: 'start', id, trigger: 'INITIATION' });
    await start();
    // The archive write survived a crash immediately before the receipt commit.
    const bytes = Buffer.from(fixture(id, 'professional'));
    const hash = createHash('sha256').update(bytes).digest('hex');
    await files.archive(hash + '.bin', bytes);
    await tick();
    const waiting = await batch();
    assert.equal(waiting.problem, null);
    assert.equal(waiting.claims.length, 0);
    assert.equal(await count('SELECT receipt_id FROM inbound_files'), 0);
    await tick();
    const ready = await batch();
    assert.equal(ready.problem, null);
    assert.equal(ready.ready, true);
    assert.equal(ready.claims.length, 14);
    assert.equal(await count('SELECT receipt_id FROM inbound_files'), 14);
    assert.equal(await count("SELECT id FROM claim_jobs WHERE status='DONE'"), 11);
    assert.equal(
      await count("SELECT entity_id FROM audit_events WHERE action='FILE_ARCHIVED'"),
      14,
    );
    assert.equal((await readdir(join(directory, 'inbound'))).length, 14);
    assert.equal((await readdir(join(directory, 'archive'))).length, 14);

    for (const action of ['approve', 'reserve', 'initiate']) {
      const claim = await professional();
      await store.command({ action, id: claim.id, version: claim.version });
    }
    const pending = await professional();
    const docs = pending.documents.filter((doc) => doc.kind === '835');
    assert.equal(docs.length, 1);
    const key = docs[0].id;
    const path = join(directory, 'outbound', key + '.json');
    const history = (action) =>
      count(
        "SELECT entity_id FROM audit_events WHERE entity='local_document' AND entity_id=$1 AND action=$2",
        [key, action],
      );
    // Fail after writing the file and updating the transaction, before commit.
    await db.query(`
      CREATE FUNCTION interrupt_confirmation() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'synthetic interruption'; END $$;
      CREATE TRIGGER interrupt_confirmation BEFORE INSERT ON local_events
      FOR EACH ROW WHEN (NEW.action = 'REMITTANCE_SENT') EXECUTE FUNCTION interrupt_confirmation();
    `);
    await tick();
    await stop();
    const original = await readFile(path);
    const inode = (await stat(path)).ino;
    assert.equal(JSON.parse(original).amount, 12500);
    assert.equal((await professional()).remit, 'READY');
    assert.equal(await history('LOCAL_PUBLICATION'), 0);
    assert.equal(await history('PUBLICATION_FAILED'), 1);
    await db.query('DROP TRIGGER interrupt_confirmation ON local_events');
    await start();
    await tick();
    await tick();
    assert.deepEqual(await readFile(path), original);
    assert.equal((await stat(path)).ino, inode);
    assert.equal(await history('LOCAL_PUBLICATION'), 1);
    assert.equal(await history('PUBLICATION_FAILED'), 1);
    const sent = await professional();
    assert.equal(sent.remit, 'SENT');
    assert.equal(sent.payment, 'INITIATED');
    assert.equal(sent.documents.filter((doc) => doc.kind === '835').length, 1);
    for (const action of ['APPROVE', 'RESERVE', 'INITIATE', 'REMITTANCE_SENT'])
      assert.equal(sent.events.filter((event) => event.action === action).length, 1, action);
    // A different source already owns these bytes. Do not link its receipt
    // to this run or wait forever for the duplicate to become an original.
    const other = randomUUID();
    const receipts = createReceiptStore(url);
    try {
      const input = Buffer.from(fixture(other, 'professional'));
      const sha256 = createHash('sha256').update(input).digest('hex');
      const archived = await files.archive(sha256 + '.bin', input);
      await receipts.record({
        sourceHash: createHash('sha256').update('different-source').digest('hex'),
        sha256,
        size: input.length,
        archiveRef: archived.key,
      });
      await store.command({ action: 'start', id: other, trigger: 'INITIATION' });
      await tick();
      await tick();
      const [conflict] = await store.list(undefined, other);
      assert.equal(conflict.failureStage, 'LINK_CLAIM');
      assert.equal(conflict.claims.length, 0);
      assert.equal(
        await count('SELECT receipt_id FROM inbound_files WHERE duplicate_of IS NOT NULL'),
        1,
      );
      assert.equal(await count("SELECT id FROM claim_jobs WHERE status='DONE'"), 11);
    } finally {
      await receipts.close();
    }
    // Leave the oldest batch in retry backoff and the next under a live
    // lease. A restart must still drain new work without charging a retry.
    const jobs = createJobStore(url, {
      maxAttempts: 3, staleMs: 60000, backoffMs: 1000, maxDelayMs: 30000,
    });
    try {
      await db.query(`
        CREATE FUNCTION delay_batch() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN NEW.next_attempt_at := now() + interval '1 hour'; RETURN NEW; END; $$;
        CREATE TRIGGER defer_backlog BEFORE INSERT ON claim_jobs
        FOR EACH ROW EXECUTE FUNCTION delay_batch()`);
      const delayed = randomUUID(), leased = randomUUID(), fresh = randomUUID();
      const submit = async id => {
        await store.command({ action: 'start', id, trigger: 'SETTLEMENT' });
        await tick();
        await tick();
      };
      const due = async batch => db.query(`
        UPDATE claim_jobs j SET next_attempt_at = now() - interval '1 second'
        FROM local_claims c WHERE c.job_id = j.id AND c.batch_id = $1 AND j.status = 'READY'
        RETURNING j.id`, [batch]);
      await submit(delayed);
      const retry = (await due(delayed)).rows[0].id;
      assert.equal(await jobs.fail(await jobs.take(randomUUID(), retry)), 'READY');
      await db.query("UPDATE claim_jobs SET next_attempt_at=now()+interval '1 hour' WHERE id=$1", [retry]);
      await tick();
      await submit(leased);
      const held = (await due(leased)).rows[0].id;
      const abandoned = await jobs.take(randomUUID(), held);
      await tick();
      assert.equal((await store.pending())[0].id, delayed);
      assert.deepEqual(await store.runnableLocalBatch(), []);
      await db.query('DROP TRIGGER defer_backlog ON claim_jobs');
      await stop();
      await start();
      await submit(fresh);
      assert.equal((await store.list(undefined, fresh))[0].ready, true);
      assert.equal((await store.list(undefined, leased))[0].ready, false);
      assert.equal((await store.list(undefined, delayed))[0].ready, false);
      assert.equal(await count(`SELECT id FROM claim_jobs WHERE attempts=1 AND
        ((id=$1 AND status='READY' AND last_error='TRANSIENT') OR
         (id=$2 AND status='RUNNING' AND lease=$3))`, [retry, held, abandoned.lease]), 2);
      await db.query("UPDATE claim_jobs SET locked_at=now()-interval '2 minutes' WHERE id=$1", [held]);
      await due(delayed);
      assert.equal((await store.runnableLocalBatch())[0].id, delayed);
      await tick();
      assert.equal((await store.runnableLocalBatch())[0].id, leased);
      await tick();
      await assert.rejects(jobs.complete(abandoned, async () => assert.fail('stale write')), /STALE_LEASE/);
      await due(leased);
      await tick();
      assert.deepEqual(await store.pending(), []);
      for (const id of [delayed, leased, fresh]) {
        const [run] = await store.list(undefined, id);
        assert.equal(run.ready, true);
        assert.equal(run.problem, null);
        assert.equal(run.claims.length, 14);
        assert.equal(await count(`SELECT j.id FROM claim_jobs j JOIN local_claims c ON j.id=c.job_id
          WHERE c.batch_id=$1 AND j.status='DONE' AND j.attempts=CASE WHEN j.id IN ($2,$3) THEN 2 ELSE 1 END
          AND (SELECT count(*) FROM audit_events WHERE entity_id=j.id AND action='JOB_DONE')=1`,
          [id, retry, held]), 11);
      }
      assert.equal(await count("SELECT id FROM audit_events WHERE entity_id=$1 AND action='JOB_RECOVERED'", [held]), 1);
      console.log('Delayed and leased batches yielded to fresh intake and recovered once after restart.');
    } finally {
      await jobs.close();
    }
    console.log(
      'Concurrent intake and 835 rollback recovered once with original bytes and payment history.',
    );
  } finally {
    await stop();
    await store.close();
  }
});
