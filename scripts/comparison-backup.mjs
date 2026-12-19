import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { priorNotes } from '@rez-claims/contracts';

const pair = async (store, batch) => {
  const [run] = await store.list(undefined, batch);
  const current = run.claims.find((c) => c.scenario === 'possible-duplicate');
  const prior = run.claims.find((c) => c.scenario === 'professional');
  assert.equal(current.duplicateOf, prior.id);
  assert.equal(current.claim, 'HELD');
  assert.equal(current.payment, 'NONE');
  assert.equal(current.remit, 'NONE');
  return { current, prior };
};

export async function stageComparison(store, batch) {
  const { current, prior } = await pair(store, batch);
  const reviewer = { role: 'reviewer', employeeId: randomUUID() };
  await store.command({
    action: 'review_update', id: current.id, version: current.version,
    operation: 'ASSIGN', owner: 'REVIEWER', note: priorNotes.UNCERTAIN,
    prior: { id: prior.id, version: prior.version, finding: 'UNCERTAIN' },
  }, reviewer.role, reviewer);
}

export async function comparisonDigest(db, store, batch) {
  const { current, prior } = await pair(store, batch);
  assert.equal(current.owner, 'REVIEWER');
  assert.equal(current.updates.length, 1);
  const [entry] = current.updates;
  assert.equal(entry.comparisonStatus, 'VERIFIED');
  assert.equal(entry.comparison.finding, 'UNCERTAIN');
  assert.equal(entry.comparison.prior.id, prior.id);
  assert.equal(entry.comparison.current.id, current.id);
  const audit = async (search) => (await store.audit({ search })).rows.filter((e) => e.comparisonStatus);
  const events = await audit(current.id);
  assert.equal(events.length, 1);
  assert.deepEqual(await audit(prior.id), events);
  const [event] = events;
  assert.equal(event.comparisonStatus, 'VERIFIED');
  assert.deepEqual(event.comparison, entry.comparison);
  assert.equal(event.employee_role, 'reviewer');
  assert.ok(event.employee_id);
  assert.equal(event.at, entry.at);
  const { rows } = await db.query(
    'SELECT * FROM local_comparison_audit WHERE claim_id=$1', [current.id]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].event_id, event.id);
  assert.equal(rows[0].revision, entry.revision);
  assert.equal(rows[0].employee_id, event.employee_id);
  assert.deepEqual(rows[0].evidence, entry.comparison);
  const result = await store.priorClaims({ id: current.id, search: prior.id });
  assert.equal(result.candidates.length, 0);
  // The separate manifest only needs a fingerprint, never the claim snapshots.
  return createHash('sha256').update(JSON.stringify([entry, event, rows[0]])).digest('hex');
}
