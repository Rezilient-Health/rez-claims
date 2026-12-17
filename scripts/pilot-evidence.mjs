import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { pilotEvidence } from '@rez-claims/domain/review-readiness';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

// Exercise real local receipts, approvals and delivery. Mutations below affect only copies.
await browserSandbox((lab) =>
  stage(lab, 1, async ({ store, worker, ids: [batch] }) => {
    const snapshot = async () => (await store.list(undefined, batch))[0];
    const initial = await snapshot();
    const rows = pilotEvidence(initial);
    assert.equal(rows.length, 14);
    assert.deepEqual(
      rows
        .filter((r) => r.status !== 'Passed' || r.issues.length)
        .map((r) => [r.scenario, r.status, r.issues]),
      [],
    );
    const professional = (run) => run.claims.find((c) => c.scenario === 'professional');
    const check = (run) => pilotEvidence(run).find((r) => r.scenario === 'professional');
    for (const mutate of [
      (c) => c.documents.push(c.documents[0]),
      (c) => (c.documents[0].acknowledgment.receipt = randomUUID()),
      (c) => (c.documents[0].sha256 = 'invalid'),
      (c) => c.events.splice(0, 1),
      (c) => c.review.total++,
      (c) => (c.acknowledgmentIssue = true),
    ]) {
      const run = structuredClone(initial);
      mutate(professional(run));
      assert.equal(check(run).status, 'Failed');
    }
    const duplicate = initial.claims.find((c) => c.scenario === 'possible-duplicate');
    await store.command(
      { action: 'resolve', id: duplicate.id, version: duplicate.version },
      'reviewer',
    );
    const resolved = pilotEvidence(await snapshot()).find(
      (r) => r.scenario === 'possible-duplicate',
    );
    assert.equal(resolved.status, 'Passed');
    assert.equal(resolved.next, 'Review price');
    const act = async (action, extra = {}) => {
      const { id, version } = professional(await snapshot());
      await store.command(
        { action, id, version, ...extra },
        action === 'approve' ? 'reviewer' : action === 'acknowledge' ? 'admin' : 'finance',
      );
      const result = check(await snapshot());
      assert.equal(result.status, 'Passed');
      assert.deepEqual(result.issues, []);
      return result.next;
    };
    assert.equal(await act('approve'), 'Reserve funds');
    assert.equal(await act('reserve'), 'Initiate payment');
    assert.equal(await act('initiate'), 'Confirm settlement');
    assert.equal(
      await act('settle', { confirmedCents: 12500, bankReference: randomUUID() }),
      'Await 835 publication',
    );
    await worker.tick();
    const sent = check(await snapshot());
    assert.equal(sent.next, 'Await 835 response');
    const documentId = sent.c.documents.find((d) => d.kind === '835').id;
    assert.equal(
      await act('acknowledge', { documentId, response: '999_ACCEPTED' }),
      'Reconcile payment',
    );
    assert.equal(await act('reconcile'), 'Reconciled');
    const done = await snapshot();
    for (const mutate of [
      (c) => c.documents.find((d) => d.kind === '835').summary.amount++,
      (c) => (c.documents.find((d) => d.kind === '835').response = '999_REJECTED'),
      (c) => c.events.find((e) => e.action === 'SETTLE').amount++,
      (c) => (c.events.find((e) => e.action === 'RESERVE').actor_id = null),
      (c) => (c.events = c.events.filter((e) => e.action !== 'RECONCILE')),
    ]) {
      const copy = structuredClone(done);
      mutate(professional(copy));
      assert.equal(check(copy).status, 'Passed');
      assert.ok(check(copy).issues.length);
      assert.notEqual(check(copy).next, 'Reconciled');
    }
    console.log(
      '14 synthetic baselines, duplicate resolution, all payment stages and 11 evidence faults passed.',
    );
  }),
);
