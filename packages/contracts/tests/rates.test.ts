import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ambiguousRates, rateCsv, parseRateCsv, Reference, referenceTemplate } from '@rez-claims/contracts';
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

test('flag only unresolved ties and show an actual code even after a narrower match ends', () => {
  const [base, , facility, , modified] = Reference.parse(referenceTemplate).entries;
  const rate = (id: string, codeStart: string, codeEnd = codeStart) =>
    ({ ...base!, id, codeStart, codeEnd });
  assert.equal(ambiguousRates([base!, modified!, { ...facility!, codeStart: 'VISIT', codeEnd: 'VISIT' }]).size, 0);
  assert.equal(ambiguousRates([base!, { ...base!, id: 'SYN-OTHER', rateCents: 0 }]).size, 2);
  const ranges = [rate('a', 'T01', 'T08'), rate('b', 'T03', 'T10')];
  assert.equal(ambiguousRates([...ranges, rate('c', 'T03', 'T08')]).size, 0);
  const ties = ambiguousRates([...ranges, rate('c', 'T03', 'T06'), rate('d', 'T07')]);
  assert.deepEqual(ties.get('a'), { code: 'T08', other: 'b' });
  assert.deepEqual(ties.get('b'), { code: 'T08', other: 'a' });
  assert.equal(ties.size, 2);
  assert.equal(ambiguousRates([rate('a', 'T1', 'T9'), rate('b', 'T01', 'T09')]).size, 0);
});
