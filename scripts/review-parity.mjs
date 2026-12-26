import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createLocalClaims } from '@rez-claims/db';
import { reviewDecision, nextComparison, returnedReferral } from '@rez-claims/contracts';
import { operatorLab } from './operator-lab.mjs';
import { stage } from './contention.mjs';
import { archiveDatabase, sandbox } from './recovery-lab.mjs';
const staff = { reviewer: randomUUID(), pricing: randomUUID(), benefits: randomUUID() };
const cases = [
  ['unlisted', 'PRICING', 'Obtain the effective schedule and recheck the service.'],
  ['below-rate', 'PRICING', 'Compare the charge with the allowance and billing policy.'],
  ['zero-pay', 'PRICING', 'Check the zero amount against the plan provisions.'],
  ['unknown-provider', 'BENEFITS', 'Obtain the provider roster for the service date.'],
  ['ineligible', 'BENEFITS', 'Check coverage against dated enrollment evidence.'],
];
// Restore one synthetic run per mode. Claim IDs, references, employee IDs and
// prior events must match exactly. New audit IDs and timestamps may differ.
const source = await sandbox(async (lab) => {
  const batch = await stage(lab, 1, async ({ ids }) => ids[0]);
  return { batch, dump: archiveDatabase('pg_dump', lab.name, ['-Fc', '--no-owner', '--no-acl']) };
});
function checkedDraft(c, name, operation, owner, evidence) {
  const input = {
    submitted: c.submission.lines,
    reasons: c.reasons,
    escalated: c.escalated,
    owner: c.owner,
    review: c.review,
    authorized: true,
    blocked: false,
    hasWork: false,
    pricingReturned: false,
  };
  const decision = reviewDecision(input);
  assert.equal(decision.kind, 'PROPOSE', name);
  assert.equal(reviewDecision({ ...input, authorized: false }).kind, 'WAIT_FOR_OWNER');
  assert.equal(reviewDecision({ ...input, blocked: true }).kind, 'MANUAL');
  assert.equal(nextComparison(decision, [], []), undefined);
  const sourceType =
    name === 'unknown-provider' ? 'roster' : name === 'ineligible' ? 'coverage' : 'rates';
  assert.equal(decision.evidence.source, sourceType);
  assert.equal(
    decision.evidence.reference,
    sourceType === 'rates' ? evidence.schedule : evidence.roster,
  );
  assert.deepEqual(
    decision.evidence.lines,
    c.submission.lines.map((l) => l.lineNo),
  );
  assert.deepEqual(
    decision.evidence.dates,
    c.submission.lines.map((l) => l.serviceDate),
  );
  const plan = decision.draft;
  assert.deepEqual([plan.operation, plan.owner], [operation, owner]);
  return plan;
}

async function checkAudit(db, done, specialist, mode, evidence) {
  const id = done.id;
  const audit = (
    await db.query(
      "SELECT action,employee_role,employee_id,review_revision FROM audit_events WHERE entity='local_claim' AND entity_id=$1 AND review_revision IS NOT NULL ORDER BY review_revision",
      [id],
    )
  ).rows;
  assert.deepEqual(
    audit.map((a) => a.action),
    ['REVIEW_ESCALATE', 'REVIEW_NOTE', 'REVIEW_RETURN'],
  );
  assert.deepEqual(
    audit.map((a) => a.employee_id),
    [staff.reviewer, staff[specialist], staff[specialist]],
  );
  assert.deepEqual(
    audit.map((a) => a.employee_role),
    ['reviewer', specialist, specialist],
  );
  assert.deepEqual(
    audit.map((a) => a.review_revision),
    done.updates.map((u) => u.revision),
  );
  assert.equal(done.updates.at(-1).confirmation.event.employee_id, staff[specialist]);
  for (const u of done.updates.slice(0, 2))
    assert.deepEqual(u.investigation, mode === 'accepted' ? evidence : null);
  // Verify guidance history independently of the common business actions.
  const steps = done.investigationSteps ?? [];
  assert.equal(steps.length, mode === 'manual' ? 0 : mode === 'declined' ? 4 : 2);
  for (const step of steps) {
    assert.deepEqual(step.evidence, evidence);
    assert.equal(step.employee_id, staff[step.employee_role]);
    assert.equal(step.team, step.employee_role.toUpperCase());
  }
  for (const [index, role] of ['reviewer', specialist].entries()) {
    const signed = steps.filter((s) => s.employee_role === role);
    assert.deepEqual(
      signed.map((s) => s.step).sort(),
      mode === 'manual' ? [] : mode === 'declined' ? ['DECLINED', 'REVIEWED'] : ['REVIEWED'],
    );
    if (mode === 'accepted') assert.equal(signed[0].review_id, done.updates[index].review_id);
    if (mode === 'declined') assert.equal(signed[0].review_id, signed[1].review_id);
  }
  return audit;
}

async function run(mode) {
  return sandbox(
    async (lab) => {
      archiveDatabase(
        'pg_restore',
        lab.name,
        ['--exit-on-error', '--no-owner', '--no-acl'],
        source.dump,
      );
      const store = createLocalClaims(lab.url);
      let api;
      try {
        api = await operatorLab(store);
        const sessions = {};
        for (const [role, id] of Object.entries(staff))
          sessions[role] = await api.issue(role, {}, id);
        const send = async (role, cmd) => {
          const res = await api.request(sessions[role].jwt, cmd);
          await res.body.cancel();
          return res.status;
        };
        const snapshot = async () => (await store.list(undefined, source.batch))[0].claims;
        const results = [],
          saved = [];
        for (const [name, owner, question] of cases) {
          const find = async () => (await snapshot()).find((c) => c.scenario === name);
          const start = await find(),
            id = start.id;
          const specialist = owner.toLowerCase();
          const evidence = {
            source: start.submission.source.sha256,
            roster: start.review.roster,
            schedule: start.review.schedule,
          };
          for (const [role, operation, note] of [
            ['reviewer', 'ESCALATE', question],
            [specialist, 'NOTE', 'Awaiting evidence. ' + question],
          ]) {
            const c = await find(),
              version = c.version;
            const cmd = { action: 'review_update', id, version, operation, owner, note };
            if (mode !== 'manual') {
              const plan = checkedDraft(c, name, operation, owner, evidence);
              const reviewId = randomUUID();
              const sign = {
                action: 'investigation_step',
                step: 'REVIEWED',
                id,
                version,
                reviewId,
                evidence,
              };
              const assisted = { ...cmd, ...plan, reviewId, investigation: evidence };
              assert.equal(await send(role, sign), 200, name);
              if (mode === 'declined') {
                assert.equal(await send(role, { ...sign, step: 'DECLINED' }), 200);
                assert.equal(await send(role, assisted), 409);
              }
              if (mode === 'accepted') Object.assign(cmd, assisted);
              if (mode === 'interrupted') {
                sessions[role].revoke();
                assert.equal(await send(role, assisted), 401);
                sessions[role] = await api.issue(role, {}, staff[role]);
              }
              assert.equal((await find()).version, version);
            }
            // Two submissions with the same revision must produce only one action.
            const statuses = await Promise.all([send(role, cmd), send(role, cmd)]);
            assert.deepEqual(statuses.sort(), [200, 409], name + ' ' + operation + ' ' + mode);
          }
          const held = await find();
          assert.deepEqual(
            [held.owner, held.escalated, held.claim, held.payment, held.remit],
            [owner, true, 'HELD', 'NONE', 'NONE'],
          );
          const back = {
            action: 'review_update',
            operation: 'RETURN',
            owner: 'REVIEWER',
            note: question,
            id,
            version: held.version,
          };
          assert.equal(await send(specialist, back), 400);
          assert.deepEqual(await find(), held);
          assert.equal(await send(specialist, { ...back, confirmedReview: 'CLAIM_EVIDENCE' }), 200);
          const done = await find();
          assert.deepEqual(
            [done.owner, done.escalated, done.claim, done.payment, done.remit],
            ['REVIEWER', false, 'HELD', 'NONE', 'NONE'],
          );
          for (const key of ['review', 'events', 'documents', 'receipt', 'reasons'])
            assert.deepEqual(done[key], start[key]);
          const audit = await checkAudit(lab.db, done, specialist, mode, evidence);
          assert.ok(returnedReferral(done.reasons, done.updates));
          assert.equal(
            await send('reviewer', {
              action: 'investigation_step',
              id,
              version: done.version,
              step: 'REVIEWED',
              reviewId: randomUUID(),
              evidence,
            }),
            409,
          );
          saved.push(done);
          results.push({
            id,
            version: done.version,
            owner: done.owner,
            review: done.review,
            receipt: done.receipt,
            events: done.events,
            documents: done.documents,
            audit,
            statement: done.updates.at(-1).confirmation.statement,
          });
        }
        const reopened = createLocalClaims(lab.url);
        try {
          const reloaded = (await reopened.list(undefined, source.batch))[0];
          for (const done of saved)
            assert.deepEqual(
              reloaded.claims.find((c) => c.id === done.id),
              done,
            );
        } finally {
          await reopened.close();
        }
        console.log(
          mode,
          results.length,
          'holds. Unique referral, note and confirmed return per claim. No payment or remittance.',
        );
        return results;
      } finally {
        api?.close();
        await store.close();
      }
    },
    { migrate: false },
  );
}
const expected = await run('manual');
for (const mode of ['accepted', 'declined', 'interrupted'])
  assert.deepEqual(await run(mode), expected, mode);
console.log(
  'Equivalent persisted claim records, business audit, original events, review confirmation and role attribution across all paths.',
);
