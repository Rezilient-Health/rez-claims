import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { planNote } from '@rez-claims/contracts';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

// Attributed local decisions exercise separate employee identities without enabling live access.
await browserSandbox((lab) =>
  stage(lab, 2, async ({ store, ids }) => {
    const author = { role: 'reviewer', employeeId: randomUUID() };
    const admin = { role: 'admin', employeeId: randomUUID() };
    const [batch] = await store.list(undefined, ids[0]);
    const claim = batch.claims.find((c) => c.scenario === 'zero-pay');
    const group = 'SYN-A',
      plan = 'SYN-P',
      start = '2026-01-01',
      end = '2026-12-31';
    await store.operate({
      action: 'register_employer',
      revision: 0,
      group,
      issuer: 'SYN-I',
      roster: 'SYN-R',
    });
    await store.operate({
      action: 'add_route',
      revision: 1,
      group,
      plan,
      start,
      end,
      system: 'SYN-X',
      location: 'SYN-N',
      schedule: 'SYN-V1',
      contract: 'SYN-C',
      funding: 'SYN-F',
    });
    await store.operate({
      action: 'add_coverage',
      revision: 2,
      group,
      plan,
      start,
      end,
      eligibilityId: 'SYN-M',
      individual: 'SYN-I',
      personId: claim.personId,
    });
    assert.equal((await store.planFinding(claim.id, 'reviewer')).status, 'Missing version');
    const reference = { plan, start, end, kind: 'BUNDLE', section: 'B5', version: 'A' };
    const written = { authority: 'SYN-PLAN', source: 'SYN-TERM', received: '2026-04-11' };
    for (const step of ['REQUEST', 'DRAFT', 'VERIFY']) {
      await store.command(
        {
          action: 'review_update',
          operation: step === 'REQUEST' ? 'ASSIGN' : 'NOTE',
          id: claim.id,
          version: claim.version++,
          owner: 'REVIEWER',
          note: planNote(step),
          planCheck: {
            step,
            confirmed: true,
            ...(step === 'DRAFT' && { reference, written }),
            ...(step === 'VERIFY' && { submitRule: { group, base: 0 } }),
          },
        },
        author.role,
        author,
      );
    }
    const fingerprint = async () => {
      const results = [];
      for (const table of [
        'local_claims',
        'local_batches',
        'local_ledger_entries',
        'local_bank_dispatch',
        'local_documents',
        'local_events',
      ]) {
        const query =
          "SELECT md5(string_agg(to_jsonb(t)::text,'' ORDER BY to_jsonb(t)::text)) AS value FROM " +
          table +
          ' t';
        results.push((await lab.db.query(query)).rows[0].value);
      }
      return results;
    };
    const baseline = await fingerprint();
    const [draft] = (await store.planLibrary()).events;
    const preview = await store.planImpact(draft.id, 'admin', admin);
    assert.deepEqual(preview.sources[0].written, written);
    assert.equal(preview.rows.filter((r) => r.linked).length, 1);
    assert.equal(preview.rows.filter((r) => !r.linked && r.status === 'held').length, 1);
    const approve = {
      action: 'publish',
      confirmed: true,
      target: draft.id,
      digest: preview.digest,
    };
    await assert.rejects(
      store.planChange(approve, 'admin', { ...admin, employeeId: author.employeeId }),
      /FORBIDDEN/,
    );
    await assert.rejects(store.planChange(approve, 'sandbox'), /FORBIDDEN/);
    await assert.rejects(store.planChange({ ...approve, confirmed: false }, 'admin', admin));
    assert.deepEqual(await fingerprint(), baseline);
    const decision = await store.planChange(approve, 'admin', admin);
    const saved = await store.planDecision(decision.id, 'admin', admin);
    assert.equal(saved.employeeId, admin.employeeId);
    assert.equal(saved.impact.digest, preview.digest);
    assert.equal(saved.rechecks.length, 2);
    assert.ok(saved.rechecks.every((r) => r.finding === 'BUNDLE'));
    await assert.rejects(store.planChange(approve, 'admin', admin), /STALE/);
    assert.equal((await store.planReassessments('reviewer')).length, 2);
    assert.deepEqual(await fingerprint(), baseline);
    console.log('Attributed rule review, two scoped rechecks and unchanged balances passed.');
  }),
);
