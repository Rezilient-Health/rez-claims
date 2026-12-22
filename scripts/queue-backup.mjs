import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createJobStore, jobKey, nextControl } from '@rez-claims/db';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../packages/db/dist/generated/prisma/client.js';

const scope = 'SYN-RECOVERY-835';
const key = jobKey('SYN-RECOVERY', 'SYN-TX', 'SYN-EXHAUSTED');
const policy = { maxAttempts: 1, backoffMs: 1000, maxDelayMs: 1000, staleMs: 60000 };

async function controls(url, task) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    await db.$transaction(task);
  } finally {
    await db.$disconnect();
  }
}

// Dedicated synthetic job and sequence, separate from the 14 priced submissions.
export async function stageQueue({ url }) {
  const queue = createJobStore(url, policy);
  try {
    const id = await queue.enqueue(key);
    const lease = await queue.take(randomUUID(), id);
    assert.equal(await queue.fail(lease), 'DEAD');
    assert.equal((await queue.pendingAlerts())[0].job_id, id);
  } finally {
    await queue.close();
  }
  await controls(url, async (tx) => {
    assert.equal(await nextControl(tx, scope, 999999999n), 1n);
    assert.equal(await nextControl(tx, scope, 999999999n), 2n);
  });
}

// Use text for bigint counters and UTC epoch values for timestamps. Do not
// round through JavaScript numbers or record the source rows in the manifest.
export async function queueDigest(db) {
  const { rows } = await db.query(`
    SELECT 'control' AS kind, scope AS id, last_value::text AS value, NULL AS alerted
    FROM control_number_sequences
    UNION ALL
    SELECT 'failure', job_id::text, extract(epoch FROM created_at)::text,
      extract(epoch FROM alerted_at)::text FROM dead_letters
    ORDER BY kind,id`);
  assert.ok(rows.some((r) => r.kind === 'control' && r.id === scope && r.value === '2'));
  const unmatched = await db.query(`
    SELECT j.id FROM claim_jobs j FULL JOIN dead_letters d ON d.job_id=j.id
    WHERE j.id IS NULL OR ((j.status='DEAD') <> (d.job_id IS NOT NULL))`);
  assert.equal(unmatched.rowCount, 0);
  const sample = await db.query(`
    SELECT j.id FROM claim_jobs j JOIN dead_letters d ON d.job_id=j.id
    WHERE j.idempotency_key=$1 AND j.status='DEAD' AND j.attempts=j.max_attempts
      AND d.alerted_at IS NULL`, [key]);
  assert.equal(sample.rowCount, 1);
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

export async function verifyQueue(target, expected) {
  assert.equal(await queueDigest(target.db), expected);
  // Only probe a disposable restore. A committed increment would lose the
  // exact pre-restart state that this verification is intended to preserve.
  const rollback = Error('ROLLBACK_CONTROL_PROBE');
  await assert.rejects(controls(target.url, async (tx) => {
    assert.equal(await nextControl(tx, scope, 999999999n), 3n);
    throw rollback;
  }), (error) => error === rollback);
  assert.equal(await queueDigest(target.db), expected);
}
