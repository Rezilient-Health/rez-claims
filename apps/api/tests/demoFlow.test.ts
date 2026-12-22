import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import {
  demoPayout,
  demoPaymentAudit,
  ReviewCommand,
  demoRemainingChecks,
  demoCompanionVisit,
  type Action,
} from '@rez-claims/contracts';
import { createPreview } from '@rez-claims/api';

function fixture(t: TestContext, index: number) {
  const dir = mkdtempSync(join(tmpdir(), 'flow-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const demo = createPreview(dir);
  const get = () => demo.list()[index]!;
  const attempt = (action: Action, replyDelivery?: string) =>
    demo.update({
      id: get().id,
      revision: get().history.length,
      action,
      ...(replyDelivery ? { replyDelivery } : {}),
    });
  return {
    get,
    attempt,
    assisted: (action: Action) =>
      demo.update({ id: get().id, revision: get().history.length, action, assisted: true }),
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
  assert.deepEqual(get().flowActions, ['Simulate bank return', 'Restart demo']);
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
  for (const [index, request, confirm, reject] of [
    [2, 'Request coverage history', 'Confirm active coverage', 'Reject coverage match'],
    [3, 'Request updated provider roster', 'Confirm provider match', 'Reject provider match'],
    [5, 'Request fee schedule entry', 'Confirm schedule entry', 'Reject schedule entry'],
  ] as const) {
    const { get, attempt, run, replay } = fixture(t, index);
    if (index !== 3) run(...toEligibility, 'Check eligibility');
    if (index === 5) run('Price claim');
    assert.equal(get().stage, 'held');
    assert.equal(attempt('Approve claim'), false);
    assert.deepEqual(get().flowActions, [request]);
    if (index === 3) assert.ok(get().history.every((e) => e.generated));
    for (const invalid of [
      'Resolve hold',
      confirm,
      'Approve claim',
      'Price claim',
      'Reopen',
      'Prepare payment run',
    ] as const)
      assert.equal(attempt(invalid), false);
    run(request);
    const snapshot = get().history.at(-1)?.snapshot;
    assert.ok(snapshot);
    assert.equal(snapshot.claim, get().id);
    assert.equal(
      snapshot.record,
      index === 2 ? 'coverage history' : index === 3 ? 'provider roster' : 'fee schedule',
    );
    assert.equal(snapshot.response.allowedCents, index === 5 ? 13500 : null);
    assert.equal(snapshot.serviceDate, get().serviceDate);
    replay();
    assert.equal(attempt('Approve claim'), false);
    assert.equal(attempt('Resolve hold'), false);
    run(reject);
    assert.deepEqual(get().history.at(-1)?.snapshot, snapshot);
    assert.equal(get().resolved, false);
    assert.equal(attempt(confirm), false);
    run(request, confirm);
    const latest = get().history.at(-1)?.snapshot;
    assert.ok(latest);
    assert.deepEqual(latest, get().history.at(-2)?.snapshot);
    assert.equal(latest.requestRevision, snapshot.requestRevision + 2);
    assert.equal(get().history.at(-1)?.transition?.before, 'held');
    assert.equal(get().history.at(-1)?.transition?.after, 'pricing');
    assert.equal(get().history.at(-1)?.generated, undefined);
    assert.equal(get().stage, 'pricing');
    assert.equal(attempt('Approve claim'), false);
    assert.equal(get().history.filter((e) => e.action === 'Archive file').length, 1);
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

test('Demo patient mismatch survives replay and requires comparison before separate approval', (t) => {
  const { get, attempt, run, replay } = fixture(t, 1);
  const original = get();
  assert.equal(attempt('Simulate patient mismatch'), false);
  run(...toEligibility, 'Check eligibility', 'Price claim', 'Simulate patient mismatch');
  assert.equal(get().reason, 'Check patient link');
  assert.equal(get().status, 'Escalated');
  assert.equal(attempt('Confirm original patient link'), false);
  replay();
  for (const step of [0, 1]) {
    if (step) run('Compare 837 and registry');
    for (const action of [
      'Approve claim',
      'Resolve hold',
      'Restart demo',
      'Prepare payment run',
      'Send remittance',
    ] as const)
      assert.equal(attempt(action), false);
    replay();
  }
  run('Confirm original patient link');
  assert.equal(get().stage, 'review');
  assert.deepEqual(get().patient, original.patient);
  assert.equal(get().reason, original.reason);
  assert.equal(attempt('Prepare payment run'), false);
  run('Approve claim');
  replay();
});

test('Demo comparison requires a unique second encounter with consistent evidence', (t) => {
  const claim = fixture(t, 1).get();
  const other = fixture(t, 13).get();
  assert.equal(demoCompanionVisit(claim, [claim, other]), other);
  for (const visits of [
    [claim],
    [other, other],
    [{ ...other, member: 'other' }],
    [{ ...other, serviceDate: claim.serviceDate }],
  ]) {
    assert.equal(demoCompanionVisit(claim, visits), undefined);
  }
});

test('missing duplicate evidence survives replay and restoration leaves approval blocked', (t) => {
  const { get, run, attempt, replay } = fixture(t, 0);
  assert.equal(attempt('Simulate missing 837'), false);
  run(
    ...toEligibility,
    'Check eligibility',
    'Price claim',
    'Escalate review',
    'Simulate missing 837',
  );
  assert.equal(get().reason, 'Check duplicate evidence');
  assert.deepEqual(get().flowActions, ['Restore earlier 837']);
  for (const action of [
    'Approve claim',
    'Resolve hold',
    'Prepare payment run',
    'Restart demo',
  ] as const)
    assert.equal(attempt(action), false);
  replay();
  run('Restore earlier 837');
  assert.equal(get().reason, 'Potential duplicate');
  assert.equal(get().stage, 'held');
  assert.equal(attempt('Approve claim'), false);
  run('Resolve hold');
  assert.equal(get().stage, 'review');
  assert.equal(attempt('Prepare payment run'), false);
  replay();
});

test('a bank mismatch keeps the original payout on hold until Finance confirms the corrected notice', (t) => {
  const { get, attempt, run, replay } = fixture(t, 1);
  run(
    ...toEligibility,
    'Check eligibility',
    'Price claim',
    'Escalate review',
    'Resolve hold',
    'Approve claim',
    'Prepare payment run',
    'Confirm funding',
    'Approve payment',
    'Record initiation',
    'Send remittance',
  );
  assert.equal(get().resolved, true);
  assert.equal(attempt('Simulate bank mismatch'), false);
  run('Match 999', 'Simulate bank mismatch');
  assert.equal(attempt('Confirm corrected settlement'), false);
  for (const stage of ['bankMismatch', 'bankCorrection']) {
    assert.equal(get().stage, stage);
    assert.equal(get().status, 'Escalated');
    assert.equal(get().resolved, false);
    for (const action of [
      'Restart demo',
      'Record initiation',
      'Send remittance',
      'Confirm settlement',
      'Reconcile payment',
      'Resolve hold',
      'Reopen',
    ] as const)
      assert.equal(attempt(action), false);
    replay();
    if (stage === 'bankMismatch') run('Request corrected confirmation');
  }
  run('Confirm corrected settlement');
  assert.equal(get().status, 'Reviewed');
  assert.equal(get().resolved, true);
  assert.equal(attempt('Confirm corrected settlement'), false);
  run('Reconcile payment');
  assert.equal(get().stage, 'complete');
  assert.equal(get().history.filter((e) => e.action === 'Record initiation').length, 1);
  assert.equal(get().history.filter((e) => e.action === 'Send remittance').length, 1);
  replay();
});

test('unmatched 999 persists until the exact current 835 delivery is verified', (t) => {
  const { get, attempt, run, replay } = fixture(t, 1);
  run(
    ...toEligibility,
    'Check eligibility',
    'Price claim',
    'Approve claim',
    'Prepare payment run',
    'Confirm funding',
    'Approve payment',
    'Record initiation',
    'Send remittance',
    'Match 999',
    'Confirm settlement',
    'Reconcile payment',
    'Restart demo',
    ...toEligibility,
    'Check eligibility',
    'Price claim',
    'Approve claim',
    'Prepare payment run',
    'Confirm funding',
    'Approve payment',
    'Record initiation',
    'Send remittance',
  );
  const sent = '835-WM-10481-2';
  const prior = '835-WM-10481-1';
  assert.equal(attempt('Verify replacement 999', sent), false);
  assert.equal(attempt('Simulate unmatched 999', sent), false);
  assert.equal(attempt('Simulate unmatched 999', prior), true);
  assert.equal(get().status, 'Escalated');
  assert.equal(get().history.at(-1)?.replyDelivery, prior);
  assert.deepEqual(get().flowActions, ['Verify replacement 999']);
  for (const action of [
    'Match 999',
    'Confirm settlement',
    'Restart demo',
    'Send remittance',
    'Record initiation',
    'Reconcile payment',
    'Verify replacement 999',
  ] as const)
    assert.equal(attempt(action), false);
  assert.equal(attempt('Verify replacement 999', prior), false);
  assert.equal(attempt('Verify replacement 999', '835-WM-10482-2'), false);
  replay();
  assert.equal(attempt('Verify replacement 999', sent), true);
  assert.equal(attempt('Verify replacement 999', sent), false);
  assert.equal(get().stage, 'settlement');
  assert.equal(get().status, 'Reviewed');
  run('Confirm settlement', 'Reconcile payment');
  assert.deepEqual(
    get().history.flatMap((e) => (e.replyDelivery ? [e.replyDelivery] : [])),
    [prior, sent],
  );
  assert.equal(get().history.filter((e) => e.action === 'Send remittance').length, 2);
  replay();
});

for (const reconciled of [false, true]) {
  test(
    'a full bank return preserves the original settlement ' +
      (reconciled ? 'after' : 'before') +
      ' reconciliation',
    (t) => {
      const { get, attempt, run, replay } = fixture(t, 1);
      run(
        ...toEligibility,
        'Check eligibility',
        'Price claim',
        'Approve claim',
        'Prepare payment run',
        'Confirm funding',
        'Approve payment',
        'Record initiation',
        'Send remittance',
        'Match 999',
      );
      assert.equal(attempt('Simulate bank return'), false);
      run('Confirm settlement');
      if (reconciled) run('Reconcile payment');
      assert.equal(attempt('Record return review'), false);
      run('Simulate bank return');
      assert.deepEqual(get().flowActions, ['Record return review']);
      assert.equal(attempt('Restart demo'), false);
      replay();
      assert.equal(attempt('Resolve bank return'), false);
      run('Record return review');
      assert.deepEqual(get().flowActions, ['Resolve bank return']);
      assert.equal(attempt('Restart demo'), false);
      assert.equal(get().status, 'Escalated');
      for (const action of [
        'Record return review',
        'Simulate bank return',
        'Reconcile payment',
        'Record initiation',
        'Send remittance',
      ] as const)
        assert.equal(attempt(action), false);
      run('Resolve bank return');
      assert.equal(get().stage, 'returnResolved');
      assert.equal(get().status, 'Reviewed');
      assert.equal(get().reason, 'Payment returned');
      assert.deepEqual(get().flowActions, ['Restart demo']);
      assert.equal(attempt('Resolve bank return'), false);
      assert.equal(attempt('Approve payment'), false);
      replay();
      run('Restart demo');
      assert.equal(get().run, 2);
      assert.equal(get().status, 'Pending');
      assert.equal(
        get().history.filter((e) => e.action === 'Reconcile payment').length,
        Number(reconciled),
      );
      for (const action of ['Simulate bank return', 'Confirm settlement', 'Send remittance'])
        assert.equal(get().history.filter((e) => e.action === action).length, 1);
      replay();
    },
  );
}

test('Demo records assistance only for a confirmed referral and replays the same hold', (t) => {
  const { get, run, assisted, replay } = fixture(t, 1);
  assert.equal(assisted('Archive file'), false);
  run(...toEligibility, 'Check eligibility', 'Price claim');
  assert.equal(assisted('Approve claim'), false);
  assert.ok(assisted('Escalate review'));
  assert.equal(get().history.at(-1)?.assisted, true);
  assert.equal(get().stage, 'held');
  assert.equal(assisted('Resolve hold'), false);
  run('Resolve hold');
  assert.equal(get().history.at(-1)?.assisted, undefined);
  assert.equal(assisted('Escalate review'), false);
  replay();
});

test('existing reopened provider walkthrough resumes after its recorded archive', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'legacy-provider-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const id = 'WM-10479';
  const events = ['Reopen', 'Escalate', 'Reopen', 'Archive file'].map((action, revision) => ({
    id,
    revision,
    action,
    at: new Date().toISOString(),
  }));
  writeFileSync(join(dir, 'review-history.json'), JSON.stringify(events));
  const demo = createPreview(dir);
  const read = () => demo.list().find((c) => c.id === id)!;
  assert.deepEqual(
    read().history.map(({ transition, ...e }) => e),
    events,
  );
  assert.equal(read().history[2]?.transition?.previousStatus, 'Escalated');
  assert.equal(read().history[2]?.transition?.status, 'In review');
  const pending = demoRemainingChecks(read());
  assert.deepEqual(pending, ['Accept interchange', 'Accept claim', 'Check eligibility']);
  for (const action of pending)
    assert.ok(demo.update({ id, action, revision: read().history.length }));
  assert.deepEqual(read().flowActions, ['Request updated provider roster']);
  assert.deepEqual(createPreview(dir).list(), demo.list());
});
test('preloaded duplicate referrals have already passed intake and stop at review', (t) => {
  for (const index of [10, 17]) {
    const { get, attempt, run, replay } = fixture(t, index);
    assert.equal(get().stage, 'held');
    assert.equal(get().history.at(-1)?.action, 'Escalate review');
    assert.equal(attempt('Reopen'), false);
    assert.equal(attempt('Approve claim'), false);
    run('Resolve hold');
    assert.equal(get().stage, 'review');
    replay();
  }
});

test('an expired saved response is viewable and rejectable, never confirmable', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'expired-record-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const id = 'WM-10479';
  const initial = createPreview(dir);
  assert.ok(initial.update({ id, revision: 4, action: 'Request updated provider roster' }));
  const path = join(dir, 'review-history.json');
  const original = JSON.parse(readFileSync(path, 'utf8'));
  const event = original.at(-1);
  assert.equal(event.snapshot.version, 2);
  const clinician = event.snapshot.response.clinician;
  event.snapshot.response.clinician = { ...clinician, role: clinician.role === 'Rendering' ? 'Attending' : 'Rendering' };
  writeFileSync(path, JSON.stringify(original));
  const wrongRole = createPreview(dir);
  assert.deepEqual(wrongRole.list().find(c => c.id === id)!.flowActions, ['Reject provider match']);
  assert.equal(wrongRole.update({ id, revision: 5, action: 'Confirm provider match' }), false);
  event.snapshot.response.clinician = clinician;
  event.snapshot.response.through = '2026-12-07';
  writeFileSync(path, JSON.stringify(original));
  const restored = createPreview(dir);
  const row = () => restored.list().find((c) => c.id === id)!;
  assert.equal(row().history.at(-1)?.snapshot?.response.through, '2026-12-07');
  assert.deepEqual(row().flowActions, ['Reject provider match']);
  assert.equal(restored.update({ id, revision: 5, action: 'Confirm provider match' }), false);
  assert.ok(restored.update({ id, revision: 5, action: 'Reject provider match' }));
  assert.equal(row().stage, 'held');
  assert.equal(row().history.at(-1)?.snapshot?.response.through, '2026-12-07');
  const changed = JSON.parse(readFileSync(path, 'utf8'));
  changed.at(-1).snapshot.response.through = '2026-12-31';
  writeFileSync(path, JSON.stringify(changed));
  assert.throws(() => createPreview(dir), /INVALID_PREVIEW_HISTORY/);
});

test('older decisions replay without snapshots and pending requests require fresh evidence', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'legacy-reference-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const id = 'WM-10479';
  const path = join(dir, 'review-history.json');
  const actions = [
    'Archive file',
    'Accept interchange',
    'Accept claim',
    'Check eligibility',
    'Request updated provider roster',
    'Confirm provider match',
  ];
  const history = actions.map((action, revision) => ({
    id,
    revision,
    action,
    at: new Date().toISOString(),
  }));
  writeFileSync(path, JSON.stringify(history));
  const confirmed = createPreview(dir)
    .list()
    .find((c) => c.id === id)!;
  assert.equal(confirmed.stage, 'pricing');
  assert.ok(confirmed.history.every((e) => !e.snapshot));
  writeFileSync(path, JSON.stringify(history.slice(0, -1)));
  const pending = createPreview(dir);
  assert.deepEqual(pending.list().find((c) => c.id === id)?.flowActions, [
    'Request updated provider roster',
  ]);
  assert.equal(pending.update({ id, revision: 5, action: 'Confirm provider match' }), false);
  assert.ok(pending.update({ id, revision: 5, action: 'Request updated provider roster' }));
  assert.ok(pending.update({ id, revision: 6, action: 'Confirm provider match' }));
  assert.deepEqual(createPreview(dir).list(), pending.list());
});

test('a confirmed exact duplicate closes at intake without pricing or payment', (t) => {
  const { get, run, attempt, replay } = fixture(t, 1);
  assert.equal(attempt('Close confirmed duplicate'), false);
  run('Archive file', 'Accept interchange', 'Reject exact duplicate', 'Close confirmed duplicate');
  assert.equal(get().status, 'Reviewed');
  assert.equal(get().stage, 'duplicateClosed');
  assert.deepEqual(get().flowActions, ['Restart demo']);
  for (const action of [
    'Price claim',
    'Approve claim',
    'Approve payment',
    'Send remittance',
    'Resubmit correction',
  ] as const)
    assert.equal(attempt(action), false);
  replay();
});

test('all 24 Demo claims reach reconciliation through their own checks and separate approvals', (t) => {
  const counts = new Map<string, number>();
  for (let i = 0; i < 24; i++) {
    const { get, run, attempt, replay } = fixture(t, i);
    const { reason, stage, id } = get();
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
    if (stage === 'receipt') run(...toEligibility, 'Check eligibility');
    if (reason === 'Provider unmatched')
      run('Request updated provider roster', 'Confirm provider match');
    if (reason === 'Eligibility gap') run('Request coverage history', 'Confirm active coverage');
    if (reason === 'Rate missing')
      run('Price claim', 'Request fee schedule entry', 'Confirm schedule entry');
    if (get().stage === 'pricing') run('Price claim');
    if (reason === 'Potential duplicate') {
      if (get().stage === 'review') run('Escalate review');
      assert.equal(attempt('Approve claim'), false);
      run('Resolve hold');
    }
    assert.equal(get().stage, 'review', id);
    run('Escalate review');
    assert.equal(get().reason, 'Manual review');
    assert.equal(attempt('Approve claim'), false);
    run('Resolve hold', 'Approve claim', 'Prepare payment run', 'Report shortfall');
    assert.equal(get().status, 'Escalated');
    assert.equal(get().reason, 'Funding shortfall');
    assert.equal(get().resolved, false);
    assert.equal(get().history.at(-1)?.transition?.reason, 'Funding shortfall');
    assert.equal(attempt('Approve payment'), false);
    run('Restore funding');
    assert.equal(get().status, 'Reviewed');
    assert.equal(attempt('Approve payment'), false);
    run(
      'Confirm funding',
      'Approve payment',
      'Record initiation',
      'Send remittance',
      'Match 999',
      'Confirm settlement',
      'Reconcile payment',
    );
    assert.equal(get().stage, 'complete', id);
    const claim = get();
    const prepared = claim.history.find((e) => e.action === 'Prepare payment run')!;
    const payout = prepared.payout;
    assert.ok(payout);
    assert.equal(payout.employer, 'WakeMed');
    assert.equal(payout.administrator, 'Rezilient');
    assert.equal(payout.clearinghouse, 'FinThrive');
    assert.equal(payout.trace, 'DEMO-' + id + '-1');
    assert.equal(
      payout.amount,
      claim.pricedLines.reduce((sum, line) => sum + line.allowed, 0),
    );
    assert.match(payout.payee, /^Example /);
    if (id === 'WM-10472') assert.equal(payout.payee, 'Example Regional Hospital');
    assert.equal(demoPayout({ ...claim, facility: 'Unmapped' }), null);
    assert.equal(
      ReviewCommand.safeParse({ id, action: prepared.action, revision: prepared.revision, payout })
        .success,
      false,
    );
    for (const action of [
      'Archive file',
      'Accept claim',
      'Approve claim',
      'Approve payment',
      'Record initiation',
      'Send remittance',
      'Confirm settlement',
      'Reconcile payment',
    ])
      assert.equal(get().history.filter((e) => e.action === action).length, 1, id + ' ' + action);
    replay();
  }
  assert.equal(counts.size, 5);
});

for (const kind of ['TA1', '999'] as const) {
  test('Rejected ' + kind + ' separates settlement from review and preserves evidence', (t) => {
    const { get, attempt, run, replay } = fixture(t, 1);
    run(
      ...toEligibility,
      'Check eligibility',
      'Price claim',
      'Approve claim',
      'Prepare payment run',
      'Confirm funding',
      'Approve payment',
      'Record initiation',
      'Send remittance',
    );
    const delivery = '835-' + get().id + '-1';
    const reject = `Simulate ${kind} rejection` as const;
    assert.equal(attempt(reject, delivery + '0'), false);
    assert.ok(attempt(reject, delivery));
    assert.equal(attempt('Match 999'), false);
    if (kind === '999') run('Confirm settlement');
    assert.equal(attempt('Restart demo'), false);
    assert.equal(attempt('Record 835 rejection review', delivery + '0'), false);
    assert.ok(attempt('Record 835 rejection review', delivery));
    assert.equal(attempt('Record 835 rejection review', delivery), false);
    if (kind === 'TA1') run('Confirm settlement');
    assert.equal(get().stage, 'awaitingCorrection');
    assert.deepEqual(
      get()
        .history.slice(-3)
        .map((e) => e.transition?.reason),
      Array(3).fill('835 rejected'),
    );
    assert.deepEqual(get().flowActions, ['Restart demo']);
    replay();
    run('Restart demo');
    replay();
  });
}

test('payment evidence requires the recorded payee, balanced lines and ordered decisions for one run', (t) => {
  const { get, run } = fixture(t, 1);
  run(
    ...toEligibility,
    'Check eligibility',
    'Price claim',
    'Approve claim',
    'Prepare payment run',
    'Confirm funding',
    'Approve payment',
    'Record initiation',
    'Send remittance',
    'Match 999',
    'Confirm settlement',
  );
  assert.equal(demoPaymentAudit(get(), 1), null);
  run('Reconcile payment');
  const report = demoPaymentAudit(get(), 1);
  assert.ok(report);
  assert.equal(report.netPaid, report.payout.amount);
  assert.equal(report.events[0]?.action, 'Approve claim');
  for (const damage of ['payee', 'amount', 'trace', 'legacy', 'approval', 'price', 'run']) {
    const c = structuredClone(get());
    const prep = c.history.find((e) => e.payout)!;
    if (damage === 'legacy') delete prep.payout;
    if (damage === 'payee') prep.payout!.payee = 'WakeMed';
    if (damage === 'amount') prep.payout!.amount++;
    if (damage === 'trace') prep.payout!.trace += '-other';
    if (damage === 'approval')
      c.history.find((e) => e.action === 'Approve payment')!.action = 'Confirm funding';
    if (damage === 'price') c.pricedLines[0]!.adjustment++;
    if (damage === 'run') prep.transition!.run++;
    assert.equal(demoPaymentAudit(c, 1), null, damage);
  }
  run('Simulate bank return', 'Record return review', 'Resolve bank return', 'Restart demo');
  assert.equal(demoPaymentAudit(get(), 1)?.netPaid, 0);
  assert.equal(demoPaymentAudit(get(), 2), null);
});
