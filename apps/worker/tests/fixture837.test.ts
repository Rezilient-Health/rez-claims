import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { decodeSynthetic837 as decode } from '@rez-claims/worker';
import { fixture } from '@rez-claims/db';

const id = randomUUID();
const data = fixture(id, 'multi-line');
const payload = JSON.parse(data.toString());
const encode = (envelope: string, companion = payload.companion) =>
  Buffer.from(JSON.stringify({ envelope, companion }));

test('local and exchange receipts bind the complete 837 to the archived bytes', () => {
  for (const raw of [data, Buffer.from(payload.envelope)]) {
    const claim = decode(data, id, raw, raw === data ? undefined : { batch: id, scenario: 'multi-line' })!;
    assert.equal(claim.type, '837P');
    assert.equal(claim.source.sha256, createHash('sha256').update(raw).digest('hex'));
    assert.equal(claim.billedCents, 35000);
    assert.deepEqual(
      claim.lines.map((l) => [l.lineNo, l.sourceSegment, l.billedCents]),
      [
        [1, 5, 30000],
        [2, 6, 5000],
      ],
    );
  }
  const facility = decode(fixture(id, 'facility'), id)!;
  assert.deepEqual(
    [facility.type, facility.billType, facility.lines[0]!.revenueCode, facility.billedCents],
    ['837I', '13X', 'SYN', 60000],
  );
  assert.equal(decode(fixture(id, 'bad-isa'), id), null);
  assert.throws(() => decode(data, id, Buffer.from('different')), /FIXTURE_ARCHIVE_MISMATCH/);
});

test('reject wrong transaction, ignored trailing claims, invalid cents and substituted lines', () => {
  const envelope: string = payload.envelope;
  for (const [before, after] of [
    ['ST*837', 'ST*835'],
    ['GE*1', 'ST*837*02*FIXTURE~SE*2*02~GE*2'],
    ['LX*2', 'CLM*EXTRA*1'],
    ['LX*2', 'LX*1'],
    ['LX*1', 'LX*1*extra'],
    ['35000', '35001'],
    ['35000', '35e3'],
    ['35000', '35000.00'],
    ['35000', '9007199254740992'],
  ] as const)
    assert.throws(() => decode(encode(envelope.replace(before, after)), id), /FIXTURE/);
  const [a, b] = payload.companion.lines;
  for (const lines of [[a], [b, a], [a, { ...b, sourceSegment: 7 }], [a, { ...b, lineNo: 3 }]])
    assert.throws(
      () => decode(encode(envelope, { ...payload.companion, lines }), id),
      /FIXTURE_LINE_MISMATCH/,
    );
  assert.throws(
    () => decode(Buffer.from('private fixture data'), id),
    /^Error: INVALID_FIXTURE_PAYLOAD$/,
  );
});

test('reject shadowed identity, archive and amount fields in a single fixture', () => {
  for (const key of ['source', 'claimReference', 'billedCents'])
    assert.throws(
      () => decode(encode(payload.envelope, { ...payload.companion, [key]: 1 }), id),
      /INVALID_FIXTURE_COMPANION/,
    );
  for (const text of [
    data.toString().replace('"memberId"', '"member\\u0049d":"SYN-OTHER","memberId"'),
    data.toString().replace('"lineNo"', '"lineNo":99,"lineNo"'),
    data.toString().replace('"envelope"', '"envelope":"conflict","envelope"'),
    JSON.stringify({ ...payload, companions: [] }),
  ])
    assert.throws(() => decode(Buffer.from(text), id), /^Error: INVALID_FIXTURE_PAYLOAD$/);
  const code = 'A}{"code":';
  const companion = structuredClone(payload.companion);
  companion.lines[0].code = code;
  assert.equal(decode(encode(payload.envelope, companion), id)!.lines[0]!.code, code);
});

test('reject lossy numeric tokens before trusting line amounts or positions', () => {
  const text = data.toString();
  for (const [original, changed] of [
    ['"billedCents":30000', '"billedCents":30000.0000000000001'],
    ['"sourceSegment":5', '"sourceSegment":5.0000000000000001'],
    ['"lineNo":1', '"lineNo":0.999999999999999999999'],
    ['"billedCents":5000', '"billedCents":5e3'],
  ] as const) {
    const altered = text.replace(original, changed);
    assert.notEqual(altered, text);
    assert.deepEqual(JSON.parse(altered), JSON.parse(text));
    assert.throws(() => decode(Buffer.from(altered), id), /^Error: INVALID_FIXTURE_PAYLOAD$/);
  }
  const companion = structuredClone(payload.companion);
  companion.lines[0].units = '1.025';
  companion.lines[0].code = 'SYN-"5e3"';
  const line = decode(encode(payload.envelope, companion), id)!.lines[0]!;
  assert.equal(line.units, '1.025');
  assert.equal(line.code, companion.lines[0].code);
});

test('generated ISA metadata and numeric controls must match the fixture profile', () => {
  const envelope: string = payload.envelope;
  for (const [before, after] of [
    ['ISA*00', 'ISA*01'],
    ['          ', '         X'],
    ['*ZZ*SYN', '*ZZ*BAD'],
    ['*ZZ*TEST', '*ZZ*FAKE'],
    ['261216', '261217'],
    ['1200', '1260'],
    ['00501', '00502'],
    ['*0*T*', '*1*T*'],
    ['000000003', 'ABC000003'],
    ['CLM*SYN-', 'CLM*SYN:'],
    ['CLM*SYN-', 'CLM*SYN^'],
  ] as const) {
    const changed = envelope.replaceAll(before, after);
    assert.notEqual(changed, envelope);
    assert.throws(() => decode(encode(changed), id), /UNSUPPORTED_FIXTURE_837/);
  }
  const alternate = envelope.replaceAll('*', '|').replaceAll('~', '!').replace('^', '%').replace(':', '>');
  assert.equal(decode(encode(alternate), id)?.billedCents, 35000);
  for (const separator of ['%', '>'])
    assert.throws(() => decode(encode(alternate.replace('SYN-', 'SYN' + separator)), id), /UNSUPPORTED_FIXTURE_837/);
});

test('envelope-only exchange requires the exact generated companion and trusted source', () => {
  const raw = Buffer.from(payload.envelope);
  const source = { batch: id, scenario: 'multi-line' } as const;
  assert.throws(() => decode(data, id, raw), /FIXTURE_ARCHIVE_MISMATCH/);
  assert.throws(() => decode(data, id, data, source), /FIXTURE_ARCHIVE_MISMATCH/);
  assert.throws(() => decode(data, id, raw, { ...source, batch: randomUUID() }), /FIXTURE_SOURCE_MISMATCH/);
  assert.throws(() => decode(data, id, raw, { ...source, scenario: 'professional' }), /FIXTURE_SOURCE_MISMATCH/);
  for (const patch of [
    { memberId: 'SYN-OTHER' },
    { billingNpi: '1234567893' },
    { payerId: 'SYN-OTHER' },
    { lines: payload.companion.lines.map((line: object) => ({ ...line, units: '2' })) },
  ]) {
    const changed = encode(payload.envelope, { ...payload.companion, ...patch });
    assert.throws(() => decode(changed, id, raw, source), /^Error: FIXTURE_SOURCE_MISMATCH$/);
  }
});
