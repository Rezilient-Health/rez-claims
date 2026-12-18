import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Alerts } from '@rez-claims/contracts';

test('posting identity alerts require an affected claim and unique missing actions', () => {
  const row = {
    kind: 'Approval audit conflict',
    batch: randomUUID(),
    claim: randomUUID(),
    since: new Date().toISOString(),
  };
  const accepts = (changes: object) =>
    Alerts.safeParse({ total: 1, rows: [{ ...row, ...changes }] }).success;
  assert.ok(accepts({}));
  for (const missingActors of [['APPROVE'], ['RESERVE'], ['APPROVE', 'RESERVE']])
    assert.ok(accepts({ missingActors }));
  for (const missingActors of [[], ['INITIATE'], ['APPROVE', 'APPROVE'], ['RESERVE', 'APPROVE']])
    assert.equal(accepts({ missingActors }), false);
  for (const changes of [{ claim: null }, { kind: 'Bank return' }, { missingApproval: true }])
    assert.equal(accepts({ ...changes, missingActors: ['RESERVE'] }), false);
});
