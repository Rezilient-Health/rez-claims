import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rejectedMapping } from '@rez-claims/contracts';

const terms = (schedule = 'SYN-A', line = '2', entry = 'P2') => ({
  schedule,
  gate: { matches: [{ line, entry, allowedCents: 1500 }] },
});

test('a mapping correction follows the line and signed entry across revisions', () => {
  const rejected = [terms(), terms('SYN-B')];
  assert.equal(rejectedMapping('2', terms(), rejected), true);
  assert.equal(rejectedMapping('2', terms('SYN-C'), rejected), false);
  assert.equal(rejectedMapping('1', terms('SYN-A', '1'), rejected), false);
  assert.equal(rejectedMapping('2', terms('SYN-A', '2', 'P3'), rejected), false);
});

test('unreadable correction history blocks confirmation of an otherwise matching entry', () => {
  for (const prior of [null, {}, { schedule: 'SYN-A', gate: { matches: [{}] } }])
    assert.equal(rejectedMapping('2', terms(), [prior]), true);
});
