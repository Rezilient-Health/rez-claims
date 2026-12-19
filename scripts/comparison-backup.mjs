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

export async function stageReassessment(store, batch) {
  const { current, prior } = await pair(store, batch);
  const [original] = current.updates;
  assert.equal(original.comparisonStatus, 'HISTORICAL');
  const reviewer = { role: 'reviewer', employeeId: randomUUID() };
  await store.command({
    action: 'review_update', id: current.id, version: current.version,
    operation: 'NOTE', owner: 'REVIEWER', note: priorNotes.RELATED,
    prior: { id: prior.id, version: prior.version, finding: 'RELATED', reassesses: original.revision },
  }, reviewer.role, reviewer);
}

export async function comparisonDigest(db, store, batch, version = 8) {
  const { current, prior } = await pair(store, batch);
  const count = version >= 8 ? 2 : 1;
  assert.equal(current.owner, 'REVIEWER');
  assert.equal(current.updates.length, count);
  const [original, latest] = current.updates;
  assert.equal(original.comparisonStatus, count === 2 ? 'HISTORICAL' : 'VERIFIED');
  assert.equal(original.comparison.finding, 'UNCERTAIN');
  if (count === 2) {
    assert.equal(original.reassessedBy, latest.revision);
    assert.equal(original.comparison.prior.payment, 'NONE');
    assert.equal(latest.comparisonStatus, 'VERIFIED');
    assert.equal(latest.comparison.reassesses, original.revision);
    assert.equal(latest.comparison.prior.payment, 'SETTLED');
    assert.equal(latest.comparison.finding, 'RELATED');
  }
  const audit = async (search) => (await store.audit({ search })).rows.filter((e) => e.comparisonStatus);
  const events = await audit(current.id);
  assert.equal(events.length, count);
  assert.deepEqual(await audit(prior.id), events);
  const { rows } = await db.query(
    'SELECT * FROM local_comparison_audit WHERE claim_id=$1 ORDER BY revision', [current.id]);
  assert.equal(rows.length, count);
  const evidence = [];
  for (const [index, entry] of current.updates.entries()) {
    const row = rows[index];
    const event = events.find((e) => e.id === row.event_id);
    assert.ok(event);
    assert.equal(entry.comparison.prior.id, prior.id);
    assert.equal(entry.comparison.current.id, current.id);
    assert.equal(event.comparisonStatus, entry.comparisonStatus);
    assert.deepEqual(event.comparison, entry.comparison);
    assert.equal(event.employee_role, 'reviewer');
    assert.ok(event.employee_id);
    assert.equal(event.at, entry.at);
    assert.equal(row.revision, entry.revision);
    assert.equal(row.employee_id, event.employee_id);
    assert.deepEqual(row.evidence, entry.comparison);
    // Publication can advance the live claim version without changing either finding.
    const { latestPrior, ...saved } = entry;
    if (latestPrior) {
      assert.equal(latestPrior.version, prior.version);
      assert.equal(latestPrior.state, prior.claim);
      assert.equal(latestPrior.payment, prior.payment);
    }
    evidence.push(saved, event, row);
  }
  const result = await store.priorClaims({ id: current.id, search: prior.id });
  assert.equal(result.candidates.length, 0);
  // Keep the original single-finding serialization for version 7 backups.
  return createHash('sha256').update(JSON.stringify(evidence)).digest('hex');
}
