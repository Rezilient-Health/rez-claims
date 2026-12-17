import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewRouting } from '@rez-claims/domain/routing-preview';
import { scenarios } from '@rez-claims/contracts';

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
