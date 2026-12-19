import { stage } from './contention.mjs';
import { stat, rename } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createLocalClaims, fixture } from '@rez-claims/db';
import { scenarios } from '@rez-claims/contracts';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { sandbox } from './lab-db.mjs';

await sandbox(async ({ url, root, db }) => {
  const store = createLocalClaims(url);
  const sources = new Map();
  const failures = new Set();
  const attempts = [];
  const published = new Map();
  let blocked = true;
  const adapter = (storage) => ({
    listInbound: async () =>
      [...sources].map(([key, data]) => ({ key, size: data.length, modifiedAt: new Date(0) })),
    readInbound: async (key) => sources.get(key),
    archive: (...args) => storage.archive(...args),
    publishOutbound: async (key, bytes, kind) => {
      attempts.push(key);
      if (blocked && (failures.size === 0 || failures.has(key))) throw Error('TEST_OFFLINE');
      const result = await storage.publishOutbound(key, bytes, kind);
      published.set(key, (published.get(key) ?? 0) + 1);
      return result;
    },
  });
  let worker = await localRuns(url, root, adapter);
  const start = async () => {
    const id = randomUUID();
    for (const name of scenarios)
      sources.set(id + '-' + name + '.json', Buffer.from(fixture(id, name)));
    await store.command({ action: 'start', id, trigger: 'SETTLEMENT' });
    await worker.tick();
    const [run] = await store.list(undefined, id);
    assert.ok(run.ready);
    return run.claims.flatMap((c) => c.documents);
  };
  try {
    const original = await start();
    assert.ok(original.length > 16 && original.every((d) => d.failed && !d.sent));
    const timestamps = async () =>
      (
        await db.query(
          'SELECT id,failed_at FROM local_documents WHERE failed_at IS NOT NULL ORDER BY id',
        )
      ).rows;
    const initial = await timestamps();
    for (const doc of original) failures.add(doc.id + '.json');
    attempts.length = 0;
    const fresh = await start();
    assert.ok(fresh.every((d) => d.sent && !d.failed));
    const first = attempts.filter((key) => failures.has(key));
    assert.equal(first.length, 8);
    assert.ok(attempts.slice(0, fresh.length).every((key) => !failures.has(key)));
    await worker.close();
    worker = await localRuns(url, root, adapter);
    attempts.length = 0;
    await worker.tick();
    assert.equal(attempts.length, 8);
    assert.equal(new Set([...first, ...attempts]).size, 16);
    assert.deepEqual(await timestamps(), initial);
    const audits = async (action) =>
      (
        await db.query(
          "SELECT count(*)::int n FROM audit_events WHERE entity='local_document' AND action=$1",
          [action],
        )
      ).rows[0].n;
    assert.equal(await audits('PUBLICATION_FAILED'), original.length);
    // Lose a single linked input after startup. Unrelated documents must drain.
    const { rows: affected } = await db.query(`SELECT d.id,f.sha256 FROM local_documents d
      JOIN local_claims c ON c.id=d.claim_id JOIN inbound_files f ON f.receipt_id=c.receipt_id
      WHERE d.sent_at IS NULL AND c.scenario='professional'`);
    assert.equal(affected.length, 2);
    const archive = join(root, 'rehearsal', 'archive', affected[0].sha256 + '.bin');
    const saved = join(root, 'held-input');
    await rename(archive, saved);
    attempts.length = 0;
    blocked = false;
    for (let i = 0; i < original.length; i++) await worker.tick();
    assert.deepEqual(
      (await store.unsent()).map((d) => d.id).sort(),
      affected.map((d) => d.id).sort(),
    );
    for (const d of affected) assert.ok(!attempts.includes(d.id + '.json'));
    assert.equal(await audits('PUBLICATION_FAILED'), original.length);
    await rename(saved, archive);
    for (let i = 0; i < Math.ceil(original.length / 8); i++) await worker.tick();
    await worker.tick();
    assert.equal((await store.unsent()).length, 0);
    assert.equal(published.size, original.length + fresh.length);
    assert.ok([...published.values()].every((n) => n === 1));
    assert.equal(await audits('LOCAL_PUBLICATION'), published.size);
    assert.equal(await audits('PUBLICATION_FAILED'), original.length);
    console.log(
      'Bounded retries rotated after restart, preserved first failure times and delivered all ' +
        published.size +
        ' documents once.',
    );
  } finally {
    await worker.close();
    await store.close();
  }
});

// Simulate restored database state lagging already published synthetic files.
await sandbox((lab) =>
  stage(lab, 4, async ({ store }) => {
    const output = join(lab.root, 'rehearsal', 'outbound');
    const { rows } = await lab.db.query('SELECT id,sha256 FROM local_documents ORDER BY id');
    assert.ok(rows.length > 100);
    const stamps = async () =>
      Promise.all(
        rows.map(async (row) => {
          const file = await stat(join(output, row.id + '.json'), { bigint: true });
          return [file.ino, file.mtimeNs];
        }),
      );
    const before = await stamps();
    // Exercise the second page of the journal before any replay.
    const last = rows.at(-1);
    const path = join(output, last.id + '.json');
    const held = join(lab.root, 'held-response');
    const blocked = () =>
      assert.rejects(localRuns(lab.url, lab.root), {
        message: 'LOCAL_PUBLICATION_PREFLIGHT_FAILED',
      });
    await rename(path, held);
    await blocked();
    await assert.rejects(stat(path), { code: 'ENOENT' });
    const other = join(output, rows[0].id + '.json');
    await rename(other, path);
    await rename(held, other);
    await blocked();
    await rename(other, held);
    await rename(path, other);
    await rename(held, path);
    await lab.db.query('UPDATE local_documents SET sha256=$1 WHERE id=$2', [
      '0'.repeat(64),
      last.id,
    ]);
    await blocked();
    await lab.db.query('UPDATE local_documents SET sha256=$1 WHERE id=$2', [last.sha256, last.id]);
    assert.deepEqual(await stamps(), before);
    // Inject inconsistent history in this disposable journal only.
    const audit = "entity='local_document' AND action='LOCAL_PUBLICATION'";
    const copy = await lab.db.query(
      `INSERT INTO audit_events(actor,entity,entity_id,action)
        SELECT actor,entity,entity_id,action FROM audit_events WHERE ${audit} AND entity_id=$1 RETURNING id`,
      [last.id],
    );
    assert.equal(copy.rowCount, 1);
    await blocked();
    await lab.db.query('DELETE FROM audit_events WHERE id=$1', [copy.rows[0].id]);
    await lab.db.query(
      `UPDATE audit_events SET actor='unexpected' WHERE ${audit} AND entity_id=$1`,
      [last.id],
    );
    await blocked();
    await lab.db.query(`UPDATE audit_events SET actor='worker' WHERE ${audit} AND entity_id=$1`, [
      last.id,
    ]);
    await lab.db.query(`DELETE FROM audit_events WHERE ${audit} AND entity_id=$1`, [rows[0].id]);
    await blocked();
    await lab.db.query('UPDATE local_documents SET sent_at=NULL,sha256=NULL');
    await blocked();
    const pending = (await store.unsent()).find((d) => d.id === last.id);
    await assert.rejects(store.verifyOutbound(pending), /PUBLICATION_AUDIT_MISMATCH/);
    await assert.rejects(store.sent(last.id, last.sha256), /PUBLICATION_AUDIT_MISMATCH/);
    assert.equal((await store.unsent()).length, rows.length);
    // Model a snapshot taken before the atomic journal and audit commit.
    await lab.db.query(`DELETE FROM audit_events WHERE ${audit}`);
    await rename(path, held);
    await rename(other, path);
    await blocked();
    await rename(path, other);
    await rename(held, path);
    const restarted = await localRuns(lab.url, lab.root);
    try {
      assert.equal((await store.localDeliveryPage()).length, 100);
      await restarted.tick();
      assert.equal((await store.unsent()).length, rows.length - 100);
      await restarted.tick();
    } finally {
      await restarted.close();
    }
    assert.equal((await store.unsent()).length, 0);
    assert.deepEqual(
      (await lab.db.query('SELECT id,sha256 FROM local_documents ORDER BY id')).rows,
      rows,
    );
    assert.deepEqual(await stamps(), before);
    const replayed = await lab.db.query(
      `SELECT count(*)::int n,count(DISTINCT entity_id)::int unique_ids FROM audit_events WHERE ${audit}`,
    );
    assert.deepEqual(replayed.rows, [{ n: rows.length, unique_ids: rows.length }]);
    console.log(
      'Recovered ' +
        rows.length +
        ' existing outbound files across two pages without replacing them.',
    );
  }),
);
