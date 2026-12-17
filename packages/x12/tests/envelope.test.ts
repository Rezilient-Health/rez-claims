import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectEnvelope, compareDelivery } from '@rez-claims/x12';

const isa = [
  'ISA',
  '00',
  ' '.repeat(10),
  '00',
  ' '.repeat(10),
  'ZZ',
  'SYN'.padEnd(15),
  'ZZ',
  'TEST'.padEnd(15),
  '261216',
  '1200',
  '^',
  '00501',
  '000000001',
  '0',
  'T',
  ':',
].join('*');
const fixture =
  isa + '~GS******9**FIXTURE~ST*837*01*FIXTURE~CLM*EXAMPLE~SE*3*01~GE*1*9~IEA*1*000000001~';
const check = (s: string) => inspectEnvelope(Buffer.from(s), { usage: 'T', versions: ['FIXTURE'] });
test('alternate separators, formatting and multiple transaction sets', () => {
  assert.equal(check(fixture).groups, 1);
  const alt = fixture
    .replace('GE*1', 'ST*837*02~SE*2*02~GE*2')
    .replaceAll('*', '|')
    .replaceAll('~', '!\r\n')
    .replace('^', '?')
    .replace(':', '>');
  const result = check(alt);
  assert.equal(result.transactions, 2);
  assert.deepEqual(
    [result.element, result.repetition, result.component, result.terminator],
    ['|', '?', '>', '!'],
  );
});
test('fail closed on malformed widths, controls, counts, versions and boundaries', () => {
  for (const [a, b] of [
    ['SYN', 'SY'],
    ['^', '*'],
    ['*T*', '*P*'],
    ['FIXTURE', 'UNLISTED'],
    ['SE*3', 'SE*2'],
    ['GE*1', 'GE*2'],
    ['IEA*1', 'IEA*2'],
    ['SE*3*01', 'SE*3*02'],
    ['GE*1*9', 'GE*1*0'],
    ['IEA*1*000000001', 'IEA*1*000000002'],
    ['CLM', 'ISA'],
  ] as const) {
    assert.throws(() => check(fixture.replace(a, b)));
  }
  assert.throws(() => check(fixture.slice(0, -1)));
  assert.throws(() => check(fixture + fixture));
  assert.throws(() => inspectEnvelope(Buffer.from(fixture), { usage: 'T', versions: [] }));
});
test('distinguish replay from changed bytes with a reused control', () => {
  const first = { sha256: 'a'.repeat(64), control: '1' };
  assert.equal(compareDelivery(first, first), 'REPEATED_BYTES');
  assert.equal(compareDelivery(first, { ...first, sha256: 'b'.repeat(64) }), 'REUSED_CONTROL');
  assert.equal(compareDelivery(first, { control: '2', sha256: 'b'.repeat(64) }), 'DISTINCT');
});
