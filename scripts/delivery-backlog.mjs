import { stage } from './contention.mjs';
import { cp, readFile, stat, rename } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { serviceFixture } from './service-clock-drill.mjs';
import { createLocalClaims, fixture, createServiceDesk, serviceMonitor } from '@rez-claims/db';
import { scenarios } from '@rez-claims/contracts';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { archiveDatabase, sandbox } from './recovery-lab.mjs';
import { serviceDigest } from './service-clock-backup.mjs';

await sandbox(async ({ name, url, root, db }) => {
  const store = createLocalClaims(url);
  const { primary, backup, policy } = serviceFixture();
  let grant = primary;
  let desk = createServiceDesk(url, async () => grant);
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
    const {
      rows: [source],
    } = await db.query(`SELECT c.batch_id batch,c.id claim,a.id failure FROM local_claims c
      JOIN local_documents d ON c.id=d.claim_id JOIN audit_events a ON a.entity_id=d.id
      WHERE a.action='PUBLICATION_FAILED' AND c.scenario='professional' ORDER BY a.at,a.id LIMIT 1`);
    const scope = { ...source, employer: primary.employer };
    const monitor = () =>
      serviceMonitor(desk, grant, policy, async () => [await store.deliveryRecovery(scope)]);
    const current = async () => (await monitor()())[0];
    const decide = (row, step) =>
      monitor()({
        step,
        key: row.key,
        employer: row.employer,
        revision: row.revision,
        base: row.history.length,
        alertDigest: row.alert.digest,
        confirmed: true,
        evidence: 'SYN-FILE-CHECK',
      });
    // Pause worker ticks while pairing each disposable database with its files.
    const verifyRestore = async (expected) => {
      const digest = await serviceDigest(db);
      const dump = archiveDatabase('pg_dump', name, ['-Fc', '--no-owner', '--no-acl']);
      await sandbox(
        async (target) => {
          archiveDatabase(
            'pg_restore',
            target.name,
            ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'],
            dump,
          );
          await cp(root, target.root, { recursive: true });
          assert.equal(await serviceDigest(target.db), digest);
          const copy = createLocalClaims(target.url);
          const restored = createServiceDesk(target.url, async () => grant);
          try {
            const observe = () =>
              serviceMonitor(restored, grant, policy, async () => [
                await copy.deliveryRecovery(scope),
              ])();
            const [row] = await observe();
            assert.deepEqual(row.history, expected.history);
            assert.deepEqual(row.alert, expected.alert);
            assert.equal(row.clock.dueAt, expected.clock.dueAt);
            assert.equal(row.clock.primary, expected.clock.primary);
            assert.equal(row.clock.status, expected.clock.status);
            assert.equal(row.resolved, expected.resolved);
            const files = await target.db.query(
              `SELECT d.id,d.sha256,f.sha256 AS receipt
            FROM local_documents d JOIN local_claims c ON c.id=d.claim_id
            JOIN inbound_files f ON f.receipt_id=c.receipt_id WHERE c.id=$1`,
              [scope.claim],
            );
            assert.equal(files.rowCount, 2);
            const hash = async (dir, file) =>
              createHash('sha256')
                .update(await readFile(join(target.root, 'rehearsal', dir, file)))
                .digest('hex');
            for (const doc of files.rows) {
              assert.equal(await hash('archive', doc.receipt + '.bin'), doc.receipt);
              if (expected.resolved) {
                assert.equal(await hash('outbound', doc.id + '.json'), doc.sha256);
              } else {
                assert.equal(doc.sha256, null);
                await assert.rejects(hash('outbound', doc.id + '.json'), { code: 'ENOENT' });
              }
            }
            // A matching service history alone cannot establish successful delivery.
            await target.db.query('DELETE FROM audit_events WHERE id=$1', [scope.failure]);
            assert.equal(await serviceDigest(target.db), digest);
            await assert.rejects(observe(), { code: 'P2025' });
          } finally {
            await restored.close();
            await copy.close();
          }
        },
        { migrate: false },
      );
    };
    const opened = await current();
    assert.equal(opened.resolved, false);
    assert.deepEqual(opened.alert.documents, ['277CA', '999']);
    await assert.rejects(store.deliveryRecovery({ ...scope, failure: undefined }));
    await assert.rejects(store.deliveryRecovery({ ...scope, batch: randomUUID() }));
    await assert.rejects(store.deliveryRecovery({ ...scope, failure: randomUUID() }));
    await decide(opened, 'acknowledge');
    await decide(await current(), 'transfer');
    grant = backup;
    await decide(await current(), 'acknowledge');
    const pending = await current();
    await assert.rejects(decide(pending, 'close'), /SERVICE_CHANGED/);
    await verifyRestore(pending);
    for (const doc of original) failures.add(doc.id + '.json');
    attempts.length = 0;
    const fresh = await start();
    assert.ok(fresh.every((d) => d.sent && !d.failed));
    const first = attempts.filter((key) => failures.has(key));
    assert.equal(first.length, 8);
    assert.ok(attempts.slice(0, fresh.length).every((key) => !failures.has(key)));
    await worker.close();
    await desk.close();
    desk = createServiceDesk(url, async () => grant);
    worker = await localRuns(url, root, adapter);
    attempts.length = 0;
    await worker.tick();
    assert.equal(attempts.length, 8);
    assert.equal(new Set([...first, ...attempts]).size, 16);
    assert.deepEqual(await timestamps(), initial);
    const resumed = await current();
    assert.equal(resumed.clock.primary, backup.team);
    assert.equal(resumed.clock.dueAt, opened.clock.dueAt);
    assert.deepEqual(resumed.history, pending.history);
    assert.equal(resumed.key, opened.key);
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
    assert.equal((await current()).resolved, false);
    await rename(saved, archive);
    for (let i = 0; i < Math.ceil(original.length / 8); i++) await worker.tick();
    await worker.tick();
    assert.equal((await store.unsent()).length, 0);
    const recovered = await current();
    assert.equal(recovered.resolved, true);
    assert.equal(recovered.key, opened.key);
    assert.notEqual(recovered.alert.digest, pending.alert.digest);
    await assert.rejects(decide(pending, 'close'), /SERVICE_CHANGED/);
    await decide(recovered, 'close');
    assert.equal((await current()).clock.status, 'Closed');
    await verifyRestore(await current());
    const extra = randomUUID();
    await db.query(
      "INSERT INTO audit_events(id,entity,entity_id,action,actor) VALUES($1,'local_document',$2,'LOCAL_PUBLICATION','worker')",
      [extra, affected[0].id],
    );
    try {
      await assert.rejects(current(), /DELIVERY_SOURCE_CHANGED/);
    } finally {
      await db.query('DELETE FROM audit_events WHERE id=$1', [extra]);
    }
    assert.equal((await current()).history.length, 4);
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
    await desk.close();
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
