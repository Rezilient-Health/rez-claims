import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Client } from 'pg';
import { createJobStore, jobKey, nextControl } from '@rez-claims/db';

test('queue races, lease fencing, transactional control numbers, rollback and dead letters', async (t) => {
  const url = process.env.DATABASE_URL!;
  const target = new URL(url);
  assert.equal(target.pathname, '/claims_integration_test');
  assert.ok(['localhost', '127.0.0.1', 'postgres'].includes(target.hostname));
  assert.equal(target.search, '');
  const client = new Client({ connectionString: url });
  await client.connect();
  const policy = { maxAttempts: 3, backoffMs: 30000, maxDelayMs: 60000, staleMs: 60000 };
  const store = createJobStore(url, policy);
  const scope = randomUUID();
  const keys = [1, 2, 3].map((i) => jobKey(scope, 'TX', String(i)));
  t.after(async () => {
    await store.close();
    try {
      await client.query('ROLLBACK');
      for (const table of ['audit_events', 'dead_letters']) {
        const col = table === 'audit_events' ? 'entity_id' : 'job_id';
        await client.query(
          'DELETE FROM ' +
            table +
            ' WHERE ' +
            col +
            ' IN (SELECT id FROM claim_jobs WHERE idempotency_key=ANY($1::bpchar[]))',
          [keys],
        );
      }
      await client.query('DELETE FROM claim_jobs WHERE idempotency_key=ANY($1::bpchar[])', [keys]);
      await client.query('DELETE FROM control_number_sequences WHERE scope=$1', [scope]);
    } finally {
      await client.end();
    }
  });
  assert.notEqual(jobKey(scope, 'A:B', 'C'), jobKey(scope, 'A', 'B:C'));
  await assert.rejects(store.enqueue('unsafe'), /INVALID_JOB_KEY/);
  const [a, b] = await Promise.all([store.enqueue(keys[0]!), store.enqueue(keys[0]!)]);
  assert.equal(a, b);
  const second = await store.enqueue(keys[1]!);
  await client.query('BEGIN');
  await client.query('SELECT id FROM claim_jobs WHERE id=$1 FOR UPDATE', [a]);
  const job = await store.take(randomUUID());
  assert.equal(job?.id, second);
  await client.query('COMMIT');
  const claims = await Promise.all([store.take(randomUUID()), store.take(randomUUID())]);
  const first = claims.find(Boolean)!;
  assert.equal(first.id, a);
  assert.equal(claims.filter(Boolean).length, 1);
  await assert.rejects(
    store.complete(first, async (tx) => {
      assert.equal(await nextControl(tx, scope, 2n), 1n);
      throw new Error('ROLLBACK_TEST');
    }),
    /ROLLBACK_TEST/,
  );
  const results = await Promise.all(
    [first, job!].map((j) => store.complete(j, (tx) => nextControl(tx, scope, 2n))),
  );
  assert.deepEqual(results.sort(), [1n, 2n]);
  await assert.rejects(
    store.complete(first, async () => {}),
    /STALE_LEASE/,
  );
  assert.equal(await store.enqueue(keys[0]!), a);
  assert.equal(await store.take(randomUUID()), undefined);
  const id = await store.enqueue(keys[2]!);
  const worker = randomUUID();
  // Exit a separate process inside the completion transaction. PostgreSQL must
  // discard its control increment and leave the committed lease recoverable.
  const child = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import {createJobStore,nextControl} from '@rez-claims/db';
    const store=createJobStore(process.env.DATABASE_URL,JSON.parse(process.env.TEST_POLICY));
    const job=await store.take(process.env.TEST_WORKER);
    if(job?.id!==process.env.TEST_JOB) process.exit(1);
    await store.complete(job,async tx=>{
      await nextControl(tx,process.env.TEST_SCOPE,3n);
      process.exit(73);
    });
  `,
    ],
    {
      timeout: 15000,
      env: {
        ...process.env,
        TEST_JOB: id,
        TEST_POLICY: JSON.stringify(policy),
        TEST_WORKER: worker,
        TEST_SCOPE: scope,
      },
    },
  );
  assert.equal(child.status, 73);
  const attempt = (
    await client.query('SELECT id,lease FROM claim_jobs WHERE id=$1 AND status=$2 FOR UPDATE', [
      id,
      'RUNNING',
    ])
  ).rows[0];
  assert.equal(
    (await client.query('SELECT last_value FROM control_number_sequences WHERE scope=$1', [scope]))
      .rows[0].last_value,
    '2',
  );
  assert.equal(attempt?.id, id);
  await assert.rejects(
    store.complete(attempt!, (tx) => nextControl(tx, scope, 2n)),
    /CONTROL_EXHAUSTED/,
  );
  assert.equal(await store.recoverOne(), null);
  await client.query("UPDATE claim_jobs SET locked_at=now()-interval '1 hour' WHERE id=$1", [id]);
  assert.equal(await store.recoverOne(), 'READY');
  assert.equal(await store.take(worker), undefined);
  const due = async (delay: number) => {
    const { rows } = await client.query(
      'SELECT extract(epoch from next_attempt_at-now()::timestamptz(3)) AS wait FROM claim_jobs WHERE id=$1',
      [id],
    );
    assert.ok(Number(rows[0].wait) > delay - 10 && Number(rows[0].wait) <= delay);
    await client.query(
      "UPDATE claim_jobs SET next_attempt_at=date_trunc('milliseconds',now()) WHERE id=$1",
      [id],
    );
  };
  await due(30);
  const retry = await store.take(worker);
  assert.equal(retry?.attempts, 2);
  await assert.rejects(store.fail(attempt!), /STALE_LEASE/);
  await assert.rejects(
    store.complete(attempt!, async () => {}),
    /STALE_LEASE/,
  );
  assert.equal(await store.fail(retry!), 'READY');
  await due(60);
  const last = await store.take(worker);
  assert.equal(await store.fail(last!), 'DEAD');
  assert.equal(await store.take(worker), undefined);
  assert.ok((await store.pendingAlerts()).some((row) => row.job_id === id));
  assert.equal((await store.markAlerted(id)).count, 1);
  assert.equal((await store.markAlerted(id)).count, 0);
  const events = await client.query('SELECT action FROM audit_events WHERE entity_id=$1', [id]);
  assert.deepEqual(events.rows.map((row) => row.action).sort(), [
    'JOB_ALERTED',
    'JOB_DEAD',
    'JOB_QUEUED',
    'JOB_RECOVERED',
    'JOB_RETRY',
    'JOB_STARTED',
    'JOB_STARTED',
    'JOB_STARTED',
  ]);
  await assert.rejects(client.query("UPDATE claim_jobs SET status='READY' WHERE id=$1", [id]), {
    code: '23514',
  });
});
