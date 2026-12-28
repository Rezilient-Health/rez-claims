import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Alerts } from '@rez-claims/contracts';

test('posting identity alerts require an affected claim and unique missing actions', () => {
  const row = {
    kind: 'Approval audit conflict',
    team: 'Finance',
    batch: randomUUID(),
    claim: randomUUID(),
    since: new Date().toISOString(),
  };
  const accepts = (changes: object) =>
    Alerts.safeParse({ total: 1, rows: [{ ...row, ...changes }] }).success;
  assert.ok(accepts({}));
  assert.ok(accepts({kind: 'Reservation mismatch', missingApproval: true}));
  assert.equal(accepts({kind: 'Reservation mismatch', missingApproval: true, claim: null}), false);
  assert.equal(accepts({kind: 'Bank return', missingApproval: true}), false);
  for (const missingActors of [['APPROVE'], ['RESERVE'], ['APPROVE', 'RESERVE']])
    assert.ok(accepts({ missingActors }));
  for (const missingActors of [[], ['INITIATE'], ['APPROVE', 'APPROVE'], ['RESERVE', 'APPROVE']])
    assert.equal(accepts({ missingActors }), false);
  for (const changes of [{ claim: null }, { kind: 'Bank return' }, { missingApproval: true }])
    assert.equal(accepts({ ...changes, missingActors: ['RESERVE'] }), false);
});

test('alerts validate the responsible team and overdue document evidence', () => {
  const row = {
    kind: 'Delivery overdue',
    team: 'Operations',
    delivery: ['999', '277CA'],
    batch: randomUUID(),
    claim: randomUUID(),
    since: new Date().toISOString(),
  };
  const accepts = (changes: object) =>
    Alerts.safeParse({ total: 1, rows: [{ ...row, ...changes }] }).success;
  assert.ok(accepts({}));
  for (const delivery of [undefined, [], ['999', '999'], ['837']])
    assert.equal(accepts({ delivery }), false);
  assert.equal(accepts({ team: 'Reviewer' }), false);
  assert.equal(accepts({ claim: null }), false);
  assert.equal(accepts({ kind: 'Review overdue' }), false);
  const review = { kind: 'Review overdue', delivery: undefined };
  for (const team of ['Reviewer', 'Pricing', 'Benefits', 'Operations'])
    assert.ok(accepts({ ...review, team }));
  assert.equal(accepts({ ...review, team: 'Finance' }), false);
});

test('replay conflicts are run-level Operations alerts', () => {
  const row = {
    kind: 'Replay evidence conflict',
    team: 'Operations',
    batch: randomUUID(),
    claim: null,
    since: new Date().toISOString(),
  };
  const accepts = (changes: object) =>
    Alerts.safeParse({ total: 1, rows: [{ ...row, ...changes }] }).success;
  assert.ok(accepts({}));
  for (const changes of [
    { claim: randomUUID() }, { team: 'Engineering' }, { delivery: ['999'] }, { missingApproval: true },
  ]) assert.equal(accepts(changes), false);
});
