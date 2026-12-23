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
