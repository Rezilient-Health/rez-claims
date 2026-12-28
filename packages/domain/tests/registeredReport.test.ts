import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstServiceInPeriod, registeredReport, coverageLookup } from '@rez-claims/domain';
import { EmployerChange, RegisteredReport, employerSavings, compareEmployerSavings } from '@rez-claims/contracts';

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

test('report contract reconciles every bucket without summing unique people across plans', () => {
  const second = { ...term, plan: 'SYN-Y', start: '2027-01-01', end: '2027-12-31' };
  const r = registeredReport(
    batch,
    [claim, { ...claim, dates: ['2027-01-01'] }, { ...claim, personId: null }],
    [term, second],
    { settled: 18000, returned: 0 },
  );
  assert.equal(r.totals.people, 1);
  assert.equal(r.groups.length, 2);
  assert.equal(r.employers.length, 1);
  const employer = r.employers[0]!;
  assert.equal(employer.totals.people, 1);
  assert.equal(employer.totals.claims, 2);
  assert.equal(employer.totals.net, 12000);
  assert.equal(employer.totals.lines, 3);
  const first = r.groups[0]!;
  for (const change of [
    { employers: [] },
    { employers: [employer, employer] },
    { employers: [{ ...employer, group: 'SYN-Z' }] },
    { employers: [{ ...employer, totals: r.groups[0]!.totals }] },
    { employers: [{ ...employer, totals: { ...employer.totals, people: 2 } }] },
    { ledgerNet: 0 },
    { excluded: 0 },
    { unresolved: [] },
    { groups: [first, first] },
    { groups: [first] },
    { unresolved: [...r.unresolved, ...r.unresolved] },
    ...Object.keys(r.totals)
      .map((k) => ({ totals: { ...r.totals, [k]: 0 } }))
      .filter(({ totals }) => JSON.stringify(totals) !== JSON.stringify(r.totals)),
    { groups: [{ ...first, totals: { ...first.totals, net: 0 } }, r.groups[1]] },
    { totals: { ...r.totals, settled: 19000, returned: 1000 } },
  ])
    assert.equal(RegisteredReport.safeParse({ ...r, ...change }).success, false);
  assert.equal(registeredReport(batch, [], [], { settled: 0, returned: 0 }).totals.claims, 0);
});

test('site amounts reconcile across systems, renewals and returns without double counting a member', () => {
  const north = { system: 'SYN-X', location: 'SYN-NORTH' };
  const south = { system: 'SYN-Y', location: 'SYN-SOUTH' };
  const route = {
    action: 'add_route' as const,
    group: term.group,
    plan: 'SYN-X',
    revision: 1,
    contract: 'SYN-C',
    funding: 'SYN-F',
    schedule: 'SYN-S',
    start: '2026-01-01',
    end: '2026-12-31',
    ...north,
  };
  const returned = {
    ...claim,
    site: south,
    events: [...claim.events, { action: 'PAYMENT_RETURNED', amount: 6000 }],
  };
  const r = registeredReport(
    batch,
    [{ ...claim, site: north }, returned, { ...claim, site: north, dates: ['2027-01-01'] }],
    [
      term,
      route,
      { ...route, ...south },
      { ...term, plan: 'SYN-Y', start: '2027-01-01', end: '2027-12-31' },
      { ...route, plan: 'SYN-Y', start: '2027-01-01', end: '2027-12-31' },
    ],
    { settled: 18000, returned: 6000 },
  );
  assert.equal(r.employers[0]!.totals.people, 1);
  assert.equal(r.employers[0]!.totals.net, 12000);
  assert.equal(r.groups.length, 2);
  const [a, b] = r.groups;
  assert.equal(a!.totals.people, 1);
  assert.deepEqual(
    a!.sites.map((s) => [s.site, s.totals.net, s.totals.returned]),
    [
      [north, 6000, 0],
      [south, 0, 6000],
    ],
  );
  assert.equal(b!.sites[0]!.totals.net, 6000);
  for (const sites of [
    [],
    a!.sites.slice(1),
    [a!.sites[0], a!.sites[0]],
    a!.sites.map((row) => ({ ...row, site: north })),
  ]) {
    assert.equal(RegisteredReport.safeParse({ ...r, groups: [{ ...a, sites }, b] }).success, false);
  }
  for (const extra of [
    [],
    [route, route],
    [{ ...route, end: '2026-06-30' }],
    [{ ...route, group: 'SYN-B' }],
    [{ ...route, location: 'SYN-OTHER' }],
  ]) {
    const report = registeredReport(batch, [{ ...claim, site: north }], [term, ...extra], ledger);
    assert.deepEqual(report.groups[0]!.sites, [{ site: null, totals: report.totals }]);
  }
});

test('first service cohorts keep a multi-line claim together across adjacent periods', () => {
  const dates = ['2026-07-01', '2026-06-30', '2026-07-02'];
  assert.equal(firstServiceInPeriod(dates, { from: '2026-06-30', through: '2026-06-30' }), true);
  assert.equal(firstServiceInPeriod(dates, { from: '2026-07-01', through: '2026-12-31' }), false);
  assert.equal(firstServiceInPeriod(dates, { from: '2026-01-01', through: '2026-06-29' }), false);
  assert.throws(() => firstServiceInPeriod([], { from: '2026-01-01', through: '2026-12-31' }));
});

test('GR-02 late claims retain the prior employer and cross-transfer lines stay unresolved', () => {
  const prior = { ...term, end: '2026-06-30' };
  const next = { ...term, group: 'SYN-B', start: '2026-07-01' };
  const lookup = coverageLookup([next, prior]);
  assert.deepEqual(lookup({ personId, dates: ['2026-07-01'] }), { group: 'SYN-B', plan: 'SYN-X' });
  assert.deepEqual(lookup({ personId, dates: ['2026-06-30'] }), { group: 'SYN-A', plan: 'SYN-X' });
  const dates = ['2026-07-01', '2026-06-30'];
  assert.deepEqual(lookup({ personId, dates }), { reason: 'Group or plan changed' });
  const report = registeredReport(batch, [{ ...claim, dates }], [next, prior], ledger);
  assert.equal(report.groups.length, 0);
  assert.equal(report.unresolved[0]!.reason, 'Group or plan changed');
  assert.equal(report.unresolved[0]!.totals.net, 6000);
});

test('benchmark evidence is scoped to one dated service and incomplete plans withhold savings', () => {
  const id = crypto.randomUUID();
  const source = { digest: 'a'.repeat(64), lines: [1, 2] };
  const site = { system: 'SYN-SYSTEM', location: 'SYN-NORTH' };
  const route = EmployerChange.parse({
    action: 'add_route',
    revision: 1,
    group: term.group,
    plan: term.plan,
    ...site,
    contract: 'SYN-C',
    funding: 'SYN-F',
    schedule: 'SYN-S',
    start: term.start,
    end: term.end,
  });
  const first = {
    batch,
    claim: id,
    digest: source.digest,
    group: term.group,
    plan: term.plan,
    ...site,
    line: 1,
    date: claim.dates[0]!,
    amount: 1000,
  };
  const second = { ...first, line: 2, date: claim.dates[1]!, amount: 3000 };
  const run = (entries: (typeof first)[], history = [term, route]) =>
    registeredReport(batch, [{ ...claim, id, source, site }], history, ledger, {
      mode: 'synthetic-reference',
      source: 'SYN-BASE',
      revision: 1,
      confirmed: true,
      entries,
    });
  const plan = run([second, first]).groups[0]!;
  assert.equal(plan.benchmark!.amount! - plan.totals.approved, -2000);
  assert.equal(run([first]).groups[0]!.benchmark!.amount, null);
  assert.equal(run([first, second], [term]).groups[0]!.benchmark!.unverifiedSite, 2);
  assert.equal(run([first, second, first]).groups[0]!.benchmark!.conflicting, 1);
  for (const patch of [
    { digest: 'b'.repeat(64) },
    { group: 'SYN-B' },
    { plan: 'SYN-Y' },
    { location: 'SYN-SOUTH' },
    { date: '2026-02-01' },
    { batch: crypto.randomUUID() },
    { claim: crypto.randomUUID() },
  ]) {
    const b = run([first, { ...second, ...patch }]).groups[0]!.benchmark!;
    assert.equal(b.amount, null);
    assert.equal(b.matched, 1);
  }
  const r = run([first]);
  r.groups[0]!.benchmark!.amount = 1000;
  assert.equal(RegisteredReport.safeParse(r).success, false);
  assert.ok(!JSON.stringify(r).includes(source.digest));
});

test('employer savings require every plan in one revision and exclude other employers and unmatched claims', () => {
  const site = { system: 'SYN-SYSTEM', location: 'SYN-NORTH' };
  const source = { digest: 'a'.repeat(64), lines: [1] };
  const claims = ['SYN-X', 'SYN-Y', 'SYN-Z', 'SYN-U'].map(() => ({
    ...claim, dates: ['2026-01-01'], personId: crypto.randomUUID(), id: crypto.randomUUID(), site, source,
  }));
  const history = claims.slice(0, 3).flatMap(({ personId }, i) => {
    const group = i === 2 ? 'SYN-B' : 'SYN-A';
    const plan = 'SYN-' + ['X', 'Y', 'Z'][i];
    return [
      EmployerChange.parse({ ...term, personId, group, plan }),
      EmployerChange.parse({
        action: 'add_route', revision: 1, group, plan, ...site,
        contract: 'SYN-C', funding: 'SYN-F', schedule: 'SYN-S', start: term.start, end: term.end,
      }),
    ];
  });
  const report = registeredReport(batch, claims, history, { settled: 24000, returned: 0 }, {
    mode: 'synthetic-reference', source: 'SYN-BASE', revision: 2, confirmed: true,
    entries: claims.slice(0, 2).map(({ id }, i) => ({
      batch, claim: id, digest: source.digest, group: 'SYN-A', plan: i ? 'SYN-Y' : 'SYN-X',
      ...site, line: 1, date: '2026-01-01', amount: i ? 8000 : 2000,
    })),
  });
  assert.equal(report.excluded, 1);
  assert.deepEqual(employerSavings(report, 'SYN-A'), {
    source: 'SYN-BASE', revision: 2, amount: 10000, savings: -2000,
  });
  assert.equal(employerSavings(report, 'SYN-B'), null);
  assert.equal(employerSavings(report, 'SYN-C'), null);
  for (const patch of [{ revision: 1 }, { source: 'SYN-OTHER' }, { amount: Number.MAX_SAFE_INTEGER }]) {
    const copy = structuredClone(report);
    Object.assign(copy.groups.find(p => p.plan === 'SYN-X')!.benchmark!, patch);
    assert.equal(employerSavings(RegisteredReport.parse(copy), 'SYN-A'), null);
  }
  delete report.groups.find(p => p.plan === 'SYN-Y')!.benchmark;
  assert.equal(employerSavings(report, 'SYN-A'), null);
});


test('compare employer savings only for matching periods, references and complete lines', () => {
  const site = { system: 'SYN-SYSTEM', location: 'SYN-NORTH' };
  const id = crypto.randomUUID(), digest = 'b'.repeat(64);
  const group = 'SYN-A', plan = 'SYN-X';
  const run = (amount: number) => {
    const batch = crypto.randomUUID();
    return registeredReport(batch, [{
      ...claim, id, site, dates: ['2026-01-01'], source: { digest, lines: [1] },
    }], [
      EmployerChange.parse({ ...term, group, plan }),
      EmployerChange.parse({
        action: 'add_route', revision: 1, group, plan, ...site,
        contract: 'SYN-C', funding: 'SYN-F', schedule: 'SYN-S', start: term.start, end: term.end,
      }),
    ], { settled: 6000, returned: 0 }, {
      mode: 'synthetic-reference', source: 'SYN-BASE', revision: 2, confirmed: true,
      entries: [{ batch, claim: id, digest, group, plan, ...site, line: 1, date: '2026-01-01', amount }],
    });
  };
  const baseline = run(9000), current = run(5000);
  const compare = () => compareEmployerSavings({ current, baseline }, group);
  assert.equal(compare().change, -4000);
  assert.equal(compareEmployerSavings({ current, baseline: current }, group).change, undefined);
  assert.match(compareEmployerSavings({ current, baseline }, 'SYN-B').reason!, /Neither run/);
  baseline.period = { from: '2026-01-01', through: '2026-01-31' };
  assert.match(compare().reason!, /service period/);
  current.period = baseline.period;
  assert.equal(compare().change, -4000);
  const b = baseline.groups[0]!.benchmark!;
  b.revision++;
  assert.match(compare().reason!, /revision/);
  b.revision--;
  b.amount = Number.MAX_SAFE_INTEGER;
  current.groups[0]!.benchmark!.amount = 0;
  assert.equal(compare().change, -Number.MAX_SAFE_INTEGER);
  delete baseline.groups[0]!.benchmark;
  assert.match(compare().reason!, /baseline needs/);
});

test('employer totals reject repeated claims and malformed lines before coverage or benchmark selection', () => {
  const id = crypto.randomUUID();
  const double = { settled: 12000, returned: 0 };
  assert.throws(() => registeredReport(batch, [{ ...claim, id }, { ...claim, id: id.toUpperCase() }],
    [], double), /INVALID_REPORT_CLAIM_ID/);
  for (const lines of [[1], [1,1], [1,0], [1,2,3]]) {
    const source = { digest: 'a'.repeat(64), lines };
    assert.throws(() => registeredReport(batch, [{ ...claim, id, source }], [], ledger), /INVALID_REPORT_LINES/);
  }
  const dates = ['2026-01-01', '2026-02-29'];
  assert.throws(() => registeredReport(batch, [{ ...claim, dates }], [term], ledger), /INVALID_SERVICE_DATE/);
  assert.throws(() => firstServiceInPeriod(dates, { from: term.start, through: term.end }), /INVALID_SERVICE_DATE/);
});
