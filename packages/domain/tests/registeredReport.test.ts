import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registeredReport, coverageLookup } from '@rez-claims/domain';
import { EmployerChange } from '@rez-claims/contracts';

const batch = crypto.randomUUID(),
  personId = crypto.randomUUID();
const approval = { action: 'APPROVE', amount: 6000 };
const claim = {
  personId,
  dates: ['2026-01-01', '2026-07-01'],
  billed: 10000,
  approved: 6000,
  payment: 'SETTLED',
  events: [approval, { action: 'SETTLE', amount: 6000 }],
};
const ledger = { settled: 6000, returned: 0 };
const term = EmployerChange.parse({
  action: 'add_coverage',
  revision: 2,
  group: 'SYN-A',
  plan: 'SYN-X',
  personId,
  eligibilityId: 'SYN-1',
  individual: 'SYN-IND',
  start: '2026-01-01',
  end: '2026-12-31',
});
assert.equal(term.action, 'add_coverage');
test('unresolved coverage remains in the run and out of group amounts', () => {
  for (const [history, reason] of [
    [[], 'No coverage'],
    [[term, { ...term, group: 'SYN-B' }], 'Overlapping coverage'],
    [
      [
        { ...term, end: '2026-06-30' },
        { ...term, plan: 'SYN-Y', start: '2026-07-01' },
      ],
      'Group or plan changed',
    ],
  ] as const) {
    const result = registeredReport(batch, [claim], [...history], ledger);
    assert.equal(result.unresolved[0]!.reason, reason);
    assert.equal(result.excluded, 1);
    assert.equal(result.unresolved[0]!.totals.net, 6000);
    assert.equal(result.groups.length, 0);
    assert.equal(result.totals.net, result.ledgerNet);
    assert.doesNotMatch(JSON.stringify(result), new RegExp(personId));
  }
});
test('unambiguous renewals count once, repeated claims for one person count once per person', () => {
  const history = [
    EmployerChange.parse({ ...term, end: '2026-06-30' }),
    EmployerChange.parse({ ...term, eligibilityId: 'SYN-2', start: '2026-07-01' }),
  ];
  const result = registeredReport(
    batch,
    [claim, { ...claim, events: [approval], payment: 'RESERVED' }],
    history,
    ledger,
  );
  assert.equal(result.groups[0]!.totals.people, 1);
  assert.equal(result.groups[0]!.totals.claims, 2);
  assert.equal(result.groups[0]!.totals.lines, 4);
  assert.equal(result.groups[0]!.totals.outstanding, 6000);
});
test('stop when settlement, return or independent journal totals disagree', () => {
  assert.throws(() => registeredReport(batch, [claim], [term], { ...ledger, settled: 5999 }));
  assert.throws(() => registeredReport(batch, [{ ...claim, events: [] }], [term], ledger));
  assert.throws(() =>
    registeredReport(
      batch,
      [{ ...claim, events: [...claim.events, { action: 'PAYMENT_RETURNED', amount: 3000 }] }],
      [term],
      { ...ledger, returned: 3000 },
    ),
  );
});

test('coverage labels use every date and never infer a group from a person alone', () => {
  const labels = coverageLookup([
    term,
    { ...term, group: 'SYN-B', start: '2026-06-01', end: '2026-06-30' },
  ]);
  assert.deepEqual(labels({ personId, dates: ['2026-01-01', '2026-12-31'] }), {
    group: 'SYN-A',
    plan: 'SYN-X',
  });
  assert.deepEqual(labels({ personId, dates: ['2026-04-01', '2026-06-30'] }), {
    reason: 'Overlapping coverage',
  });
  assert.deepEqual(labels({ personId, dates: ['2025-12-31'] }), { reason: 'No coverage' });
  assert.deepEqual(labels({ personId: null, dates: ['2026-01-01'] }), {
    reason: 'Missing identity',
  });
  assert.deepEqual(labels({ personId, dates: [] }), { reason: 'No coverage' });
});

test('registered summaries distinguish billed differences from savings and require approval evidence', () => {
  const r = registeredReport(batch, [claim], [term], ledger);
  assert.equal(r.groups[0]!.totals.billedDifference, 4000);
  assert.equal('savings' in r.totals, false);
  for (const events of [
    claim.events.slice(1),
    [...claim.events, approval],
    [{ ...approval, amount: 5999 }, claim.events[1]!],
  ]) {
    assert.throws(
      () => registeredReport(batch, [{ ...claim, events }], [term], ledger),
      /UNVERIFIED_APPROVAL/,
    );
  }
  assert.throws(
    () => registeredReport(batch, [{ ...claim, billed: 5999 }], [term], ledger),
    /UNVERIFIED_APPROVAL/,
  );
});
