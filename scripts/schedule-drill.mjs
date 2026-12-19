import { sandbox } from './lab-db.mjs';
import { createLocalClaims } from '@rez-claims/db';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import assert from 'node:assert/strict';
await sandbox(async ({ url, db, root }) => {
  const store = createLocalClaims(url),
    worker = await localRuns(url, root);
  const status = async () => (await store.overview()).processing;
  const due = () => db.query("UPDATE local_intake SET next_at=now()-interval '1 minute'");
  try {
    assert.equal((await status()).remaining, 0);
    const config = { action: 'schedule', revision: 0, minutes: 1, remaining: 2 };
    await store.operate(config);
    await assert.rejects(store.operate(config));
    await store.scheduledTick();
    assert.equal((await store.pending()).length, 0);
    await due();
    const claims = await Promise.all([store.scheduledTick(), store.scheduledTick()]);
    assert.equal(claims.filter(Boolean).length, 1);
    assert.equal((await status()).remaining, 1);
    await due();
    await store.scheduledTick();
    assert.equal((await status()).remaining, 1);
    await worker.tick();
    await worker.tick();
    await worker.tick();
    assert.equal((await status()).remaining, 0);
    assert.equal((await status()).next, null);
    assert.equal((await store.overview()).runs.length, 2);
    await store.operate({ ...config, revision: 3 });
    await store.operate({ ...config, revision: 4, remaining: 0 });
    assert.equal((await status()).next, null);
    console.log('Schedule concurrency, backlog, bounded runs and manual stop passed');
  } finally {
    await worker.close();
    await store.close();
  }
});
