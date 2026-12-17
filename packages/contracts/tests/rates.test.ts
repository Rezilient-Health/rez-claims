import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rateCsv, parseRateCsv, Reference, referenceTemplate } from '@rez-claims/contracts';
test('rate CSV preserves zero, modifiers and cents, rejects unapproved shapes and duplicate rates', () => {
  const input = Reference.parse(referenceTemplate);
  const csv = rateCsv(input);
  assert.deepEqual(parseRateCsv(csv), input.entries);
  for (const bad of [
    csv.replace('12500', '1.25'),
    csv.replace('SYN-0', 'SYN-1'),
    csv.replace('PER_UNIT', 'FLAT'),
    csv.replace('SYN-0', '=SUM()'),
    csv.replace('12500', ''),
  ])
    assert.throws(() => parseRateCsv(bad));
});
