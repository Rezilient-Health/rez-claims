import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cp, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createLocalClaims } from '@rez-claims/db';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { sandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

const hash = (data) => createHash('sha256').update(data).digest('hex');
function docker(command, name, flags, input) {
  assert.match(name, /^claims_drill_[a-f0-9]{32}$/);
  return execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'postgres', command, '-U', 'claims_local', '-d', name, ...flags],
    { input, maxBuffer: 64 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] },
  );
}
async function files(root) {
  const result = {};
  for (const key of (await readdir(root, { recursive: true, withFileTypes: true })).filter((f) =>
    f.isFile(),
  )) {
    const path = join(key.parentPath, key.name);
    result[path.slice(root.length)] = hash(await readFile(path));
  }
  return result;
}
await sandbox(async (source) => {
  const { id, command, before } = await stage(source, 1, async ({ store, rows, ids }) => {
    const row = rows[0];
    await store.command({ action: 'approve', id: row.id, version: row.version++ });
    await store.operate({
      action: 'group',
      batch: ids[0],
      total: 12500,
      items: [{ id: row.id, version: row.version++ }],
    });
    await store.command({ action: 'initiate', id: row.id, version: row.version++ });
    const command = {
      action: 'settle',
      id: row.id,
      version: row.version,
      bankReference: randomUUID(),
      confirmedCents: 12500,
    };
    await store.command(command);
    const [run] = await store.list(undefined, ids[0]);
    const facility = run.claims.find((c) => c.scenario === 'facility');
    await store.command({ action: 'approve', id: facility.id, version: facility.version });
    const [before] = await store.list(undefined, ids[0]);
    assert.equal(before.claims.find((c) => c.id === row.id).remit, 'READY');
    return { id: ids[0], command, before };
  });
  // Source is quiescent. Capture the database and the corresponding filesystem together.
  const dump = docker('pg_dump', source.name, ['-Fc', '--no-owner', '--no-acl']);
  const fingerprint = hash(dump);
  const manifest = await files(source.root);
  assert.equal(Object.keys(manifest).filter((k) => k.includes('/archive/')).length, 14);
  await sandbox(
    async (target) => {
      assert.equal(hash(dump), fingerprint);
      docker(
        'pg_restore',
        target.name,
        ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'],
        dump,
      );
      await cp(source.root, target.root, { recursive: true });
      assert.deepEqual(await files(target.root), manifest);
      const restored = createLocalClaims(target.url);
      const worker = await localRuns(target.url, target.root);
      try {
        const current = async () => (await restored.list(undefined, id))[0];
        const normalize = (batch) => ({
          ...batch,
          claims: batch.claims.slice().sort((a, b) => a.id.localeCompare(b.id)),
        });
        assert.deepEqual(normalize(await current()), normalize(before));
        const trace = before.claims
          .find((c) => c.id === command.id)
          .events.find((e) => e.action === 'RESERVE').evidence_ref;
        assert.ok(trace);
        assert.equal(
          (
            await target.db.query('SELECT total FROM local_reservation_groups WHERE trace=$1', [
              trace,
            ])
          ).rows[0].total,
          12500,
        );
        assert.equal((await restored.registeredReport(id)).ledgerNet, 12500);
        const facility = before.claims.find((c) => c.scenario === 'facility');
        assert.equal(facility.events.find((e) => e.action === 'APPROVE').consumedAt, null);
        const reserve = { action: 'reserve', id: facility.id, version: facility.version };
        await restored.command(reserve);
        await assert.rejects(restored.command(reserve), /STALE/);
        const reserved = (await current()).claims.find((c) => c.id === facility.id);
        assert.ok(reserved.events.find((e) => e.action === 'APPROVE').consumedAt);
        assert.equal(reserved.events.filter((e) => e.action === 'RESERVE').length, 1);
        await restored.command(command);
        await assert.rejects(restored.command({ ...command, bankReference: randomUUID() }));
        await worker.tick();
        await worker.tick();
        const claim = (await current()).claims.find((c) => c.id === command.id);
        assert.equal(claim.remit, 'SENT');
        assert.equal(claim.events.filter((e) => e.action === 'SETTLE').length, 1);
        assert.equal(claim.documents.filter((d) => d.kind === '835').length, 1);
        assert.equal(
          Object.keys(await files(target.root)).length,
          Object.keys(manifest).length + 1,
        );
        const {
          rows: [counts],
        } = await target.db.query(
          'SELECT (SELECT count(*)::int FROM inbound_files) receipts,(SELECT count(*)::int FROM claim_jobs) jobs',
        );
        assert.deepEqual(counts, { receipts: 14, jobs: 11 });
        console.log(
          'Restore verified: 14 receipts, 11 jobs, matching archived bytes, one settlement and one resumed 835.',
        );
      } finally {
        await worker.close();
        await restored.close();
      }
    },
    { migrate: false },
  );
});

// Interrupt only the disposable database, after the first two claims commit.
await sandbox(async ({ url, root, db }) => {
  const id = randomUUID();
  const store = createLocalClaims(url);
  let worker = await localRuns(url, root);
  try {
    await db.query(
      "ALTER TABLE local_claims ADD CONSTRAINT rehearsal_stop CHECK(scenario <> 'multi-line')",
    );
    await store.command({ action: 'start', id, trigger: 'SETTLEMENT' }, 'admin');
    await worker.tick();
    await worker.tick();
    const current = async () => (await store.list(undefined, id))[0];
    const stopped = await current();
    assert.equal(stopped.problem, 'WORKER_FAILED');
    assert.equal(stopped.failureStage, 'LINK_CLAIM');
    assert.equal(stopped.claims.length, 2);
    await worker.close();
    worker = await localRuns(url, root);
    await db.query('ALTER TABLE local_claims DROP CONSTRAINT rehearsal_stop');
    await assert.rejects(store.command({ action: 'retry', id }, 'reviewer'), /ROLE_DENIED/);
    await store.command({ action: 'retry', id }, 'admin');
    await worker.tick();
    await worker.tick();
    const recovered = await current();
    assert.equal(recovered.ready, true);
    assert.equal(recovered.failureStage, null);
    assert.equal(recovered.claims.length, 14);
    for (const c of stopped.claims)
      assert.equal(recovered.claims.find((row) => row.id === c.id).receipt, c.receipt);
    const { rows } = await db.query(
      "SELECT action FROM audit_events WHERE entity_id=$1 AND action LIKE 'STOPPED_AT_%'",
      [id],
    );
    assert.deepEqual(rows, [{ action: 'STOPPED_AT_LINK_CLAIM' }]);
    const {
      rows: [counts],
    } = await db.query(
      'SELECT (SELECT count(*)::int FROM inbound_files) receipts,(SELECT count(*)::int FROM claim_jobs) jobs',
    );
    assert.deepEqual(counts, { receipts: 14, jobs: 11 });
    console.log(
      'Recovered after two claims with original receipt IDs, one audited failure stage and 11 jobs.',
    );
  } finally {
    await worker.close();
    await store.close();
  }
});
