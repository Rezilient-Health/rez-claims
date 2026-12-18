import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createLocalClaims } from '@rez-claims/db';
import { payoutReview } from '@rez-claims/contracts';

const cases = [
  ['facility', 'PENDING'],
  ['multi-line', 'ACCEPTED'],
  ['multi-unit', 'REJECTED'],
  ['modifier', 'REJECTED', true],
];

export async function stageDispatch(source, store, batch) {
  const reviewer = { role: 'reviewer', employeeId: randomUUID() };
  const finance = { role: 'finance', employeeId: randomUUID() };
  const [run] = await store.list(undefined, batch);
  const outcomes = new Map();
  let submissions = 0;
  const bank = createLocalClaims(source.url, undefined, false, {
    kind: 'loopback-claims-bank',
    availableCents: async () => 500000,
    lookup: async () => null,
    async submit(payment) {
      const state = outcomes.get(payment.clientReference);
      submissions++;
      if (state === 'PENDING') throw Error('Simulated lost response');
      return { ...payment, bankReference: randomUUID(), state };
    },
  });
  try {
    for (const [scenario, state, reviewed] of cases) {
      const { id, version, review } = run.claims.find((c) => c.scenario === scenario);
      outcomes.set(id, state);
      await store.command({ action: 'approve', id, version }, reviewer.role, reviewer);
      await store.command({ action: 'reserve', id, version: version + 1 }, finance.role, finance);
      const initiation = bank.command(
        { action: 'initiate', id, version: version + 2 },
        finance.role,
        finance,
      );
      if (state === 'ACCEPTED') await initiation;
      else
        await assert.rejects(
          initiation,
          state === 'PENDING' ? /BANK_OUTCOME_UNKNOWN/ : /BANK_REJECTED/,
        );
      if (reviewed) {
        const [updated] = await store.list(undefined, batch);
        const rejected = updated.claims.find((c) => c.id === id);
        await store.command(
          {
            action: 'review_payout',
            id,
            version: rejected.version,
            bankReference: rejected.bankDispatch.reference,
            amount: review.total,
          },
          finance.role,
          finance,
        );
      }
    }
    assert.equal(submissions, cases.length);
  } finally {
    await bank.close();
  }
}

// Compare persisted evidence independently of the reviewer-facing projection.
// Hash timestamps at database precision and keep all references out of the manifest.
export async function dispatchDigest(db, store, batch) {
  const [run] = await store.list(undefined, batch);
  assert.equal(run.claims.filter((c) => c.bankDispatch).length, cases.length);
  const ids = [];
  for (const [scenario, state, reviewed = false] of cases) {
    const c = run.claims.find((c) => c.scenario === scenario);
    assert.equal(c.bankDispatch?.state, state);
    assert.ok(!c.bankIssue && !c.responseIssue);
    assert.equal(c.claim, 'APPROVED');
    assert.equal(c.payment, state === 'ACCEPTED' ? 'INITIATED' : 'RESERVED');
    assert.equal(c.remit, 'NONE');
    assert.ok(!c.documents.some((d) => d.kind === '835'));
    assert.equal(!!payoutReview(c), reviewed);
    const reservations = c.events.filter((e) => e.action === 'RESERVE');
    assert.equal(reservations.length, 1);
    assert.equal(reservations[0].amount, c.review.total);
    ids.push(c.id);
  }
  const { rows } = await db.query(
    `
    SELECT d.claim_id, d.version, d.amount, d.employee_id, d.outcome, d.bank_reference,
      extract(epoch from d.authorized_at)::text AS authorized,
      (SELECT jsonb_agg(jsonb_build_array(e.id,e.claim_id,e.action,e.actor,e.actor_id,
        e.evidence_ref,e.resolution,e.bank_reference,e.revision,e.amount,
        e.at AT TIME ZONE 'UTC',e.consumed_at AT TIME ZONE 'UTC') ORDER BY e.id)::text FROM local_events e WHERE e.claim_id=d.claim_id) AS events,
      (SELECT jsonb_agg(jsonb_build_array(a.id,a.employee_id,a.employee_role,
        a.actor,a.action,a.entity_id,a.at AT TIME ZONE 'UTC') ORDER BY a.id)::text FROM audit_events a
       WHERE a.entity='local_claim' AND a.entity_id=d.claim_id) AS audit
    FROM local_bank_dispatch d WHERE d.claim_id=ANY($1::uuid[]) ORDER BY d.claim_id`,
    [ids],
  );
  assert.equal(rows.length, cases.length);
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}
