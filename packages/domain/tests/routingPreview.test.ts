import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registeredRoute, previewRouting } from '@rez-claims/domain/routing-preview';
import { EmployerDirectory, scenarios } from '@rez-claims/contracts';

const rows = scenarios.map((scenario, id) => ({
  scenario,
  id: String(id),
  claim: ['exact-duplicate', 'bad-isa', 'reused-control'].includes(scenario)
    ? 'REJECTED'
    : 'REVIEW',
  review: { schedule: 'original' },
  personId: 'person',
  submission: { lines: [{ serviceDate: '2026-04-10' }] },
}));
test('comparison uses recorded dates and schedule without changing the baseline', () => {
  const before = structuredClone(rows);
  const baseline = previewRouting(rows, 'Mixed employers');
  assert.equal(baseline.filter((r) => r.status === 'skipped').length, 3);
  assert.deepEqual(
    baseline
      .filter((r) => r.status === 'matched')
      .slice(0, 3)
      .map((r) => r.lines[0]?.schedule),
    ['SYN-V1', 'SYN-V2', 'SYN-V3'],
  );
  assert.ok(baseline.every((r) => r.schedule === 'original'));
  const expired = previewRouting(
    [{ ...rows[0]!, submission: { lines: [{ serviceDate: '2027-01-01' }] } }],
    'Mixed employers',
  )[0]!;
  assert.equal(expired.status, 'held');
  assert.equal(expired.reason, 'NO_ACTIVE_ENROLLMENT');
  assert.deepEqual(rows, before);
});
test('routing exceptions propose owners without exposing a partial funding route', () => {
  for (const [mode, index, reason, owner] of [
    ['Overlapping contracts', 0, 'ROUTE_AMBIGUOUS', 'Pricing'],
    ['Missing location route', 1, 'ROUTE_MISSING', 'Pricing'],
    ['Missing individual ID', 0, 'IDENTITY_INCOMPLETE', 'Benefits'],
    ['Conflicting identity', 0, 'IDENTITY_CONFLICT', 'Benefits'],
  ] as const) {
    const result = previewRouting(rows, mode)[index]!;
    assert.equal(result.status, 'held');
    assert.equal(result.owner, owner);
    assert.equal(result.reason, reason);
    assert.equal(result.evidence[0]?.rosterMatches, 2);
    assert.ok(!('lines' in result));
  }
});
test('registered routes use each dated enrollment and never borrow coverage from another group', () => {
  const personId = crypto.randomUUID();
  const group = 'SYN-A';
  const first = { start: '2026-01-01', end: '2026-06-30', plan: 'SYN-A' };
  const second = { start: '2026-07-01', end: '2026-12-31', plan: 'SYN-B' };
  const location = { system: 'SYN-X', location: 'SYN-NORTH' };
  const route = {
    action: 'add_route',
    ...location,
    contract: 'SYN-C',
    schedule: 'SYN-ONE',
    funding: 'SYN-F',
  };
  const coverage = {
    action: 'add_coverage',
    personId,
    individual: 'SYN-IND',
    eligibilityId: 'SYN-OLD',
  };
  const history = EmployerDirectory.parse({
    people: [],
    history: [
      { action: 'register_employer', issuer: 'SYN-R', roster: 'SYN-V' },
      { ...route, ...first },
      { ...route, ...second, schedule: 'SYN-TWO' },
      { ...coverage, ...first },
      { ...coverage, ...second, eligibilityId: 'SYN-NEW' },
    ].map((change, revision) => ({
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      change: { ...change, group, revision },
    })),
  }).history;
  const claim = {
    ...rows[0]!,
    personId,
    submission: { lines: [{ serviceDate: first.end }, { serviceDate: second.start }] },
  };
  const result = registeredRoute(history, group, location, claim);
  assert.equal(result.status, 'matched');
  assert.deepEqual(
    result.lines.map((l) => l.schedule),
    ['SYN-ONE', 'SYN-TWO'],
  );
  assert.equal(registeredRoute(history, 'SYN-B', location, claim).status, 'held');
  assert.equal(
    registeredRoute(history, group, location, { ...claim, claim: 'REJECTED' }).status,
    'skipped',
  );
  const later = history[2]!.change;
  assert.equal(later.action, 'add_route');
  later.funding = 'SYN-OTHER';
  const conflict = registeredRoute(history, group, location, claim);
  assert.equal(conflict.status, 'held');
  assert.equal(conflict.reason, 'FUNDING_CHANGED');
  assert.ok(!('lines' in conflict));
});
