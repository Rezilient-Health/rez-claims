import { beforePublication, pilotDigest, pilotSnapshot } from './pilot-backup.mjs';
import { stageFamily } from './registry-backup.mjs';
import { inventory } from './recovery-inventory.mjs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { stageSignouts, verifySignouts } from './signout-backup.mjs';
import { stageQueue, queueDigest, verifyQueue } from './queue-backup.mjs';
import { sandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { prepareServiceRecovery, serviceDigest } from './service-clock-backup.mjs';
import { localRuns as candidate } from '../apps/worker/dist/localRuns.js';
import { createLocalClaims } from '@rez-claims/db';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
// Import a reviewed prior worker from a separate local build. The caller supplies
// a module reference only. The rehearsal owns the synthetic database and archive.
export async function rehearseRollback(prior) {
  assert.equal(typeof prior, 'function');
  assert.notEqual(prior, candidate);
  await sandbox(async (lab) => {
    const { id, batch } = await stage(lab, 1, async ({ store, rows, ids }) => {
      const { id, version } = rows[0];
      for (const [i, action] of ['approve', 'reserve', 'initiate', 'settle'].entries())
        await store.command({
          id,
          version: version + i,
          action,
          ...(action === 'settle' ? { bankReference: randomUUID(), confirmedCents: 12500 } : {}),
        });
      return { id, batch: ids[0] };
    });
    const store = createLocalClaims(lab.url);
    try {
      await stageFamily(lab);
      await prepareServiceRecovery(lab);
      const signouts = await stageSignouts(lab);
      await stageQueue(lab);
      const queue = await queueDigest(lab.db);
      const digest = await serviceDigest(lab.db);
      const [pending] = await store.unsent();
      assert.equal(pending.kind, '835');
      const file = join('rehearsal', 'outbound', pending.id + '.json');
      const payload = Buffer.from(JSON.stringify(pending.payload));
      const hash = createHash('sha256').update(payload).digest('hex');
      const baseline = pilotDigest(await pilotSnapshot(lab.db, { allTables: true }));
      let published;
      async function verifyPilot() {
        const snapshot = await pilotSnapshot(lab.db, { allTables: true });
        const current = pilotDigest(snapshot);
        if (published === undefined) {
          // Only the first poll may publish the pending 835. Pin generated IDs and
          // timestamps too, so a second publication cannot replace the original.
          const before = beforePublication(snapshot, { document: pending.id, content: hash });
          assert.equal(before, baseline, 'Unexpected pilot record change on publication');
          published = current;
        } else {
          assert.equal(current, published, 'Unexpected pilot record change after publication');
        }
      }
      const original = await inventory(lab.root);
      assert.ok(!original.some(([path]) => path === file));
      const expected = [...original, [file, payload.length, hash]]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      for (const start of [prior, candidate]) {
        const worker = await start(lab.url, lab.root);
        try {
          await worker.tick();
          await verifyPilot();
          assert.equal(await serviceDigest(lab.db), digest, 'Service history changed during poll');
          assert.deepEqual(await inventory(lab.root), expected, 'Unexpected exchange after poll');
          await worker.tick();
          await verifyPilot();
          assert.equal(await serviceDigest(lab.db), digest, 'Service history changed during poll');
          assert.deepEqual(await inventory(lab.root), expected, 'Unexpected exchange after poll');
        } finally {
          await worker.close();
        }
        assert.deepEqual(await inventory(lab.root), expected, 'Unexpected exchange after shutdown');
        await verifyPilot();
        const audit = await lab.db.query(
          "SELECT actor FROM audit_events WHERE entity='local_document' AND entity_id=$1 AND action='LOCAL_PUBLICATION'",
          [pending.id],
        );
        assert.deepEqual(audit.rows, [{ actor: 'worker' }]);
        assert.equal(await serviceDigest(lab.db), digest);
        await verifyQueue(lab, queue);
        await verifySignouts(lab, signouts);
        const [run] = await store.list(undefined, batch);
        const claim = run.claims.find((c) => c.id === id);
        assert.equal(claim.payment, 'SETTLED');
        assert.equal(claim.remit, 'SENT');
        const documents = claim.documents.filter((d) => d.kind === '835');
        assert.equal(documents.length, 1);
        assert.equal(documents[0].id, pending.id);
        assert.equal(documents[0].sha256, hash);
        assert.equal(claim.events.filter((e) => e.action === 'REMITTANCE_SENT').length, 1);
        assert.equal((await store.registeredReport(batch)).ledgerNet, 12500);
        assert.equal((await store.unsent()).length, 0);
      }
      console.log(
        'Prior worker rollback and candidate redeploy retained employee sign-outs, failed jobs, controls, service clocks and $125 net with one 835',
      );
    } finally {
      await store.close();
    }
  });
}
