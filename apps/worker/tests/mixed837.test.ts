import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { decodeSynthetic837, decodeSyntheticBatch } from '@rez-claims/worker';
import { fixture, jobKey } from '@rez-claims/db';

const receiptId = randomUUID();
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
function sample() {
  const [p, m, f, u] = (['professional', 'multi-line', 'facility', 'multi-unit'] as const).map(
    (name) => JSON.parse(fixture(receiptId, name).toString()),
  );
  const envelope = [
    p.envelope.split('~')[0],
    'GS******9**FIXTURE',
    'ST*837*01*FIXTURE',
    'CLM*A*30000',
    'LX*1',
    'CLM*B*35000',
    'LX*1',
    'LX*2',
    'SE*7*01',
    'ST*837*02*FIXTURE',
    'CLM*A*30000',
    'LX*1',
    'SE*4*02',
    'GE*2*9',
    'GS******8**FIXTURE',
    'ST*837*01*FIXTURE',
    'CLM*C*60000',
    'LX*1',
    'SE*4*01',
    'GE*1*8',
    'IEA*2*000000001',
    '',
  ].join('~');
  function entry(
    group: string,
    transaction: string,
    claimReference: string,
    claimSegment: number,
    companion: typeof p.companion,
  ) {
    for (const line of companion.lines) line.sourceSegment = claimSegment + line.lineNo;
    return { group, transaction, claimReference, claimSegment, companion };
  }
  return {
    envelope,
    companions: [
      entry('8', '01', 'C', 17, f.companion),
      entry('9', '02', 'A', 11, u.companion),
      entry('9', '01', 'A', 4, p.companion),
      entry('9', '01', 'B', 6, m.companion),
    ],
  };
}
function decode(data: ReturnType<typeof sample>) {
  const bytes = Buffer.from(JSON.stringify(data));
  return decodeSyntheticBatch(bytes, { receiptId, sha256: sha(bytes) });
}
test('bind shuffled companions across claims, transactions and groups to absolute positions', () => {
  const data = sample();
  const claims = decode(data);
  assert.deepEqual(
    claims.map((c) => [
      c.claimReference,
      c.type,
      c.source.claimSegment,
      c.lines.map((l) => l.sourceSegment),
      c.billedCents,
      c.lines[0]!.units,
    ]),
    [
      ['A', '837P', 4, [5], 30000, '1'],
      ['B', '837P', 6, [7, 8], 35000, '1'],
      ['A', '837P', 11, [12], 30000, '2'],
      ['C', '837I', 17, [18], 60000, '1'],
    ],
  );
  assert.equal(
    new Set(claims.map((c) => jobKey(c.source.receiptId, c.source.transaction, c.claimReference)))
      .size,
    4,
  );
  assert.deepEqual(decode(data), claims);
  const bytes = Buffer.from(JSON.stringify(data));
  assert.ok(
    claims.every((c) => c.source.sha256 === sha(bytes) && c.source.receiptId === receiptId),
  );
  assert.throws(() => decodeSynthetic837(bytes, receiptId), /UNSUPPORTED_FIXTURE_837/);
  assert.throws(
    () =>
      decodeSyntheticBatch(Buffer.concat([bytes, Buffer.from(' ')]), {
        receiptId,
        sha256: sha(bytes),
      }),
    /ARCHIVE_MISMATCH/,
  );
  data.envelope = data.envelope.replaceAll('*', '|').replaceAll('~', '!\r\n');
  assert.deepEqual(
    decode(data).map((c) => c.source.claimSegment),
    [4, 6, 11, 17],
  );
});
test('reject the entire preview on trailing corruption, ambiguous jobs or unbound evidence', () => {
  for (const [before, after, reason] of [
    ['CLM*C', 'CLM*A', /AMBIGUOUS_FIXTURE_JOB/],
    ['CLM*C*60000', 'CLM*C*60001', /LINE_MISMATCH/],
    ['SE*4*01', 'SE*5*01', /COUNT_MISMATCH/],
    ['LX*1~SE*4*01', 'LX*2~SE*4*01', /INVALID_FIXTURE_LINE/],
    ['ST*837*02', 'ST*835*02', /UNSUPPORTED_FIXTURE_837/],
  ] as const) {
    const data = sample();
    data.envelope = data.envelope.replace(before, after);
    assert.throws(() => decode(data), reason);
  }
  const data = sample();
  data.companions[0]!.transaction = '02';
  assert.throws(() => decode(data), /INVALID_FIXTURE_COMPANION/);
  data.companions[0] = data.companions[1]!;
  assert.throws(() => decode(data), /INVALID_FIXTURE_COMPANION/);
  data.companions.pop();
  assert.throws(() => decode(data), /INVALID_FIXTURE_COMPANION/);
});

test('reject unsupported group and trailer fields even after valid preceding claims', () => {
  for (const token of ['GS******8**FIXTURE', 'SE*4*01', 'GE*1*8', 'IEA*2*000000001']) {
    const data = sample();
    data.envelope = data.envelope.replace(token, token + '*EXTRA');
    assert.throws(() => decode(data), /UNSUPPORTED_FIXTURE_837/);
  }
  const data = sample();
  data.envelope = data.envelope.replace('GS******8', 'GS*EXTRA*****8');
  assert.throws(() => decode(data), /UNSUPPORTED_FIXTURE_837/);
  const extra = sample();
  Object.assign(extra.companions[0]!, { memberId: 'SYN-OTHER' });
  assert.throws(() => decode(extra), /INVALID_FIXTURE_COMPANION/);
});

test('paired nonnumeric controls and composite references invalidate later claims', () => {
  for (const [start, end, invalidStart, invalidEnd] of [
    ['GS******8', 'GE*1*8', 'GS******B', 'GE*1*B'],
    ['ST*837*02', 'SE*4*02', 'ST*837*A2', 'SE*4*A2'],
  ] as const) {
    const data = sample();
    data.envelope = data.envelope.replace(start, invalidStart).replace(end, invalidEnd);
    assert.throws(() => decode(data), /UNSUPPORTED_FIXTURE_837/);
  }
  const data = sample();
  data.envelope = data.envelope.replace('CLM*C*', 'CLM*C:A*');
  data.companions[0]!.claimReference = 'C:A';
  assert.throws(() => decode(data), /UNSUPPORTED_FIXTURE_837/);
});
