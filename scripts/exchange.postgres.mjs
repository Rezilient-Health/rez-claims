import '../packages/db/tests/guard.mjs';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { createLocalClaims } from '@rez-claims/db';

import { exchangeWorker } from './exchange-worker.mjs';
import { fake } from './fake-s3.mjs';
test('isolated exchange holds on corruption, resumes with pinned versions and publishes only to the test transport', async (t) => {
  const url = process.env.DATABASE_URL;
  const target = new URL(url);
  assert.equal(target.pathname, '/claims_integration_test');
  assert.ok(['127.0.0.1', 'localhost', 'postgres'].includes(target.hostname));
  assert.equal(target.search, '');
  const db = new Client({ connectionString: url });
  await db.connect();
  const store = createLocalClaims(url);
  const id = randomUUID();
  const client = fake('archive');
  const service = () => exchangeWorker(url, id, client, {});
  let worker = service();
  t.after(async () => {
    await worker.close();
    await store.close();
    try {
      await db.query('BEGIN');
      await db.query(
        'CREATE TEMP TABLE cleanup ON COMMIT DROP AS SELECT id,job_id,receipt_id FROM local_claims WHERE batch_id=$1',
        [id],
      );
      await db.query(
        'DELETE FROM audit_events WHERE entity_id IN (SELECT id FROM cleanup UNION SELECT job_id FROM cleanup UNION SELECT receipt_id FROM cleanup UNION SELECT id FROM local_documents WHERE claim_id IN (SELECT id FROM cleanup))',
      );
      for (const table of ['local_documents', 'local_events'])
        await db.query('DELETE FROM ' + table + ' WHERE claim_id IN (SELECT id FROM cleanup)');
      await db.query('DELETE FROM local_claims WHERE batch_id=$1', [id]);
      await db.query("DELETE FROM audit_events WHERE entity='local_batch' AND entity_id=$1", [id]);
      await db.query('DELETE FROM local_batches WHERE id=$1', [id]);
      await db.query('DELETE FROM dead_letters WHERE job_id IN (SELECT job_id FROM cleanup)');
      await db.query('DELETE FROM claim_jobs WHERE id IN (SELECT job_id FROM cleanup)');
      await db.query(
        'DELETE FROM inbound_files WHERE receipt_id IN (SELECT receipt_id FROM cleanup)',
      );
      await db.query('COMMIT');
    } finally {
      await db.end();
    }
  });

  const current = async () => (await store.list(undefined, id))[0];
  await worker.start('SETTLEMENT', true);
  assert.ok(!(await store.pending()).some((b) => b.id === id));
  await assert.rejects(
    store.command({ action: 'start', trigger: 'SETTLEMENT', empty: true, id }),
    /BATCH_CONFLICT/,
  );
  await assert.rejects(worker.tick(), /INTAKE_STOPPED/);
  assert.equal((await current()).claims.length, 0);
  assert.equal(client.keys.size, 2);
  await worker.close();
  worker = service();
  client.fault = undefined;
  await store.command({ action: 'retry', id });
  await worker.tick();
  const batch = await current();
  assert.equal(batch.ready, true);
  assert.equal(batch.s3Demo, true);
  assert.equal(batch.claims.length, 4);
  assert.equal(batch.objects.length, 24);
  assert.ok(batch.objects.every((o) => o.verified));
  assert.equal(client.keys.size, 24);
  assert.equal(batch.claims.filter((c) => c.claim === 'HELD').length, 2);
  const claim = async () => (await current()).claims.find((c) => c.scenario === 'professional');
  const move = async (action, extra = {}) => {
    const c = await claim();
    await store.command({ action, id: c.id, version: c.version, ...extra });
  };
  for (const action of ['approve', 'reserve', 'replenish', 'reserve', 'initiate'])
    await move(action);
  await move('settle', { confirmedCents: 12500, bankReference: randomUUID() });
  assert.equal((await claim()).remit, 'READY');
  assert.ok(
    !(await store.unsent()).some(
      (d) => d.claim_id === batch.claims.find((c) => c.scenario === 'professional').id,
    ),
  );
  const unsent = (await claim()).documents.find((d) => d.kind === '835');
  await assert.rejects(store.sent(unsent.id, '0'.repeat(64)));
  const beforePickup = createLocalClaims(url, id);
  try {
    const [intent] = await beforePickup.unsent();
    const { createHash } = await import('node:crypto');
    await assert.rejects(
      beforePickup.sent(
        intent.id,
        createHash('sha256').update(JSON.stringify(intent.payload)).digest('hex'),
      ),
    );
  } finally {
    await beforePickup.close();
  }
  const retry = async () => {
    const c = await claim();
    const d = c.documents.find((d) => d.failedAt);
    const command = {
      action: 'retry_exchange',
      id: c.id,
      version: c.version,
      documentId: d.id,
      failedAt: d.failedAt,
    };
    await assert.rejects(store.command({ ...command, documentId: randomUUID() }), /NOT_FAILED/);
    await store.command(command);
    await assert.rejects(store.command(command), /NOT_FAILED/);
  };
  client.fault = 'collision';
  await worker.tick();
  assert.equal((await claim()).remit, 'READY');
  assert.ok((await claim()).documents.find((d) => d.kind === '835').failed);
  client.fault = undefined;
  await worker.tick();
  assert.equal((await claim()).remit, 'READY');
  await retry();
  client.fault = 'pickup';
  await worker.tick();
  assert.equal(client.keys.size, 25);
  assert.equal((await claim()).remit, 'READY');
  client.fault = undefined;
  await retry();
  await worker.tick();
  await worker.tick();
  assert.equal(client.keys.size, 25);
  assert.equal((await claim()).remit, 'SENT');
  const output = [...client.keys.keys()].find((k) => k.includes('/835-'));
  assert.equal(JSON.parse(client.keys.get(output)).amount, 12500);

  const sent = await claim();
  const doc = sent.documents.find((d) => d.kind === '835');
  const ack = {
    action: 'acknowledge',
    id: sent.id,
    documentId: doc.id,
    response: '999_ACCEPTED',
    version: sent.version,
  };
  await store.command(ack);
  await store.command(ack);
  await assert.rejects(store.command({ ...ack, response: 'TA1_REJECTED' }), /CONFLICTING_RESPONSE/);
  await assert.rejects(move('reconcile'));
  const scoped = createLocalClaims(url, id);
  try {
    await assert.rejects(
      scoped.command({ ...ack, version: (await claim()).version }),
      /UNVERIFIED_RESPONSE/,
    );
  } finally {
    await scoped.close();
  }
  client.fault = 'archive';
  await worker.tick();
  assert.equal((await claim()).remit, 'SENT');
  assert.ok((await claim()).documents.some((d) => d.responseFailed));
  await retry();
  await worker.close();
  worker = service();
  client.fault = undefined;
  await worker.tick();
  await worker.tick();
  assert.equal((await claim()).remit, 'ACKNOWLEDGED');
  assert.equal(client.keys.size, 29);
  await move('reconcile');
  assert.equal((await claim()).payment, 'RECONCILED');

  for (const [scenario, response] of [
    ['facility', 'TA1_REJECTED'],
    ['possible-duplicate', '999_REJECTED'],
  ]) {
    const act = async (action, extra = {}) => {
      const row = (await current()).claims.find((c) => c.scenario === scenario);
      await store.command({ id: row.id, version: row.version, action, ...extra });
    };
    if (scenario === 'possible-duplicate') await act('resolve');
    for (const a of ['approve', 'reserve', 'initiate']) await act(a);
    await act('settle', {
      bankReference: randomUUID(),
      confirmedCents: scenario === 'facility' ? 40000 : 12500,
    });
    await worker.tick();
    const before = (await current()).claims.find((c) => c.scenario === scenario);
    await act('acknowledge', {
      response,
      documentId: before.documents.find((d) => d.kind === '835').id,
    });
    await worker.tick();
    const after = (await current()).claims.find((c) => c.scenario === scenario);
    assert.equal(after.remit, 'REJECTED');
    await assert.rejects(act('reconcile'));
  }
});
