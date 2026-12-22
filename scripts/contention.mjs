import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { createLocalClaims } from '@rez-claims/db';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { sandbox } from './lab-db.mjs';

export async function stage(lab, count, task, trigger = 'SETTLEMENT', empty = false) {
  const { url, root } = lab;
  const store = createLocalClaims(url);
  const worker = await localRuns(url, root);
  const ids = Array.from({ length: count }, () => randomUUID());
  try {
    for (const id of ids) await store.command({ action: 'start', id, trigger, empty });
    // Give deferred pricing work time to become eligible between polls.
    // A stopped run leaves pending() and fails the problem check below.
    const deadlines = new Map(ids.map((id) => [id, 0]));
    let [next] = await store.pending();
    while (next) {
      const id = next.id;
      assert.ok(deadlines.has(id), 'Unexpected run in disposable database');
      const deadline = deadlines.get(id) || Date.now() + 30000;
      deadlines.set(id, deadline);
      assert.ok(Date.now() < deadline, 'Synthetic run still pending after 30 seconds');
      await worker.tick();
      [next] = await store.pending();
      if (next?.id === id) await delay(100);
    }
    const rows = [];
    for (const id of ids) {
      const [batch] = await store.list(undefined, id);
      assert.equal(batch.problem, null, 'Synthetic run failed: ' + batch.problem);
      assert.equal(batch.claims.length, 14);
      assert.equal(batch.claims.filter((c) => c.claim === 'HELD').length, 6);
      assert.equal(batch.claims.filter((c) => c.claim === 'REJECTED').length, 3);
      assert.ok(batch.claims.every((c) => c.documents.every((d) => d.sent)));
      rows.push(batch.claims.find((c) => c.scenario === 'professional'));
    }
    assert.ok(rows[0].personId);
    assert.equal(new Set(rows.map((row) => row.personId)).size, 1);
    return await task({ store, worker, rows, ids });
  } finally {
    await worker.close();
    await store.close();
  }
}
if (import.meta.main) {
  const count = Number(process.argv[2] ?? 15);
  assert.ok(Number.isSafeInteger(count) && count > 0 && count <= 100);
  const start = Date.now();
  await sandbox(async (lab) =>
    stage(lab, count, async ({ store, worker, rows }) => {
      const intakeMs = Date.now() - start;
      for (let i = 0; i < rows.length; i += 3) {
        await Promise.all(
          rows.slice(i, i + 3).map(async (c) => {
            let version = c.version;
            for (const action of ['approve', 'reserve', 'initiate', 'settle']) {
              const attempts = await Promise.allSettled(
                Array.from({ length: 4 }, () =>
                  store.command({
                    id: c.id,
                    action,
                    version,
                    ...(action === 'settle'
                      ? { confirmedCents: 12500, bankReference: randomUUID() }
                      : {}),
                  }),
                ),
              );
              assert.equal(attempts.filter((r) => r.status === 'fulfilled').length, 1);
              for (const attempt of attempts)
                if (attempt.status === 'rejected') assert.match(attempt.reason.message, /STALE/);
              version++;
            }
          }),
        );
      }
      await worker.tick();
      const {
        rows: [summary],
      } = await lab.db.query(`SELECT
 (SELECT count(*)::int FROM local_claims) AS claims,
 (SELECT count(*)::int FROM claim_jobs WHERE status='DONE') AS priced,
 (SELECT count(*)::int FROM local_documents WHERE kind='835' AND sent_at IS NOT NULL) AS sent,
 (SELECT count(*)::int FROM dead_letters) AS dead,
 (SELECT sum(amount)::int FROM local_events WHERE action='SETTLE') AS cents`);
      assert.deepEqual(summary, {
        claims: 14 * count,
        priced: 11 * count,
        sent: count,
        dead: 0,
        cents: 12500 * count,
      });
      console.log(
        JSON.stringify({
          ...summary,
          contentionAttempts: count * 16,
          stale: count * 12,
          intakeMs,
          totalMs: Date.now() - start,
        }),
      );
    }),
  );
}
