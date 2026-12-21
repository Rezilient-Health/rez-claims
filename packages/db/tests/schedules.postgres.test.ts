import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Client } from 'pg';
import { createScheduleStore } from '@rez-claims/db';

test('proposal import validates the entire version and cannot authorize rates', async (t) => {
  const url = process.env.DATABASE_URL!;
  const target = new URL(url);
  assert.equal(target.pathname, '/claims_integration_test');
  assert.ok(['localhost', '127.0.0.1', 'postgres'].includes(target.hostname));
  assert.equal(target.search, '');
  const client = new Client({ connectionString: url });
  await client.connect();
  const store = createScheduleStore(url, 'synthetic-fixtures');
  const version = randomUUID();
  t.after(async () => {
    await store.close();
    try {
      for (const sql of [
        'DELETE FROM audit_events WHERE entity_id',
        'DELETE FROM fee_schedule_entries WHERE schedule_id',
      ]) {
        await client.query(sql + ' IN (SELECT id FROM fee_schedules WHERE version=$1)', [version]);
      }
      await client.query('DELETE FROM fee_schedules WHERE version=$1', [version]);
    } finally {
      await client.end();
    }
  });
  const line = {
    id: 'sample',
    setting: 'PROFESSIONAL',
    codeSystem: 'TEST',
    codeStart: 'T01',
    codeEnd: 'T09',
    basis: 'PER_UNIT',
    rateCents: 100,
    percentBps: null,
    modifiers: [],
  };
  const schedule = {
    version,
    status: 'PROPOSED',
    signedBy: null,
    sourceDocRef: 'fixture',
    sourceSha256: 'a'.repeat(64),
    effectiveFrom: '2026-01-01',
    effectiveThrough: '2026-12-31',
    entries: [line],
  };
  for (const invalid of [
    { entries: [line, line] },
    { entries: [{ ...line, rateCents: 1.01 }] },
    { entries: [{ ...line, percentBps: 100 }] },
    { entries: [{ ...line, codeEnd: 'T00' }] },
    { effectiveThrough: '2026-02-30' },
    { status: 'SIGNED' },
  ]) {
    await assert.rejects(store.importProposal({ ...schedule, ...invalid }), /INVALID_SCHEDULE/);
  }
  await assert.rejects(
    store.importProposal({ ...schedule, status: 'SIGNED', signedBy: 'synthetic' }),
    /HUMAN_SIGN_OFF_REQUIRED/,
  );
  const [id, replay] = await Promise.all([
    store.importProposal(schedule),
    store.importProposal(schedule),
  ]);
  assert.equal(id, replay);
  await assert.rejects(
    store.importProposal({ ...schedule, sourceDocRef: 'different' }),
    /VERSION_CONFLICT/,
  );
  assert.equal(
    (await client.query('SELECT * FROM audit_events WHERE entity_id=$1', [id])).rowCount,
    1,
  );
  assert.equal(await store.effectiveSigned(schedule.effectiveFrom), null);
  // Only the isolated fixture can represent a signed schedule. No approval API.
  await client.query(
    "UPDATE fee_schedules SET status='SIGNED',signed_by='test-fixture' WHERE id=$1",
    [id],
  );
  for (const day of [schedule.effectiveFrom, schedule.effectiveThrough]) {
    const found = await store.effectiveSigned(day);
    assert.equal(found?.id, id);
    assert.equal(found?.entries.length, 1);
    assert.equal(found?.source_sha256, schedule.sourceSha256);
  }
  assert.equal(await store.effectiveSigned('2027-01-01'), null);
  await assert.rejects(store.effectiveSigned('2026-02-30'), /INVALID_SERVICE_DATE/);
});
