import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Reference, referenceTemplate } from '@rez-claims/contracts';
import { comparePricing } from '@rez-claims/domain/schedule-preview';
import { stage } from './contention.mjs';
import { sandbox } from './lab-db.mjs';

const base = Reference.parse(referenceTemplate);
const revised = Reference.parse({ ...base, version: 'SYN-LAB-REVISED' });
revised.entries[0].rateCents = 13000;
Object.assign(revised.entries[1], {
  rateCents: null,
  basis: 'PERCENT_OF_CHARGES',
  percentBps: 3333,
});
revised.entries.push({
  ...revised.entries[0],
  id: 'SYN-NEW',
  codeStart: 'ABSENT',
  codeEnd: 'ABSENT',
  rateCents: 1000,
});
const conflict = Reference.parse({
  ...revised,
  version: 'SYN-LAB-CONFLICT',
  entries: [...revised.entries, { ...revised.entries[0], id: 'SYN-TIE' }],
});
const future = Reference.parse({ ...base, version: 'SYN-LAB-FUTURE', effectiveFrom: '2026-04-11' });

// Independently specified cents for the April fixture. LAB has 5,000 billed
// cents at 33.33 percent, which exercises a half-cent in the local profile.
const expected = {
  professional: [13000],
  facility: [40000],
  'multi-line': [13000, 1667],
  'multi-unit': [26000],
  modifier: [15000],
  unlisted: [1000],
  'possible-duplicate': [13000],
  'unknown-provider': [13000],
  ineligible: [13000],
  'below-rate': [null],
  'zero-pay': [0],
};
await sandbox((lab) =>
  stage(lab, 1, async ({ store, worker, ids: [baseline] }) => {
    const input = await store.scheduleLines(baseline);
    const snapshot = await store.list(undefined, baseline);
    assert.deepEqual(input.claims.map((c) => c.scenario).sort(), Object.keys(expected).sort());
    for (const draft of [revised, conflict, future]) {
      const prediction = comparePricing(base, draft, input);
      if (draft === revised) {
        assert.equal(prediction.totals.count, 8);
        assert.equal(prediction.totals.draft - prediction.totals.source, 2667);
      }
      await store.importReference(draft);
      await store.importReference(draft);
      await assert.rejects(
        store.importReference({ ...draft, effectiveThrough: '2026-12-30' }),
        /VERSION_CONFLICT/,
      );
      const id = randomUUID();
      await store.command({
        action: 'start',
        id,
        trigger: 'SETTLEMENT',
        referenceVersion: draft.version,
      });
      const until = Date.now() + 45000;
      while ((await store.pending()).some((r) => r.id === id)) {
        assert.ok(Date.now() < until, 'Saved version still pending');
        await worker.tick();
        await delay(100);
      }
      const [run] = await store.list(undefined, id);
      assert.equal(run.ready, true);
      assert.equal(run.problem, null);
      assert.equal(run.referenceVersion, draft.version);
      assert.equal(run.claims.filter((c) => c.claim === 'REJECTED').length, 3);
      const actual = await store.scheduleLines(id);
      assert.equal(actual.version, draft.version);
      assert.ok(actual.claims.every((c) => c.evidence === 'Matched'));
      const services = (claims) => claims.map(({ id, ...rest }) => rest);
      assert.deepEqual(services(actual.claims), services(input.claims));
      for (const row of prediction.rows) {
        const claim = run.claims.find((c) => c.scenario === row.scenario);
        const amounts = expected[row.scenario].map((value, i) => {
          if (draft === future) return null;
          if (
            draft === conflict &&
            i === 0 &&
            !['facility', 'zero-pay', 'unlisted', 'modifier'].includes(row.scenario)
          )
            return null;
          return value;
        });
        assert.deepEqual(
          claim.review.lines.map((l) => l.paid),
          amounts,
          row.scenario,
        );
        assert.deepEqual(claim.review.lines, row.after.lines);
        assert.equal(claim.review.total, row.after.total);
        for (const reason of row.after.holds) assert.ok(claim.reasons.includes(reason));
        if (amounts.includes(null)) {
          const hold =
            draft === future
              ? 'SCHEDULE_NOT_EFFECTIVE'
              : draft === conflict
                ? 'AMBIGUOUS_CODE_MATCH'
                : 'BILLED_LESS_THAN_ALLOWED';
          assert.ok(claim.reasons.includes(hold));
          assert.equal(claim.review.total, null);
          assert.equal(row.delta, null);
        }
        if (
          ['unknown-provider', 'possible-duplicate', 'ineligible', 'zero-pay'].includes(
            row.scenario,
          ) ||
          amounts.includes(null)
        )
          assert.equal(claim.claim, 'HELD');
        assert.equal(claim.payment, 'NONE');
      }
      const target = run.claims.find((c) => c.scenario === 'professional');
      const change = async (review) =>
        lab.db.query('UPDATE local_claims SET review=$1 WHERE id=$2', [review, target.id]);
      for (const [review, expectedEvidence] of [
        [null, 'Review missing'],
        [{ ...target.review, schedule: randomUUID() }, 'Schedule mismatch'],
        [{ ...target.review, total: 1 }, 'Total mismatch'],
        [
          {
            ...target.review,
            lines: target.review.lines.map((l) => ({ ...l, billed: l.billed + 1 })),
          },
          'Line mismatch',
        ],
      ]) {
        await change(review);
        const checked = await store.scheduleLines(id);
        assert.deepEqual(
          checked.claims.filter((c) => c.evidence !== 'Matched').map((c) => [c.id, c.evidence]),
          [[target.id, expectedEvidence]],
        );
      }
      await change(target.review);
      assert.deepEqual(await store.scheduleLines(id), actual);
      const { digest } = (
        await lab.db.query('SELECT digest FROM local_references WHERE version=$1', [draft.version])
      ).rows[0];
      const changeDigest = (hash) =>
        lab.db.query('UPDATE local_references SET digest=$1 WHERE version=$2', [
          hash,
          draft.version,
        ]);
      await changeDigest('0'.repeat(64));
      const flagged = (page) => store.worklist({ kind: 'REFERENCE_MISMATCH', hours: '0', page });
      const first = await flagged('0'),
        second = await flagged('1');
      assert.equal(first.total, 11);
      const all = [...first.items, ...second.items];
      assert.equal(new Set(all.map((row) => row.claim)).size, 11);
      assert.ok(all.every((row) => row.batch === id));
      const alerts = await store.alerts({ batch: id });
      assert.equal(alerts.total, 11);
      assert.ok(alerts.rows.every((row) => row.kind === 'Reference mismatch'));
      assert.equal((await store.alerts({ batch: baseline })).total, 0);
      await changeDigest(digest);
      assert.equal((await store.alerts({ batch: id })).total, 0);
      assert.equal((await flagged('0')).total, 0);
      assert.deepEqual(await store.list(undefined, baseline), snapshot);
      console.log(
        draft.version,
        'verified 11 accepted claims, 12 service lines, 3 intake rejections and unchanged baseline.',
      );
    }
  }),
);
