import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';

// Introduce a discrepancy only in the disposable, stopped rehearsal source.
// Correct the pending file before taking the backup, retaining the observation.
export async function stageServiceReview(db, store, batch) {
  const [doc] = await store.unsent();
  assert.equal(doc.kind, '835');
  const changed = structuredClone(doc.payload);
  changed.lines[0].paid++;
  changed.lines[0].adjustment--;
  const replace = payload => db.query('UPDATE local_documents SET payload=$1 WHERE id=$2', [payload, doc.id]);
  await replace(changed);
  try {
    const [run] = await store.list(undefined, batch);
    const claim = run.claims.find(c => c.id === doc.claim_id);
    assert.ok(claim.serviceReviewKey);
    await store.operate({
      action: 'review_services', id: claim.id, version: claim.version,
      evidenceKey: claim.serviceReviewKey, confirmed: true,
    }, { role: 'admin', employeeId: randomUUID() });
  } finally {
    await replace(doc.payload);
  }
}

export async function serviceDigest(db, store, batch) {
  const [run] = await store.list(undefined, batch);
  const claim = run.claims.find(c => c.scenario === 'professional');
  assert.deepEqual(claim.serviceReviews?.map(r => r.current), [false]);
  const { rows } = await db.query(`
    SELECT r.*, a.entity, a.entity_id, a.action, a.actor, a.employee_id, a.employee_role,
           extract(epoch from a.at)::text AS audit_time
      FROM local_service_reviews r JOIN audit_events a ON a.id=r.event_id
     ORDER BY r.event_id`);
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.equal(row.claim_id, claim.id);
  assert.equal(row.event_id, claim.serviceReviews[0].eventId);
  assert.equal(row.document_id, claim.documents.find(d => d.kind === '835').id);
  assert.equal(row.employee_role, 'admin');
  assert.ok(row.employee_id);
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}
