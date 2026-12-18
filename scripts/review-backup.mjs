import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { investigationDraft } from '@rez-claims/contracts';

const held = async (store, batch) =>
  (await store.list(undefined, batch))[0].claims.find((c) => c.scenario === 'unlisted');

export async function stageReview(store, batch) {
  for (const role of ['reviewer', 'pricing']) {
    const c = await held(store, batch);
    const draft = investigationDraft(c.reasons, c.escalated, c.owner);
    assert.ok(draft);
    await store.command(
      {
        action: 'review_update',
        id: c.id,
        version: c.version,
        ...draft,
        investigation: {
          source: c.submission.source.sha256,
          roster: c.review.roster,
          schedule: c.review.schedule,
        },
      },
      role,
    );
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
      count(*) FILTER (WHERE actor='simulated pricing' AND action='REVIEW_NOTE')::int AS notes
    FROM audit_events WHERE entity='local_claim' AND entity_id=$1
      AND (starts_with(action,'REVIEW_') OR action='ESCALATION_TRANSFERRED')`,
    [c.id],
  );
  assert.ok(row.total === 3 && row.holds === 1 && row.referrals === 1 && row.notes === 1);
  return createHash('sha256')
    .update(JSON.stringify([c.id, c.receipt, c.version, c.reasons, row.actions, row.audit]))
    .digest('hex');
}
