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

test('only the accepted instruction for the current trace can reuse a dispatch reference', () => {
  const trace = randomUUID();
  const reference = randomUUID();
  const csv = settlementHeader + '\n' + [trace, reference, 12500].join(',');
  const payment = {
    trace,
    approvedCents: 12500,
    payment: 'INITIATED',
    reference: '',
    expectedReference: reference,
  };
  const accepted = { id: trace, dispatchReference: reference, dispatchOutcome: 'ACCEPTED' };
  const other = { ...accepted, id: randomUUID(), dispatchReference: reference.toUpperCase() };
  assert.equal(matchSettlements(csv, [payment], [], [accepted])[0]?.status, 'Matched');
  for (const reserved of [
    [other],
    [accepted, other],
    [{ ...accepted, dispatchOutcome: 'REJECTED' }],
  ]) {
    assert.equal(matchSettlements(csv, [payment], [], reserved)[0]?.status, 'Reference in use');
  }
  assert.equal(
    matchSettlements(csv, [{ ...payment, expectedReference: undefined }], [], [accepted])[0]
      ?.status,
    'Reference in use',
  );
  assert.equal(
    matchSettlements(csv, [payment], [reference], [accepted])[0]?.status,
    'Reference in use',
  );
});
