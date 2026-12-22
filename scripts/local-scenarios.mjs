import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { scenarios } from '@rez-claims/contracts';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

const team = {
  unlisted: 'PRICING',
  'below-rate': 'PRICING',
  'zero-pay': 'PRICING',
  'unknown-provider': 'BENEFITS',
  ineligible: 'BENEFITS',
};
for (const trigger of ['INITIATION', 'SETTLEMENT']) {
  await browserSandbox((lab) =>
    stage(
      lab,
      1,
      async ({ store, worker, ids: [batch] }) => {
        const read = async () => (await store.list(undefined, batch))[0];
        const get = async (name) => (await read()).claims.find((c) => c.scenario === name);
        for (const name of scenarios) {
          const first = await get(name);
          const act = async (action, extra = {}) =>
            store.command({ id: first.id, version: (await get(name)).version, action, ...extra });
          if (first.claim !== 'REVIEW') {
            await assert.rejects(act('approve'));
            await assert.rejects(act('reserve'));
            if (name === 'possible-duplicate') {
              // A handoff cannot resolve the pair, or undo a separate resolution.
              for (const state of ['HELD', 'REVIEW']) {
                if (state === 'REVIEW') await act('resolve');
                const before = await get(name);
                assert.equal(before.claim, state);
                await act('review_update', {
                  operation: 'ESCALATE', owner: 'BENEFITS', note: 'Check the prior encounter.',
                });
                await act('review_update', {
                  operation: 'RETURN', owner: 'REVIEWER', confirmedReview: 'CLAIM_EVIDENCE',
                  note: 'Review both submissions.',
                });
                const after = await get(name);
                assert.equal(after.claim, state);
                assert.equal(after.owner, 'REVIEWER');
                assert.deepEqual(after.reasons, before.reasons);
                assert.deepEqual(after.events, before.events);
                assert.deepEqual(after.documents, before.documents);
                assert.equal(after.receipt, first.receipt);
                if (state === 'HELD') await assert.rejects(act('approve'));
              }
            } else {
              if (team[name]) {
                await act('review_update', {
                  operation: 'ESCALATE',
                  owner: team[name],
                  note: 'Verify source evidence.',
                });
                assert.equal((await get(name)).owner, team[name]);
                await assert.rejects(act('approve'));
                await act('review_update', {
                  operation: 'RETURN', confirmedReview: 'CLAIM_EVIDENCE',
                  owner: 'REVIEWER',
                  note: 'Await corrected evidence.',
                });
                assert.equal((await get(name)).claim, 'HELD');
                await assert.rejects(act('approve'));
              } else assert.equal(first.claim, 'REJECTED');
              await assert.rejects(act('initiate'));
              continue;
            }
          }
          await act('approve');
          await act('reserve');
          await act('initiate');
          const settle = () =>
            act('settle', { bankReference: randomUUID(), confirmedCents: first.review.total });
          if (trigger === 'SETTLEMENT') {
            assert.equal((await get(name)).remit, 'NONE');
            await settle();
          }
          await worker.tick();
          const sent = await get(name);
          const docs = sent.documents.filter((d) => d.kind === '835');
          assert.equal(docs.length, 1, name);
          assert.equal(docs[0].sent, true);
          assert.equal(docs[0].summary.amount, first.review.total);
          await assert.rejects(act('reconcile'));
          await act('acknowledge', { documentId: docs[0].id, response: '999_ACCEPTED' });
          if (trigger === 'INITIATION') {
            await assert.rejects(act('reconcile'));
            await settle();
          }
          await act('reconcile');
          const done = await get(name);
          assert.equal(done.payment, 'RECONCILED', name);
          assert.equal(done.remit, 'ACKNOWLEDGED');
          assert.equal(done.events.filter((e) => e.action === 'SETTLE').length, 1);
          assert.equal(done.receipt, first.receipt);
          await assert.rejects(act('initiate'));
        }
        const final = await read();
        assert.equal(final.claims.filter((c) => c.payment === 'RECONCILED').length, 6);
        for (const c of final.claims.filter((c) => ['HELD', 'REJECTED'].includes(c.claim))) {
          assert.equal(c.payment, 'NONE');
          assert.equal(
            c.documents.some((d) => d.kind === '835'),
            false,
          );
        }
        console.log(
          trigger,
          '6 reconciled with one 835 each, 5 unresolved holds after specialist review, 3 intake rejections.',
        );
      },
      trigger,
    ),
  );
}
