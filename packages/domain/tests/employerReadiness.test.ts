import { checkEmployerChange, verifyEmployerRoute } from '@rez-claims/domain';
import { planRouteGap } from '@rez-claims/domain/routing-preview';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { employerReadiness, employerPeriod } from '@rez-claims/domain/routing-preview';
import type { EmployerChange } from '@rez-claims/contracts';
const group = 'SYN-A';
const registration = {
  action: 'register_employer',
  group,
  issuer: 'SYN-I',
  roster: 'SYN-R',
  revision: 0,
} as const;
const period = { group, start: '2026-01-01', end: '2026-12-31', plan: 'SYN-P' };
const route = {
  ...period,
  revision: 1,
  action: 'add_route',
  system: 'SYN-X',
  location: 'SYN-N',
  schedule: 'SYN-S',
  funding: 'SYN-F',
  contract: 'SYN-C',
} as const;
const member = {
  ...period,
  revision: 2,
  action: 'add_coverage',
  personId: crypto.randomUUID(),
  individual: 'SYN-1',
  eligibilityId: 'SYN-ID',
} as const;
const history = [registration, route, member];
const check = (rows: EmployerChange[], date = period.start, scope = group) =>
  employerReadiness(rows, group, date, scope, 'admin');
test('GR-03 check only dated group references, matching scope and active enrollment', () => {
  assert.deepEqual(check(history).gaps, []);
  assert.deepEqual(check(history, period.end).gaps, []);
  assert.deepEqual(check(history, '2027-01-01').gaps, ['route', 'coverage']);
  assert.deepEqual(check(history, period.start, 'SYN-B').gaps, ['reportingGroup']);
  assert.deepEqual(check([registration, route]).gaps, ['coverage']);
  assert.deepEqual(check([registration, member]).unrouted, [period.plan]);
  assert.deepEqual(check([...history, { ...route, location: 'SYN-E', plan: 'SYN-OTHER' }]).gaps, [
    'coverage',
  ]);
  assert.deepEqual(check([...history, { ...route, location: 'SYN-E' }]).gaps, []);
  assert.deepEqual(check([...history, { ...route }]).gaps, ['duplicateRoute']);
  assert.deepEqual(check([...history, { ...member, group: 'SYN-B' }]).gaps, ['overlap']);
  assert.deepEqual(
    check([...history, { ...member, group: 'SYN-B', personId: crypto.randomUUID() }]).gaps,
    [],
  );
  assert.ok(check(history, '2026-02-29').error);
  for (const role of ['reviewer', 'benefits', 'pricing', 'finance', 'observer'] as const)
    assert.deepEqual(employerReadiness(history, group, period.start, group, role), {
      error: 'Administrator access required',
    });
});

test('GR-02 one-day route gap remains visible alongside a valid second site', () => {
  const other = { ...route, location: 'SYN-OTHER' };
  const rows = [
    registration,
    member,
    other,
    { ...route, end: '2026-04-30' },
    { ...route, start: '2026-05-02', schedule: 'SYN-NEXT' },
  ];
  const run = employerPeriod(rows, group, '2026-04-29', '2026-05-03', group, 'sandbox', route);
  assert.equal(run.clear, false);
  assert.deepEqual(
    run.windows?.map((w) => [w.date, w.through, w.gaps]),
    [
      ['2026-04-29', '2026-04-30', []],
      ['2026-05-01', '2026-05-01', ['site']],
      ['2026-05-02', '2026-05-03', []],
    ],
  );
  assert.equal(run.windows?.[2]?.records[1]?.schedule, 'SYN-NEXT');
  assert.equal(employerPeriod(rows, group, period.start, period.end, group, 'admin').clear, true);
  assert.ok(employerPeriod(rows, group, period.end, period.start, group, 'admin').error);
  assert.ok(employerPeriod(rows, group, period.start, period.end, group, 'finance').error);
});
test('GR-03 enrollment gaps and cross-group conflicts are confined to affected dates', () => {
  const rows = [
    registration,
    route,
    { ...member, start: '2026-01-02' },
    { ...member, start: '2026-01-03', end: '2026-01-03', group: 'SYN-OTHER' },
  ];
  const run = employerPeriod(rows, group, period.start, '2026-01-04', group, 'admin');
  assert.deepEqual(
    run.windows?.map((w) => w.gaps),
    [['coverage'], [], ['overlap'], []],
  );
});

test('GR-02 continuous same-site renewals allow one term but never bridge other groups, sites or gaps', () => {
  const term = { ...member, revision: 3 };
  const prior = { ...route, revision: 2, end: '2026-06-30' };
  const next = { ...route, start: '2026-07-01', schedule: 'SYN-V2', funding: 'SYN-F2' };
  const rows = [registration, next, prior];
  assert.doesNotThrow(() => checkEmployerChange(rows, term));
  assert.equal(planRouteGap(rows, term), null);
  for (const patch of [
    { plan: 'SYN-Q' },
    { location: 'SYN-S' },
    { system: 'SYN-Y' },
    { start: '2026-07-02' },
  ]) {
    const invalid = [registration, { ...next, ...patch }, prior];
    assert.equal(planRouteGap(invalid, term), '2026-07-01');
    assert.throws(() => checkEmployerChange(invalid, term), /MISSING_PLAN_ROUTE/);
  }
  assert.equal(planRouteGap([prior, { ...next, group: 'SYN-OTHER' }], term), '2026-07-01');
  const leap = { ...term, start: '2028-02-28', end: '2028-03-01' };
  assert.equal(
    planRouteGap(
      [
        { ...route, start: leap.start, end: leap.start },
        { ...next, start: leap.end, end: leap.end },
      ],
      leap,
    ),
    '2028-02-29',
  );
  assert.throws(() => checkEmployerChange(rows, { ...term, revision: 2 }), /STALE_GROUP/);
});

test('required comparison follows the selected site across network and form changes', () => {
  const comparison = { forms: 'BOTH', network: 'SYN-N1', confirmed: true } as const;
  const rows = [
    registration, member,
    { ...route, location: 'SYN-OTHER', comparison },
    { ...route, end: '2026-01-01' },
    { ...route, start: '2026-01-02', end: '2026-01-02', comparison },
    { ...route, start: '2026-01-03', comparison: { ...comparison, network: 'SYN-N2', forms: 'PB' as const } },
  ];
  const args = [rows, group, period.start, period.end, group, 'admin'] as const;
  const request = { form: 'HB_OUTPATIENT', network: 'SYN-N1' } as const;
  assert.ok(employerPeriod(...args, undefined, request).error);
  assert.equal(employerPeriod(...args, route).clear, true);
  const review = employerPeriod(...args, route, request);
  assert.equal(review.clear, false);
  assert.deepEqual(review.windows?.map(w => w.gaps), [['comparisonOff'], [], ['claimType', 'network']]);
  assert.deepEqual(employerPeriod(...args, route, { form: 'PB' }).windows?.map(w => w.gaps),
    [['comparisonOff'], [], []]);
  assert.equal(employerPeriod(...args, { ...route, location: 'SYN-OTHER' }, request).clear, true);
});

test('comparison rejects invalid calendar dates even within a configured year', () => {
  const network = 'SYN-NET';
  const history = [registration, { ...route, comparison: { forms: 'BOTH', network, confirmed: true } }] as const;
  const scope = {
    ...route, revision: 2, network, roster: registration.roster, enabled: true as const,
    organization: 'SYN-ORG', receipt: crypto.randomUUID(), ordinal: 1,
  };
  const check = (date: string) => verifyEmployerRoute([...history], scope,
    { group, form: '837P', lines: [{ dates: [date] }] });
  assert.equal(check('20260228'), null);
  assert.equal(check('20260229'), 'Verify service date');
  assert.equal(check('20260431'), 'Verify service date');
});

test('a continuous membership can span renewals that require separate claim comparisons', () => {
  const comparison = { forms: 'BOTH', network: 'SYN-N1', confirmed: true } as const;
  const initial = { ...route, end: '2026-06-30', comparison };
  const renewal = { ...route, start: '2026-07-01', comparison };
  for (const form of ['PB', 'HB_OUTPATIENT'] as const) {
    for (const [change, reason] of [
      [{ schedule: 'SYN-V2' }, 'scheduleChanged'],
      [{ contract: 'SYN-C2' }, 'contractChanged'],
      [{ funding: 'SYN-F2' }, 'fundingChanged'],
      [{ comparison: { ...comparison, network: 'SYN-N2' } }, 'networkChanged'],
    ] as const) {
      const rows = [registration, member, { ...renewal, ...change }, initial];
      const args = [rows, group, initial.end, renewal.start, group, 'admin', route] as const;
      assert.equal(employerPeriod(...args).clear, true);
      const review = employerPeriod(...args, { form });
      assert.equal(review.clear, false);
      assert.deepEqual(review.windows?.map(w => w.gaps), [[], [reason]]);
      assert.equal(employerPeriod(rows, group, renewal.start, renewal.end, group, 'admin', route, { form }).clear, true);
    }
    const same = [registration, member, renewal, initial];
    assert.equal(employerPeriod(same, group, period.start, period.end, group, 'admin', route, { form }).clear, true);
  }
});

test('claim and Admin comparisons agree on intervening site changes for both forms', () => {
  const comparison = { forms: 'BOTH', network: 'SYN-N1', confirmed: true } as const;
  const first = { ...route, comparison, end: '2026-06-29' };
  const last = { ...route, comparison, revision: 2, start: '2026-07-01' };
  // Registration order need not follow service dates.
  const bridge = { ...route, comparison, revision: 3, start: '2026-06-30', end: '2026-06-30' };
  const scope = {
    ...route, network: comparison.network, roster: registration.roster, enabled: true as const,
    organization: 'SYN-ORG', receipt: crypto.randomUUID(), ordinal: 1,
  };
  for (const form of ['PB', 'HB_OUTPATIENT'] as const) {
    const item = {
      group, form: form === 'PB' ? '837P' : '837I', facility: '13',
      lines: [{ dates: ['20260701'] }, { dates: ['20260629'] }],
    };
    for (const middle of [
      bridge, undefined, { ...bridge, location: 'SYN-OTHER' }, { ...bridge, funding: 'SYN-F2' },
      { ...bridge, schedule: 'SYN-S2' }, { ...bridge, contract: 'SYN-C2' },
      { ...bridge, comparison: undefined },
      { ...bridge, comparison: { ...comparison, network: 'SYN-N2' } },
      { ...bridge, comparison: { ...comparison, forms: form === 'PB' ? 'HB_OUTPATIENT' as const : 'PB' as const } },
    ]) {
      const rows: EmployerChange[] = [registration, first, last, ...(middle ? [middle] : [])];
      const assignment = { ...scope, revision: rows.length };
      const review = employerPeriod([...rows, member], group, first.end, last.start, group, 'admin', route, { form });
      assert.equal(review.clear, middle === bridge);
      assert.equal(verifyEmployerRoute(rows, assignment, item), review.clear ? null : 'Verify dated setup');
      assert.equal(verifyEmployerRoute(rows, assignment, { ...item, lines: item.lines.slice(0, 1) }), null);
    }
  }
});

test('financial changes remain visible with comparison off at either end or a missing first day', () => {
  const comparison = { forms: 'BOTH', network: 'SYN-N1', confirmed: true } as const;
  for (const form of ['PB', 'HB_OUTPATIENT'] as const) {
    for (const offFirst of [true, false]) {
      const first = { ...route, end: '2026-06-30', ...(offFirst ? {} : { comparison }) };
      const last = { ...route, start: '2026-07-01', ...(offFirst ? { comparison } : {}),
        schedule: 'SYN-V2', contract: 'SYN-C2', funding: 'SYN-F2' };
      for (const from of ['2025-12-31', first.end]) {
        const args = [[registration, member, last, first] as EmployerChange[], group, from, last.start, group, 'admin', route] as const;
        const result = employerPeriod(...args, { form });
        assert.equal(result.clear, false);
        assert.equal(result.windows?.filter(w => w.gaps.includes('comparisonOff')).length, 1);
        assert.deepEqual(result.windows?.at(-1)?.changes, {
          scheduleChanged: { initial: route.schedule, current: last.schedule },
          contractChanged: { initial: route.contract, current: last.contract },
          fundingChanged: { initial: route.funding, current: last.funding },
        });
        assert.deepEqual(employerPeriod(...args).windows?.at(-1)?.changes, {});
      }
    }
  }
});
