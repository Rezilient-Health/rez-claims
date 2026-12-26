import { Client } from 'pg';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { rehearseRollback } from './worker-rollback.mjs';

// Fault injection only. A real rollback rehearsal still requires a separate prior build.
await assert.rejects(
  rehearseRollback(async (url, root) => {
    const worker = await localRuns(url, root);
    return {
      tick: () => worker.tick(),
      async close() {
        await worker.close();
        await writeFile(join(root, 'rehearsal', 'outbound', 'extra.json'), '{}', { flag: 'wx' });
      },
    };
  }),
  /Unexpected exchange after shutdown/,
);
console.log('Rollback rejected an extra outbound file despite a balanced ledger.');

// Keep the paid claim, ledger and files intact while changing an unpaid sibling.
await assert.rejects(
  rehearseRollback(async (url, root) => {
    const worker = await localRuns(url, root);
    return {
      tick: () => worker.tick(),
      async close() {
        await worker.close();
        const db = new Client({ connectionString: url });
        await db.connect();
        try {
          const result = await db.query(
            "UPDATE local_claims SET version=version+1 WHERE scenario='facility' AND payment_state='NONE'",
          );
          assert.equal(result.rowCount, 1);
        } finally {
          await db.end();
        }
      },
    };
  }),
  /Unexpected pilot record change/,
);
console.log('Rollback rejected an altered unpaid claim despite unchanged files and ledger.');
