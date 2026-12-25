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

test('reference drafts accept only ranges the synthetic pricing engine can evaluate', () => {
  const input = Reference.parse(referenceTemplate);
  const row = input.entries[0]!;
  const draft = (codeStart: string, codeEnd: string) => ({
    ...input, entries: [{ ...row, codeStart, codeEnd }],
  });
  for (const pair of [['A01','B01'],['AB','AC'],['A09','A02'],['T1','T10'],['A01','AA2']] as const) {
    const value = draft(pair[0], pair[1]);
    assert.throws(() => parseRateCsv(rateCsv(value)));
  }
  for (const pair of [['VISIT','VISIT'],['001','099'],['AA01','AA12'],['T1A','T1A']] as const) {
    const value = draft(pair[0], pair[1]);
    assert.deepEqual(parseRateCsv(rateCsv(value)), value.entries);
  }
});
