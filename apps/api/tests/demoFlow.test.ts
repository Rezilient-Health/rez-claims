import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Action } from '@rez-claims/contracts';
import { createPreview } from '@rez-claims/api';

function fixture(t: TestContext, index: number) {
  const dir = mkdtempSync(join(tmpdir(), 'flow-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const demo = createPreview(dir);
  const get = () => demo.list()[index]!;
  const attempt = (action: Action) =>
    demo.update({ id: get().id, revision: get().history.length, action });
  return {
    get,
    attempt,
    run(...actions: Action[]) {
      for (const action of actions) assert.ok(attempt(action), action);
    },
    replay() {
      assert.deepEqual(createPreview(dir).list(), demo.list());
    },
  };
}

const toEligibility = ['Archive file', 'Accept interchange', 'Accept claim'] as const;

test('manual review follows the full demo flow, with no payment or settlement skips', (t) => {
  const { get, attempt, run, replay } = fixture(t, 1);
  assert.equal(get().stage, 'receipt');
  assert.equal(attempt('Approve claim'), false);
  run(...toEligibility, 'Check eligibility', 'Price claim');
  const c = get();
  assert.equal(c.stage, 'review');
  assert.deepEqual(
    c.pricedLines.map(({ billed, label }) => ({ billed, label })),
    c.lines,
  );
  for (const line of c.pricedLines) assert.equal(line.allowed + line.adjustment, line.billed);
  assert.equal(attempt('Mark reviewed'), false);
  run('Approve claim', 'Prepare payment run', 'Report shortfall');
  assert.equal(attempt('Approve payment'), false);
  run('Restore funding', 'Confirm funding', 'Approve payment');
  assert.equal(attempt('Restart demo'), false);
  assert.equal(attempt('Confirm settlement'), false);
  run('Record initiation', 'Send remittance');
  assert.equal(attempt('Restart demo'), false);
  assert.equal(attempt('Confirm settlement'), false);
  run('Match 999', 'Confirm settlement', 'Reconcile payment');
  assert.equal(get().stage, 'complete');
  assert.equal(get().status, 'Reviewed');
  assert.deepEqual(get().flowActions, ['Restart demo']);
  replay();
  run('Restart demo');
  assert.equal(get().run, 2);
  assert.equal(get().stage, 'receipt');
  assert.equal(get().resolved, false);
  assert.equal(get().history.length, 17);
  replay();
});

test('legacy history still replays, but cannot bypass a duplicate hold', (t) => {
  const { get, attempt, run, replay } = fixture(t, 0);
  run('Start review', 'Escalate', 'Reopen', ...toEligibility, 'Check eligibility', 'Price claim');
  assert.equal(attempt('Approve claim'), false);
  run('Escalate review');
  assert.equal(get().stage, 'held');
  assert.equal(attempt('Approve claim'), false);
  run('Resolve hold', 'Approve claim');
  assert.equal(get().stage, 'approved');
  replay();
});

test('eligibility and missing rate exceptions require resolution before pricing can finish', (t) => {
  for (const index of [2, 3, 5]) {
    const { get, attempt, run, replay } = fixture(t, index);
    run(...toEligibility, 'Check eligibility');
    if (index === 5) run('Price claim');
    assert.equal(get().stage, 'held');
    assert.equal(attempt('Approve claim'), false);
    run('Resolve hold');
    assert.equal(get().stage, 'pricing');
    run('Price claim', 'Escalate review', 'Resolve hold');
    assert.equal(get().stage, 'review');
    run('Approve claim');
    replay();
  }
});

test('quarantine and intake rejection require a new submission before pricing', (t) => {
  const { get, attempt, run, replay } = fixture(t, 0);
  run('Archive file', 'Reject interchange');
  assert.equal(get().stage, 'quarantine');
  assert.equal(attempt('Accept claim'), false);
  run('Resubmit correction', 'Archive file', 'Accept interchange', 'Reject exact duplicate');
  assert.equal(get().stage, 'rejected');
  assert.equal(attempt('Check eligibility'), false);
  run('Resubmit correction');
  assert.equal(get().stage, 'receipt');
  assert.equal(get().run, 3);
  replay();
});
