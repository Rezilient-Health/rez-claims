import assert from 'node:assert/strict';
import { cp, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createLocalClaims } from '@rez-claims/db';
import { paymentRegister, registerOnHold } from '@rez-claims/contracts';
import { operatorLab } from './operator-lab.mjs';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { archiveDatabase, sandbox } from './recovery-lab.mjs';

// Restore only freshly generated loopback databases. Keep all exchange and bank
// clients disconnected so a restored worker cannot reissue an external effect.
export async function restoreReply({ name, root, id, claim, response, receiptId, hash, pending = false, mobile = false }) {
  if (process.env.CLAIMS_RESTORE_LOCAL_PORT && process.env.CLAIMS_RESTORE_LOCAL_PORT !== '54329')
    throw Error('EXCHANGE_RESTORE_PORT_MISMATCH');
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
      const { db, url } = target;
      const store = createLocalClaims(url);
      const run = async () => (await store.list(undefined, id))[0];
      const snapshot = async () => (await run()).claims.find((row) => row.id === claim.id);
      const returned = claim.events.find((event) => event.action === 'PAYMENT_RETURNED');
      const verifyReturn = async (awaiting) => {
        const batch = await run();
        const restored = batch.claims.find((row) => row.id === claim.id);
        assert.equal(registerOnHold(batch), false);
        assert.equal(restored.documents.filter((doc) => doc.kind === '835').length, 1);
        for (const action of ['INITIATE', 'SETTLE', 'PAYMENT_RETURNED'])
          assert.equal(restored.events.filter((event) => event.action === action).length, 1);
        const row = paymentRegister(batch).rows.find((entry) => entry.trace === claim.id);
        assert.equal(row.payment, 'RETURNED');
        assert.equal(row.returnReference, returned.evidence_ref);
        assert.equal(row.paidCents, 0);
        assert.equal(row.returnedCents, returned.amount);
        assert.equal(row.outstandingCents, returned.amount);
        assert.equal(row.issues.includes('835 reply to confirm'), awaiting);
      };
      let effects = 0;
      const offline = () => {
        const unexpected = async () => {
          effects++;
          throw Error('UNEXPECTED_EXCHANGE_ACCESS');
        };
        return {
          listInbound: unexpected,
          readInbound: unexpected,
          archive: unexpected,
          publishOutbound: unexpected,
        };
      };
      const start = () => localRuns(url, target.root, offline);
      const blocked = async () => {
        await assert.rejects(async () => {
          const worker = await start();
          await worker.close();
        }, /LOCAL_ARCHIVE_PREFLIGHT_FAILED/);
      };
      const command = {
        action: 'acknowledge', receiptId, id: claim.id, version: claim.version,
        documentId: claim.documents.find((doc) => doc.kind === '835').id, response,
      };
      const proposal = pending ? { receiptId, command } : null;
      const verify = async () => {
        const worker = await start();
        try {
          assert.deepEqual(await worker.pendingReply(claim.id), proposal);
          await worker.tick();
          assert.deepEqual(await worker.pendingReply(claim.id), proposal);
          assert.deepEqual(await snapshot(), claim);
          if (returned) await verifyReturn(pending);
          assert.equal(effects, 0);
        } finally {
          await worker.close();
        }
      };
      try {
        await verify();
        if (returned) {
          await db.query(`CREATE TEMP TABLE saved_return AS
            WITH removed AS (DELETE FROM audit_events
              WHERE entity_id=$1 AND action='PAYMENT_RETURNED' RETURNING *)
            SELECT * FROM removed`, [claim.id]);
          assert.equal((await snapshot()).bankIssue, true);
          assert.equal(registerOnHold(await run()), true);
          await db.query('INSERT INTO audit_events SELECT * FROM saved_return; DROP TABLE pg_temp.saved_return');
          await verify();
        }
        // Remove one side of each relationship in the disposable copy, then
        // recover only from its saved row, preserving original IDs and timestamps.
        for (const [table, key, value, action] of [
          ...pending ? [] : [
            ['local_events', 'claim_id', claim.id, response],
            ['audit_events', 'entity_id', claim.id, response],
          ],
          ['audit_events', 'entity_id', receiptId, 'FILE_ARCHIVED'],
        ]) {
          await db.query(
            `CREATE TEMP TABLE saved AS SELECT * FROM ${table} WHERE ${key}=$1 AND action=$2`,
            [value, action],
          );
          const removed = await db.query(`DELETE FROM ${table} WHERE id IN (SELECT id FROM saved)`);
          assert.equal(removed.rowCount, 1);
          assert.equal((await snapshot()).responseIssue, true);
          await blocked();
          await db.query(`INSERT INTO ${table} SELECT * FROM saved; DROP TABLE pg_temp.saved`);
        }
        const conflicting = (await db.query(`INSERT INTO audit_events(actor,entity,entity_id,action)
          VALUES ('other','inbound_file',$1,'FILE_ARCHIVED') RETURNING id`, [receiptId])).rows[0];
        assert.equal((await snapshot()).responseIssue, true);
        await blocked();
        await db.query('DELETE FROM audit_events WHERE id=$1', [conflicting.id]);
        const path = join(target.root, 'responses', 'archive', hash + '.bin');
        const bytes = await readFile(path);
        const original = join(target.root, 'original-reply.bin');
        await rename(path, original);
        await writeFile(path, Buffer.alloc(bytes.length), { flag: 'wx' });
        await blocked();
        await rename(path, join(target.root, 'damaged-reply.bin'));
        await rename(original, path);
        await verify();
        if (pending) {
          const operators = await operatorLab(store);
          const worker = await start();
          try {
            const { command } = await worker.pendingReply(claim.id);
            await operators.denied('finance', command);
            assert.deepEqual(await snapshot(), claim);
            if (!returned && process.argv.includes('--browser') && response === '999_REJECTED') {
              const { checkPendingReply } = await import('./reply-audit-browser.mjs');
              // Age the isolated copy only. The same receipt and response
              // must remain attached across the alert, drawer and recovery.
              await db.query("UPDATE local_documents SET sent_at=now()-interval '3 hours' WHERE id=$1",
                [command.documentId]);
              await db.query("UPDATE inbound_files SET received_at=now()-interval '90 minutes' WHERE receipt_id=$1",
                [receiptId]);
              const beforeReview = await snapshot();
              const withdrawAudit = async () => {
                const removed = await db.query(
                  `CREATE TEMP TABLE pending_audit AS
                   WITH removed AS (
                     DELETE FROM audit_events WHERE entity_id=$1 AND action='FILE_ARCHIVED'
                     RETURNING *
                   ) SELECT * FROM removed`, [receiptId],
                );
                assert.equal(removed.rowCount, 1);
              };
              const restoreAudit = async () => {
                const disputed = await snapshot();
                assert.equal(disputed.responseIssue, true);
                assert.equal(disputed.pendingReply, undefined);
                assert.equal(disputed.payment, claim.payment);
                assert.deepEqual(disputed.events, claim.events);
                await db.query('INSERT INTO audit_events SELECT * FROM pending_audit; DROP TABLE pg_temp.pending_audit');
                assert.deepEqual(await snapshot(), beforeReview);
              };
              await checkPendingReply({ operators, id, claim, command, withdrawAudit, restoreAudit, mobile });
              const remaining = await store.alerts({ team: 'Operations', batch: id });
              assert.ok(!remaining.rows.some((a) => a.kind === '835 confirmation overdue'));
              assert.ok(remaining.rows.some((a) => a.kind === 'Response rejected' && a.claim === claim.id));
            } else await operators.run('admin', command);
            const recorded = await snapshot();
            assert.equal(recorded.payment, claim.payment);
            if (returned) await verifyReturn(false);
            assert.equal(recorded.remit, response === '999_ACCEPTED' ? 'ACKNOWLEDGED' : 'REJECTED');
            assert.deepEqual(recorded.events.filter((e) => e.action === response)
              .map((e) => e.evidence_ref), [receiptId]);
            assert.equal(await worker.pendingReply(claim.id), null);
            await operators.run('admin', command);
            assert.deepEqual(await snapshot(), recorded);
            assert.equal(effects, 0);
            console.log(response + ' recovered offline with one administrator acknowledgment.');
          } finally {
            await worker.close();
            await operators.close();
          }
          return;
        }
        if (returned) {
          const operators = await operatorLab(store);
          try {
            await operators.run('admin', command);
            await assert.rejects(operators.run('finance', {
              id: claim.id, version: claim.version, action: 'reconcile',
            }), /command_conflict/);
            await verify();
          } finally {
            await operators.close();
          }
        }
        console.log(
          response + ' restored. Missing events, missing audits and changed bytes blocked startup.',
        );
      } finally {
        await store.close();
      }
    },
    { migrate: false },
  );
}
