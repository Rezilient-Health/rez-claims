import assert from 'node:assert/strict';
import { cp, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createLocalClaims } from '@rez-claims/db';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { archiveDatabase, sandbox } from './recovery-lab.mjs';

// Restore only freshly generated loopback databases. Keep all exchange and bank
// clients disconnected so a restored worker cannot reissue an external effect.
export async function restoreReply({ name, root, id, claim, response, receiptId, hash }) {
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
      const snapshot = async () =>
        (await store.list(undefined, id))[0].claims.find((row) => row.id === claim.id);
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
      const verify = async () => {
        const worker = await start();
        try {
          await worker.tick();
          assert.deepEqual(await snapshot(), claim);
          assert.equal(effects, 0);
        } finally {
          await worker.close();
        }
      };
      try {
        await verify();
        // Remove one side of each relationship in the disposable copy, then
        // recover only from its saved row, preserving original IDs and timestamps.
        for (const [table, key, value, action] of [
          ['local_events', 'claim_id', claim.id, response],
          ['audit_events', 'entity_id', claim.id, response],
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
        const path = join(target.root, 'responses', 'archive', hash + '.bin');
        const bytes = await readFile(path);
        const original = join(target.root, 'original-reply.bin');
        await rename(path, original);
        await writeFile(path, Buffer.alloc(bytes.length), { flag: 'wx' });
        await blocked();
        await rename(path, join(target.root, 'damaged-reply.bin'));
        await rename(original, path);
        await verify();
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
