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
