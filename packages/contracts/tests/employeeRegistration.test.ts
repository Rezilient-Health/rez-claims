import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareEmployeeRegistration } from '@rez-claims/contracts';

const expected = {
  environment: 'rehearsal', revision: 'rev-1', issuer: 'https://directory.invalid/claims',
  clientId: 'synthetic-client', audience: 'claims-test',
  callback: 'https://app.invalid/callback', signedOut: 'https://app.invalid/out',
  employeesOnly: true, assignmentRef: 'groups-v1', provisioningRef: 'procedure-v2',
  rotationOwnerRef: 'security-team',
};
const record = {
  registration: expected, recordRef: 'test-record',
  recordedAt: '2026-12-01T00:00:00Z', expiresAt: '2027-01-01T00:00:00Z',
};
const now = Date.parse(record.recordedAt);
test('registration compares every field without exposing submitted values or authorizing activation', () => {
  assert.deepEqual(compareEmployeeRegistration(expected, record, now), {
    activation: 'HOLD', next: 'Verify source with Security', problems: [],
  });
  for (const key of Object.keys(expected)) {
    const registration = { ...expected, [key]: key === 'environment' ? 'test' :
      key === 'employeesOnly' ? false : expected[key as keyof typeof expected] + '-changed' };
    const review = compareEmployeeRegistration(expected, { ...record, registration }, now);
    assert.ok(review.problems.length, key);
    assert.doesNotMatch(JSON.stringify(review), /changed|synthetic-client|test-record/);
  }
  for (const at of [now - 1, Date.parse(record.expiresAt), NaN])
    assert.ok(compareEmployeeRegistration(expected, record, at).problems.length);
});
test('even matching incomplete or unscoped registration metadata stays blocked', () => {
  for (const change of [
    { issuer: "invalid" }, { callback: "" }, { signedOut: "relative/path" },
    { callback: 'https://app.invalid/*' }, { signedOut: expected.callback },
    { callback: 'https://other.invalid/callback' }, { issuer: 'http://directory.invalid/claims' },
    { callback: 'https://app.invalid/callback?flag' }, { employeesOnly: false },
    { rotationOwnerRef: undefined }, { credential: 'never-return-this' },
  ]) {
    const registration = { ...expected, ...change };
    const review = compareEmployeeRegistration(registration, { ...record, registration }, now);
    assert.equal(review.problems.length, 2);
    assert.doesNotMatch(JSON.stringify(review), /never-return-this/);
  }
});
