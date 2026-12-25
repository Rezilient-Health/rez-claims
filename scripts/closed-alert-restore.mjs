import assert from 'node:assert/strict';
import { cp } from 'node:fs/promises';
import { createLocalClaims } from '@rez-claims/db';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { archiveDatabase, sandbox } from './recovery-lab.mjs';
import { inventory } from './recovery-inventory.mjs';
import { serviceDigest } from './service-clock-backup.mjs';
import { followup } from './incident-followup.mjs';

// Use a single quiescent synthetic snapshot for both signed decisions.
export async function restoreClosedAlerts(source, response, finance) {
  const original = [await response.current(), await finance.current()];
  const files = await inventory(source.root);
  const signature = await serviceDigest(source.db);
  const dump = archiveDatabase('pg_dump', source.name, ['-Fc', '--no-owner', '--no-acl']);
  await sandbox(async target => {
    archiveDatabase('pg_restore', target.name,
      ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'], dump);
    await cp(source.root, target.root, { recursive: true });
    const store = createLocalClaims(target.url);
    // A fresh grant is required, but the signed calendar cannot be regenerated.
    const changed = followup(target, store, response.scope, {
      ...response.policy, calendar: 'SYN-DIFFERENT',
    });
    try {
      await assert.rejects(changed.current(), /SERVICE_CHANGED/);
    } catch (error) {
      await store.close();
      throw error;
    } finally {
      await changed.close();
    }
    const cases = [response, finance].map(item => followup(target, store, item.scope, item.policy));
    const verify = async () => {
      assert.deepEqual(await inventory(target.root), files);
      assert.equal(await serviceDigest(target.db), signature);
      assert.deepEqual(await Promise.all(cases.map(item => item.current())), original);
      assert.deepEqual(await store.unsent(), []);
    };
    try {
      await verify();
      for (const [index, item] of cases.entries()) {
        assert.equal(original[index].clock.status, 'Closed');
        await assert.rejects(item.decide(original[index], 'close'), /SERVICE_CHANGED/);
      }
      const worker = await localRuns(target.url, target.root);
      try {
        await worker.tick();
        await verify();
      } finally {
        await worker.close();
      }
      await verify();

      // Alter only the disposable copy. Neither signature can replace source evidence.
      const replace = async (from, to) => {
        const result = await target.db.query(
          "UPDATE audit_events SET action=$3 WHERE entity='local_claim' AND entity_id=$1 AND action=$2",
          [response.scope.claim, from, to]);
        assert.equal(result.rowCount, 1);
        assert.equal(await serviceDigest(target.db), signature);
      };
      await replace('RECONCILE', 'LOST_MATCH');
      assert.deepEqual(await cases[0].current(), original[0]);
      await assert.rejects(cases[1].current(), /INCIDENT_HISTORY_CHANGED|INVALID_RECONCILIATION/);
      await replace('LOST_MATCH', 'RECONCILE');
      await verify();
      await replace('999_ACCEPTED', 'LOST_REPLY');
      for (const item of cases)
        await assert.rejects(item.current(), /RESPONSE_EVIDENCE_MISMATCH|INCIDENT_HISTORY_CHANGED/);
      await replace('LOST_REPLY', '999_ACCEPTED');
      await verify();
    } finally {
      await Promise.all(cases.map(item => item.close()));
      await store.close();
    }
  }, { migrate: false });
  assert.deepEqual([await response.current(), await finance.current()], original);
  assert.deepEqual(await inventory(source.root), files);
  assert.equal(await serviceDigest(source.db), signature);
  console.log('Both signed closures restored. Missing evidence blocked and no 835 resent.');
}
