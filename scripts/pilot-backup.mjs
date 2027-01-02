import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// Only the disposable pilot database. Capture every row, including extra
// batches, rejected submissions and records outside the payment register.
// The v13–15 archive format depends on this exact order.
const archiveTables = [
  'inbound_files',
  'claim_jobs',
  'local_batches',
  'local_claims',
  'local_mixed_claims',
  'local_mixed_people',
  'local_events',
  'local_documents',
  'local_ledger_entries',
  'local_bank_dispatch',
  'local_reservation_groups',
  'local_review_actions',
  'audit_events',
];

export async function pilotSnapshot(db, { allTables = false, version = 15 } = {}) {
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    await db.query("SET LOCAL TIME ZONE 'UTC'");
    const snapshot = {};
    const tables = allTables
      ? (
          await db.query(`SELECT tablename FROM pg_catalog.pg_tables
          WHERE schemaname = 'public' ORDER BY tablename COLLATE "C"`)
        ).rows.map((r) => r.tablename)
      : archiveTables;
    for (const name of archiveTables) assert.ok(tables.includes(name));
    for (const table of tables) {
      assert.match(table, /^[a-z_][a-z0-9_]*$/i);
      const { rows } = await db.query(`SELECT to_jsonb(t) AS record FROM public."${table}" t`);
      snapshot[table] = rows.map(({ record }) => record);
    }
    assert.equal(snapshot.local_claims.length, 14);
    if (version >= 3) assert.equal(snapshot.local_mixed_claims.length, 12);
    // scheduledTick refreshes its heartbeat every 15 seconds. Check its bounds
    // separately and pin every scheduling field, including the next run time.
    if (allTables) {
      assert.equal(snapshot.local_intake.length, 1);
      const [intake] = snapshot.local_intake;
      if (intake.heartbeat !== null) assert.ok(Date.parse(intake.heartbeat) <= Date.now());
      delete intake.heartbeat;
    }
    return snapshot;
  } finally {
    await db.query('ROLLBACK');
  }
}

export function pilotDigest(snapshot) {
  const hash = createHash('sha256');
  for (const table of Object.keys(snapshot)) {
    hash.update(table + '\n');
    for (const record of snapshot[table].map((r) => JSON.stringify(r)).sort())
      hash.update(record + '\n');
  }
  return hash.digest('hex');
}

// Undo only the expected publication in memory. The second pass must
// preserve even the generated event IDs and timestamps from the first.
export function beforePublication(snapshot, settlement) {
  const copy = structuredClone(snapshot);
  const doc = copy.local_documents.find((d) => d.id === settlement.document);
  assert.ok(
    doc?.kind === '835' && doc.sent_at && !doc.failed_at && doc.sha256 === settlement.content,
  );
  const claim = copy.local_claims.find((c) => c.id === doc.claim_id);
  assert.ok(claim?.scenario === 'professional' && claim.remit_state === 'SENT');
  function removeWorkerEvent(rows, matches) {
    const events = rows.filter(matches);
    assert.equal(events.length, 1);
    const [event] = events;
    assert.equal(event.actor, 'worker');
    assert.ok(event.id && event.at);
    rows.splice(rows.indexOf(event), 1);
    return event;
  }
  const sent = removeWorkerEvent(
    copy.local_events,
    (e) => e.claim_id === claim.id && e.action === 'REMITTANCE_SENT',
  );
  assert.equal(sent.revision, claim.version);
  for (const field of [
    'actor_id',
    'amount',
    'bank_reference',
    'resolution',
    'consumed_at',
    'evidence_ref',
  ])
    assert.equal(sent[field], null);
  for (const [entity, id, action] of [
    ['local_claim', claim.id, 'REMITTANCE_SENT'],
    ['local_document', doc.id, 'LOCAL_PUBLICATION'],
  ]) {
    const event = removeWorkerEvent(
      copy.audit_events,
      (e) => e.entity === entity && e.entity_id === id && e.action === action,
    );
    for (const field of ['employee_id', 'employee_role', 'review_revision', 'review_digest'])
      assert.equal(event[field], null);
  }
  doc.sent_at = doc.sha256 = null;
  claim.version--;
  claim.remit_state = 'READY';
  return pilotDigest(copy);
}
