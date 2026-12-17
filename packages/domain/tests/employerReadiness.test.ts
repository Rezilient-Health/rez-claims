import assert from 'node:assert/strict';
import { test } from 'node:test';
import { employerReadiness } from '@rez-claims/domain/routing-preview';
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
