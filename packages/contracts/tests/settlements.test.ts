import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { matchSettlements, settlementHeader } from '@rez-claims/contracts';
test('settlement preview refuses conflicting, unknown or ineligible payments', () => {
  const trace = randomUUID(),
    ref = randomUUID(),
    other = randomUUID();
  const check = (rows: string[], payment = 'INITIATED', reference = '', used: string[] = []) =>
    matchSettlements(
      [settlementHeader, ...rows].join('\n'),
      [{ trace, payment, reference, approvedCents: 12500 }],
      used,
    ).map((x) => x.status);
  const row = [trace, ref, 12500].join(',');
  assert.deepEqual(check([row]), ['Matched']);
  assert.deepEqual(check([row, row.toUpperCase()]), ['Repeated trace', 'Repeated trace']);
  assert.deepEqual(check([row, row.replace(trace, other)]), [
    'Repeated reference',
    'Repeated reference',
  ]);
  assert.deepEqual(check([row.replace(trace, other)]), ['Unknown trace']);
  assert.deepEqual(check([row.replace(/12500$/, '12501')]), ['Amount mismatch']);
  assert.deepEqual(check([row], 'SETTLED', ref), ['Already posted']);
  assert.deepEqual(check([row], 'INITIATED', '', [ref]), ['Reference in use']);
  assert.deepEqual(check([row], 'SETTLED', other), ['Conflicting settlement']);
  assert.deepEqual(check([row], 'RECONCILED', other), ['Conflicting settlement']);
  assert.deepEqual(check([row], 'RETURNED', ref), ['Payment returned']);
  assert.deepEqual(check([row], 'SETTLED'), ['Check bank history']);
  assert.equal(
    matchSettlements(
      [settlementHeader, row].join('\n'),
      [{ trace, reference: '', approvedCents: 12500, payment: 'INITIATED', bankIssue: true }],
      [],
    )[0]?.status,
    'Check bank history',
  );
  assert.deepEqual(check([row], 'RESERVED'), ['Not awaiting settlement']);
  assert.throws(() => check([row + 'x']));
});
