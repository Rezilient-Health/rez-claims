import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LabEvent, LabPlan, LabOpening } from '@rez-claims/contracts';
import {
  claimCostShare,
  percentagePreview,
  openingImpact,
  benefitImpact,
  sameDayComparison,
  simulateBenefits,
} from '@rez-claims/domain/benefit-lab';

const plan: LabPlan = { individual: 10000, family: 15000, memberBps: 2000, hsa: false };
const opening: LabOpening[] = [
  { year: 2026, Subscriber: 6000, Dependent: 2000 },
  { year: 2027, Subscriber: 0, Dependent: 0 },
];
const first = {
  kind: 'service',
  id: 'SYN-A',
  member: 'Subscriber',
  date: '2026-03-10',
  allowed: 10000,
} as const;
const second = { ...first, id: 'SYN-B', member: 'Dependent' } as const;
const reverse = { kind: 'reverse', id: 'SYN-REV', target: 'SYN-A' } as const;
test('PL-01 below, at and above the individual limit with exact cent rounding', () => {
  for (const [allowed, deductible, coinsurance, planShare] of [
    [3900, 3900, 0, 0],
    [4000, 4000, 0, 0],
    [10000, 4000, 1200, 4800],
    [4003, 4000, 1, 2],
  ] as const) {
    const row = simulateBenefits(plan, opening, [{ ...first, allowed }]).rows![0]!;
    assert.deepEqual(
      [row.deductible, row.coinsurance, row.planShare],
      [deductible, coinsurance, planShare],
    );
    assert.equal(row.responsibility + row.planShare, allowed);
  }
  assert.equal(
    simulateBenefits({ ...plan, memberBps: 5000 }, opening, [{ ...first, allowed: 4001 }]).rows![0]!
      .coinsurance,
    1,
  );
});
test('PL-01 alternate plan changes cost share, HSA flag alone does not', () => {
  const base = simulateBenefits(plan, opening, [first]);
  assert.deepEqual(simulateBenefits({ ...plan, hsa: true }, opening, [first]), base);
  const alternate = simulateBenefits(
    { ...plan, hsa: true, individual: 25000, family: 40000 },
    opening,
    [first],
  );
  assert.equal(alternate.rows![0]!.responsibility, 10000);
  assert.equal(base.rows![0]!.responsibility, 5200);
});
test('PL-02 family cap, order for same-day claims, replay and reversal reallocation', () => {
  const before = structuredClone(opening);
  const initial = simulateBenefits(plan, opening, [first, second, first]);
  assert.deepEqual(
    initial.rows!.map((x) => x.deductible),
    [4000, 3000],
  );
  assert.equal(initial.replays, 1);
  assert.equal(initial.rows![1]!.familyRemaining, 0);
  const changed = simulateBenefits(plan, opening, [first, second, reverse, reverse]);
  assert.deepEqual(
    changed.rows!.map((x) => [x.id, x.deductible, x.planShare]),
    [['SYN-B', 7000, 2400]],
  );
  assert.equal(changed.replays, 1);
  assert.deepEqual(changed.reversed, ['SYN-A']);
  assert.deepEqual(opening, before);
});
test('PL-02 late submission uses service year and chronological order across rollover', () => {
  const later = { ...first, id: 'SYN-NEXT', date: '2027-01-01' };
  const result = simulateBenefits(plan, opening, [first, later, { ...second, date: '2026-02-01' }]);
  assert.deepEqual(
    result.rows!.map((r) => [r.id, r.deductible]),
    [
      ['SYN-B', 7000],
      ['SYN-A', 0],
      ['SYN-NEXT', 10000],
    ],
  );
});
test('invalid, conflicting or missing evidence never returns a partial split', () => {
  for (const events of [
    [reverse],
    [first, reverse, { ...reverse, id: 'SYN-2' }],
    [first, { ...first, allowed: 1 }],
    [first, { ...second, date: '2026-02-29' }],
    [first, { ...second, allowed: 1.1 }],
  ] as LabEvent[][])
    assert.equal(simulateBenefits(plan, opening, events).rows, undefined);
  assert.ok(simulateBenefits(null, opening, [first]).hold);
  assert.ok(simulateBenefits(plan, [], [first]).hold);
  assert.ok(simulateBenefits(plan, [...opening, opening[0]!], [first]).hold);
  assert.ok(
    simulateBenefits(plan, [{ year: 2026, Subscriber: 10000, Dependent: 9999 }], [first]).hold,
  );
});

test('PL-02 late service redistributes responsibility without moving next-year balances', () => {
  const late = { ...first, id: 'SYN-LATE', date: '2026-02-01', allowed: 5000 };
  const next = { ...first, id: 'SYN-NEXT', date: '2027-01-01' };
  const events = [first, second, next, late];
  const delta = benefitImpact(plan, opening, events)!;
  assert.deepEqual(
    delta.changes.map((c) => [c.id, c.from?.responsibility, c.to?.responsibility]),
    [
      ['SYN-LATE', undefined, 4200],
      ['SYN-A', 5200, 2000],
    ],
  );
  assert.deepEqual([delta.memberDelta, delta.planDelta], [1000, 4000]);
  const undo = benefitImpact(plan, opening, [
    ...events,
    { kind: 'reverse', id: 'SYN-UNDO', target: late.id },
  ])!;
  assert.deepEqual([undo.memberDelta, undo.planDelta], [-1000, -4000]);
  assert.deepEqual(
    undo.changes.map((c) => [c.id, c.from?.responsibility, c.to?.responsibility]),
    [
      ['SYN-LATE', 4200, undefined],
      ['SYN-A', 2000, 5200],
    ],
  );
  const replay = benefitImpact(plan, opening, [...events, late])!;
  assert.equal(replay.replay, true);
  assert.deepEqual(replay.changes, []);
  assert.equal(benefitImpact(plan, [], events), undefined);
  assert.equal(benefitImpact(plan, opening, [first, { ...first, allowed: 50 }]), undefined);
});

test('PL-02 opposite same-day order changes the split but preserves service years and replay identity', () => {
  const next = { ...first, id: 'SYN-NEXT', date: '2027-01-01' };
  const events = [next, first, second, first];
  const result = simulateBenefits(plan, opening, events, 'opposite');
  assert.equal(result.replays, 1);
  assert.deepEqual(
    result.rows?.map((r) => [r.id, r.deductible, r.responsibility]),
    [
      ['SYN-B', 7000, 7600],
      ['SYN-A', 0, 2000],
      ['SYN-NEXT', 10000, 10000],
    ],
  );
  assert.deepEqual(
    simulateBenefits(plan, opening, [...events, reverse], 'opposite'),
    simulateBenefits(plan, opening, [...events, reverse]),
  );
  assert.equal(simulateBenefits(plan, opening, [reverse, first], 'opposite').rows, undefined);
});

test('PL-02 missing years identify only active unique services and never yield a partial total', () => {
  const later = { ...first, id: 'SYN-JAN', date: '2027-01-01' };
  const events = [later, first, second, first, reverse];
  const all = simulateBenefits(plan, [], events);
  assert.deepEqual(all.missingYears, [
    { year: 2026, services: ['SYN-B'] },
    { year: 2027, services: ['SYN-JAN'] },
  ]);
  assert.equal(all.rows, undefined);
  const partial = simulateBenefits(plan, opening.slice(0, 1), events);
  assert.deepEqual(partial.missingYears, [{ year: 2027, services: ['SYN-JAN'] }]);
  assert.equal(partial.rows, undefined);
  assert.equal(benefitImpact(plan, opening.slice(0, 1), events), undefined);
  const restored = simulateBenefits(plan, opening, events);
  assert.deepEqual(
    restored.rows?.map((r) => [r.id, r.deductible]),
    [
      ['SYN-B', 7000],
      ['SYN-JAN', 10000],
    ],
  );
  const undone = simulateBenefits(plan, opening.slice(0, 1), [
    ...events,
    { kind: 'reverse', id: 'SYN-CANCEL', target: later.id },
  ]);
  assert.deepEqual(
    undone.rows?.map((r) => r.id),
    ['SYN-B'],
  );
});

test('PL-02 credit correction compares identical service histories and holds conflicting inputs', () => {
  const corrected = [{ ...opening[0]!, Subscriber: 8000 }, opening[1]!];
  const next = { ...first, id: 'SYN-NEXT', date: '2027-01-01' };
  const events = [first, second, next, first];
  const result = openingImpact(plan, opening, corrected, events)!;
  assert.deepEqual(
    result.changes.map((c) => [
      c.to.id,
      c.from.deductible,
      c.to.deductible,
      c.from.responsibility,
      c.to.responsibility,
    ]),
    [['SYN-A', 4000, 2000, 5200, 3600]],
  );
  assert.deepEqual([result.memberDelta, result.planDelta], [-1600, 1600]);
  assert.equal(openingImpact(plan, opening, [corrected[0]!], events), undefined);
  assert.equal(
    openingImpact(plan, opening, [{ ...corrected[0]!, Subscriber: 10001 }], events),
    undefined,
  );
  assert.equal(
    openingImpact(plan, opening, corrected, [...events, reverse])!.changes[0]!.to.id,
    second.id,
  );
  assert.equal(opening[0]!.Subscriber, 6000);
});

test('claim illustration balances each line and rolls over by service date without changing inputs', () => {
  const lines = [
    { date: '2027-01-01', allowed: 5000 },
    { date: '2026-12-31', allowed: 4003 },
    { date: '2026-12-31', allowed: 12 },
  ];
  const original = structuredClone({ lines, opening });
  const split = claimCostShare(plan, opening, 'Subscriber', lines, 9015)!;
  assert.deepEqual(
    split.rows.map((r) => [r.id, r.deductible, r.coinsurance, r.planShare]),
    [
      ['SYN-2', 4000, 1, 2],
      ['SYN-3', 0, 2, 10],
      ['SYN-1', 5000, 0, 0],
    ],
  );
  assert.equal(split.responsibility, 9003);
  assert.equal(split.planShare, 12);
  assert.deepEqual({ lines, opening }, original);
  assert.equal(claimCostShare(plan, opening, 'Dependent', lines, 9015)?.planShare, 0);
});
test('incomplete pricing, missing year or mismatched total withholds the entire split', () => {
  const line = { date: '2026-05-01', allowed: 500 };
  for (const other of [
    { allowed: null },
    { allowed: 0 },
    { allowed: 500 },
    { ...line, date: '2026-02-31' },
    { ...line, date: '2027-01-01' },
    { ...line, allowed: 499 },
  ]) {
    assert.equal(
      claimCostShare(plan, opening.slice(0, 1), 'Subscriber', [line, other], 1000),
      undefined,
    );
  }
  assert.equal(
    claimCostShare(plan, opening, 'Subscriber', [line, { ...line, allowed: 0 }], 500),
    undefined,
  );
  assert.equal(claimCostShare(plan, opening, 'Subscriber', [line], 501), undefined);
});

test('percentage preview rounds each service, preserves original pricing and balances both shares', () => {
  const line = Object.freeze({ date: '2026-01-02', billed: 10001, allowed: 4200 });
  const lines = [line, line];
  const preview = percentagePreview(lines, '50.00')!;
  assert.equal(preview.total, 10002);
  assert.equal(percentagePreview(lines, '12.34')?.total, 2468);
  const split = claimCostShare(plan, opening, 'Subscriber', preview.lines, preview.total)!;
  assert.equal(split.responsibility, 5200);
  assert.equal(split.planShare, 4802);
  assert.equal(line.allowed, 4200);
});
test('percentage preview rejects partial totals, unsafe charges and malformed rates', () => {
  const line = { billed: 10000, allowed: 5000 };
  for (const input of ['', '0', '-5', '100.01', '1e1', '2.555', '5%'])
    assert.equal(percentagePreview([line], input), undefined);
  for (const billed of [0, -1, 1.1, 4999, Infinity])
    assert.equal(percentagePreview([line, { ...line, billed }], '100'), undefined);
  assert.equal(percentagePreview([line, { ...line, allowed: null }], '100'), undefined);
  assert.equal(percentagePreview([line, { billed: 1, allowed: 1 }], '0.01'), undefined);
  assert.equal(
    percentagePreview([line, { ...line, billed: Number.MAX_SAFE_INTEGER }], '100'),
    undefined,
  );
});

test('fictional copay follows deductible, caps at allowance and never credits the deductible', () => {
  const example = { ...plan, copay: 2500 };
  for (const [allowed, copay, coinsurance, planShare] of [
    [3000, 0, 0, 0], [4500, 500, 0, 0], [10000, 2500, 700, 2800],
  ] as const) {
    const row = simulateBenefits(example,opening,[{...first,allowed}]).rows![0]!;
    assert.deepEqual([row.copay,row.coinsurance,row.planShare],[copay,coinsurance,planShare]);
    assert.equal(row.responsibility + row.planShare,allowed);
    assert.equal(row.individualRemaining,Math.max(0,4000-allowed));
  }
  const later = {...second,date:'2027-01-01'};
  const rebuilt = simulateBenefits(example,opening,[later,second,first,reverse]);
  assert.deepEqual(rebuilt.rows,simulateBenefits(example,opening,[second,later]).rows);
  assert.ok(simulateBenefits({...plan,copay:-1},opening,[first]).hold);
});

test('aggregate family credit can exceed one individual limit and never crosses years', () => {
  const aggregate = { ...plan, design: 'AGGREGATE' as const };
  const later = { ...second, date: '2026-04-01' };
  const next = { ...first, id: 'SYN-NEXT', date: '2027-01-01' };
  const events = [later, next, first];
  const result = simulateBenefits(aggregate, opening, events);
  assert.deepEqual(result.rows?.map(r => [r.id, r.deductible, r.individualRemaining, r.planShare]), [
    ['SYN-A', 7000, null, 2400], ['SYN-B', 0, null, 8000], ['SYN-NEXT', 10000, null, 0],
  ]);
  assert.deepEqual(simulateBenefits({ ...aggregate, hsa: true }, opening, events), result);
  assert.deepEqual(simulateBenefits(aggregate, opening, [...events, reverse, reverse]).rows,
    simulateBenefits(aggregate, opening, [later, next]).rows);
  assert.deepEqual(benefitImpact(aggregate, opening, events)?.changes.map(r => r.id), [first.id, second.id]);
  const credits = [{ year: 2026 as const, Subscriber: 12000, Dependent: 2000 }];
  assert.equal(simulateBenefits(plan, credits, [first]).rows, undefined);
  assert.equal(simulateBenefits(aggregate, credits, [first]).rows?.[0]?.deductible, 1000);
  assert.ok(simulateBenefits(aggregate, [{...credits[0]!, Subscriber:13001}], [first]).hold);
  assert.ok(simulateBenefits(aggregate, credits, events).missingYears);
  const split = claimCostShare(aggregate, credits, 'Subscriber', [{date:first.date,allowed:10000}],10000)!;
  assert.deepEqual([split.responsibility,split.planShare], [2800,7200]);
});

test('closing credits expose a shift within a family even with no family total change', () => {
  const next = { ...first, id: 'SYN-NEXT', date: '2027-01-01' };
  const events = [first, second, next, reverse];
  const effect = benefitImpact(plan, opening, events)!;
  assert.deepEqual(effect.credits, [{
    from: { year: 2026, Subscriber: 10000, Dependent: 5000 },
    to: { year: 2026, Subscriber: 6000, Dependent: 9000 },
  }]);
  assert.deepEqual(benefitImpact(plan, opening, [...events, reverse])!.credits, []);
  const added = benefitImpact(plan, opening, [...events, {...next, id:'SYN-2027',member:'Dependent'}])!;
  assert.deepEqual(added.credits.map(c => c.to.year), [2027]);
});

test('a corrected opening can change closing credit with identical service amounts', () => {
  const corrected = [{...opening[0]!, Subscriber: 7500}, opening[1]!];
  for (const design of ['EMBEDDED','AGGREGATE'] as const) {
    const result = openingImpact({...plan, design, hsa:true}, opening, corrected, [{...first, allowed:2000}])!;
    assert.deepEqual(result.changes, []);
    assert.deepEqual(result.credits, [{
      from:{year:2026, Subscriber:8000, Dependent:2000},
      to:{year:2026, Subscriber:9500, Dependent:2000},
    }]);
  }
});

test('late family service and reversal restore both shares without altering the new year', () => {
  const next = {...first, id:'SYN-NEXT', date:'2027-01-01'};
  const late = {...first, date:'2026-02-20'};
  for (const design of ['EMBEDDED','AGGREGATE'] as const) {
    const terms = {...plan, design, hsa:true, copay:500};
    const history = [second,next];
    const initial = simulateBenefits(terms, opening, history);
    const added = benefitImpact(terms, opening, [...history,late])!;
    const removed = benefitImpact(terms, opening, [...history,late,reverse])!;
    assert.deepEqual(added.changes.map(change=>change.id), [late.id,second.id]);
    assert.equal(added.memberDelta + added.planDelta, late.allowed);
    assert.equal(added.memberDelta + removed.memberDelta, 0);
    assert.equal(added.planDelta + removed.planDelta, 0);
    assert.deepEqual(removed.credits, added.credits.map(({from,to})=>({from:to,to:from})));
    const final = simulateBenefits(terms, opening, [...history,late,reverse,reverse]);
    assert.deepEqual(final.rows, initial.rows);
    assert.deepEqual(final.balances, initial.balances);
    assert.equal(final.replays, 1);
  }
});

test('same-day order can redistribute credit without changing total cost', () => {
  const { result, comparison } = sameDayComparison(plan, opening, [first, second, second]);
  assert.deepEqual(result, simulateBenefits(plan, opening, [first, second, second]));
  assert.equal(comparison?.services.length, 2);
  assert.equal(comparison?.memberDelta, 0);
  assert.equal(comparison?.planDelta, 0);
  assert.deepEqual(comparison?.credits, [{
    from: { year: 2026, Subscriber: 10000, Dependent: 5000 },
    to: { year: 2026, Subscriber: 6000, Dependent: 9000 },
  }]);
  for (const events of [[first, first], [first, second, reverse], [first, {...second, date:'2027-03-10'}]])
    assert.equal(sameDayComparison(plan, opening, events).comparison, undefined);
  assert.equal(sameDayComparison(plan, [], [first, second]).comparison, undefined);
});

test('a capped copay changes plan and member shares in opposite directions', () => {
  const { comparison } = sameDayComparison({ ...plan, copay: 2500 }, opening, [first, { ...second, allowed: 4000 }]);
  assert.equal(comparison?.memberDelta, -800);
  assert.equal(comparison?.planDelta, 800);
  assert.deepEqual(comparison?.services.map(({ row, alternative }) => [row.copay, alternative.copay]), [[2500,2500],[1000,0]]);
});
