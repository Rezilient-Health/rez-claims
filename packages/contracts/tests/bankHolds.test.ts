import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bankHoldSummary } from '@rez-claims/contracts';

test('pending and rejected reserves count once, including reviewed rejections', () => {
  const reserved = { payment: 'RESERVED', amount: 12500 };
  const rejected = { ...reserved, dispatchOutcome: 'REJECTED' } as const;
  const result = bankHoldSummary([
    reserved,
    { ...reserved, dispatchOutcome: 'PENDING' },
    rejected,
    { ...rejected, payoutReviewed: true },
    { ...reserved, payment: 'INITIATED', dispatchOutcome: 'ACCEPTED' },
  ]);
  assert.equal(result.reserved, 37500);
  assert.equal(result.conflicts, 0);
  assert.deepEqual(
    result.holds.map((h) => h.reason),
    ['Awaiting bank confirmation', 'Rejected instruction', 'Reviewed rejection'],
  );
});

test('disputed records and inconsistent reservation amounts receive no credit', () => {
  const pending = { payment: 'RESERVED', amount: 12500, dispatchOutcome: 'PENDING' } as const;
  const result = bankHoldSummary([
    { ...pending, bankIssue: true, unmatchedReference: crypto.randomUUID() },
    { ...pending, bankIssue: true },
    { ...pending, payment: 'SETTLED' },
    { ...pending, amount: null },
    { ...pending, amount: -1 },
    { ...pending, amount: 0 },
  ]);
  assert.equal(result.conflicts, 6);
  assert.equal(result.reserved, 0);
  assert.equal(result.holds[0]?.reason, 'Missing local authorization');
  assert.equal(result.holds[1]?.reason, 'Bank history conflict');
});
