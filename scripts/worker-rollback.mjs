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
      await prepareServiceRecovery(lab);
      const signouts = await stageSignouts(lab);
      await stageQueue(lab);
      const queue = await queueDigest(lab.db);
      const digest = await serviceDigest(lab.db);
      const [pending] = await store.unsent();
      assert.equal(pending.kind, '835');
      for (const start of [prior, candidate]) {
        const worker = await start(lab.url, lab.root);
        try {
          await worker.tick();
          await worker.tick();
        } finally {
          await worker.close();
        }
        assert.equal(await serviceDigest(lab.db), digest);
        await verifyQueue(lab, queue);
        await verifySignouts(lab, signouts);
        const [run] = await store.list(undefined, batch);
        const claim = run.claims.find((c) => c.id === id);
        assert.equal(claim.payment, 'SETTLED');
        assert.equal(claim.remit, 'SENT');
        assert.equal(claim.documents.filter((d) => d.kind === '835').length, 1);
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
