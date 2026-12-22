import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { investigationDraft, savedSpecialistFinding } from '@rez-claims/contracts';

const held = async (store, batch) =>
  (await store.list(undefined, batch))[0].claims.find((c) => c.scenario === 'unlisted');

async function signedDraft(store, c, role) {
  const reviewId = randomUUID();
  const draft = assisted(c);
  await store.command({
    action: 'investigation_step', id: c.id, version: c.version,
    reviewId, step: 'REVIEWED', evidence: draft.investigation,
  }, role);
  return { ...draft, reviewId };
}
export async function stageReview(store, batch) {
  for (const role of ['reviewer', 'pricing']) {
    const c = await held(store, batch);
    await store.command({
      action: 'review_update', id: c.id, version: c.version,
      ...await signedDraft(store, c, role),
    }, role);
  }
}

// Check the reviewer-facing view and fingerprint the persisted actions and audit
// records independently. Only the digest goes into the separate manifest.
export async function reviewDigest(db, store, batch) {
  const c = await held(store, batch);
  assert.ok(c.escalated && c.owner === 'PRICING' && c.claim === 'HELD');
  assert.ok(c.payment === 'NONE' && c.remit === 'NONE');
  assert.equal(c.updates.length, 2);
  for (const [i, action] of ['ESCALATE', 'NOTE'].entries()) {
    const u = c.updates[i];
    assert.equal(u.revision, c.version - 1 + i);
    assert.equal(u.action, action);
    assert.equal(u.owner, 'PRICING');
    assert.equal(u.acting_role, i ? 'PRICING' : 'REVIEWER');
    assert.deepEqual(u.investigation, {
      source: c.submission.source.sha256,
      roster: c.review.roster,
      schedule: c.review.schedule,
    });
  }
  return fingerprint(db, c, 'pricing');
}

async function fingerprint(db, c, team) {
  const {
    rows: [row],
  } = await db.query(
    `
    SELECT
      (SELECT jsonb_agg(jsonb_build_array(revision, actor_id, acting_role, owner, action, note,
          investigation, proposal, at AT TIME ZONE 'UTC') ORDER BY revision)::text
       FROM local_review_actions WHERE claim_id=$1) AS actions,
      jsonb_agg(jsonb_build_array(id, employee_id, employee_role, actor, action,
          at AT TIME ZONE 'UTC') ORDER BY id)::text AS audit,
      count(*)::int AS total,
      count(*) FILTER (WHERE actor='worker' AND action='REVIEW_HELD')::int AS holds,
      count(*) FILTER (WHERE actor='simulated reviewer' AND action='REVIEW_ESCALATE')::int AS referrals,
      count(*) FILTER (WHERE actor=$2 AND action='REVIEW_NOTE')::int AS notes,
      count(*) FILTER (WHERE actor='simulated benefits' AND action='ESCALATION_TRANSFERRED')::int AS outbound,
      count(*) FILTER (WHERE actor='simulated pricing' AND action='ESCALATION_TRANSFERRED')::int AS inbound
    FROM audit_events WHERE entity='local_claim' AND entity_id=$1
      AND (starts_with(action,'REVIEW_') OR action='ESCALATION_TRANSFERRED')`,
    [c.id, 'simulated ' + team],
  );
  assert.equal(row.total, c.updates.length + 1);
  assert.equal(row.holds, 1);
  assert.equal(row.referrals, 1);
  assert.equal(row.notes, team === 'pricing' ? 1 : 2);
  assert.equal(row.outbound, team === 'pricing' ? 0 : 1);
  assert.equal(row.inbound, team === 'pricing' ? 0 : 1);
  return createHash('sha256')
    .update(JSON.stringify([c.id, c.receipt, c.version, c.reasons, row.actions, row.audit]))
    .digest('hex');
}

const provider = async (store, batch) =>
  (await store.list(undefined, batch))[0].claims.find((c) => c.scenario === 'unknown-provider');

const followUp = [
  ['REVIEWER', 'ESCALATE', 'BENEFITS'],
  ['BENEFITS', 'NOTE', 'BENEFITS'],
  ['BENEFITS', 'NOTE', 'BENEFITS', 'Awaiting the dated provider roster.'],
  ['BENEFITS', 'ASSIGN', 'PRICING', 'Check whether pricing can proceed.'],
  ['PRICING', 'ASSIGN', 'BENEFITS', 'Keep on hold until roster verification.'],
];

function assisted(c) {
  const plan = investigationDraft(c.reasons, c.escalated, c.owner);
  assert.ok(plan);
  return {
    ...plan,
    investigation: {
      source: c.submission.source.sha256,
      roster: c.review.roster,
      schedule: c.review.schedule,
    },
  };
}

export async function stageFollowUp(store, batch) {
  for (const [actor, operation, owner, note] of followUp) {
    const c = await provider(store, batch);
    await store.command(
      {
        action: 'review_update',
        id: c.id,
        version: c.version,
        ...(note ? { operation, owner, note } : await signedDraft(store, c, actor.toLowerCase())),
      },
      actor.toLowerCase(),
    );
  }
}

export async function followUpDigest(db, store, batch) {
  const c = await provider(store, batch);
  assert.ok(c.escalated && c.owner === 'BENEFITS' && c.claim === 'HELD');
  assert.ok(c.payment === 'NONE' && c.remit === 'NONE');
  assert.equal(c.updates.length, followUp.length);
  const { investigation } = assisted(c);
  for (const [index, [actor, action, owner, manual]] of followUp.entries()) {
    const u = c.updates[index];
    assert.equal(u.revision, c.version - followUp.length + index + 1);
    assert.equal(u.action, action);
    assert.equal(u.owner, owner);
    assert.equal(u.acting_role, actor);
    assert.equal(u.note, manual ?? investigationDraft(c.reasons, index === 1, owner).note);
    assert.deepEqual(u.investigation, manual ? null : investigation);
  }
  assert.equal(savedSpecialistFinding(c.updates, c.owner, investigation), c.updates[1]);
  return fingerprint(db, c, 'benefits');
}

// Only called inside the disposable restore. A stale revision would not test the duplicate gate.
export async function verifyFollowUp(db, store, manifest) {
  const { batch, followUp: expected } = manifest;
  assert.equal(await followUpDigest(db, store, batch), expected);
  const c = await provider(store, batch);
  const command = { action: 'review_update', id: c.id, version: c.version, reviewId: randomUUID(), ...assisted(c) };
  await assert.rejects(store.command(command, 'pricing'), /ROLE_DENIED/);
  await assert.rejects(store.command(command, 'benefits'), /INVALID_REVIEW_UPDATE/);
  assert.equal(await followUpDigest(db, store, batch), expected);
}

// Version 12 seals the whole drill, including links outside the sampled holds.
// This fresh drill contains no legacy reviews. Missing either side fails verification.
export async function reviewLinksDigest(db) {
  const { rows } = await db.query(`
    SELECT coalesce(r.audit_expected AND r.at=e.at
      AND e.entity='local_claim' AND e.actor='simulated '||lower(r.acting_role)
      AND (e.employee_id IS NULL)=(e.employee_role IS NULL)
      AND e.review_digest=review_fingerprint(r,e)
      AND (r.action<>'RETURN' OR f.event_id=e.id),false) AS valid,
      r.claim_id, r.revision, e.id, e.review_digest, f.event_id
    FROM local_review_actions r
    FULL JOIN audit_events e ON e.entity_id=r.claim_id AND e.review_revision=r.revision
    LEFT JOIN local_review_confirmations f ON f.claim_id=r.claim_id AND f.revision=r.revision
    WHERE r.claim_id IS NOT NULL OR e.review_revision IS NOT NULL OR e.review_digest IS NOT NULL
    ORDER BY r.claim_id,r.revision`);
  assert.ok(rows.length >= 2 && rows.every(row => row.valid), 'Incomplete review links');
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}
