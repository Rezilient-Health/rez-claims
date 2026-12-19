import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { indexClaimArchive, type ClaimRoute } from '@rez-claims/x12';

const route: ClaimRoute = {
  usage: 'T', direction: 'inbound', interchangeVersion: '00501',
  sender: { qualifier: 'ZZ', interchangeId: 'SYN', applicationId: 'FROM' },
  receiver: { qualifier: 'ZZ', interchangeId: 'TEST', applicationId: 'TO' },
  guides: [
    { group: 'FIX', version: 'PRO', format: '837P' },
    { group: 'FIX', version: 'FAC', format: '837I' },
  ],
};
const isa = [
  'ISA', '00', ' '.repeat(10), '00', ' '.repeat(10), 'ZZ', 'SYN'.padEnd(15),
  'ZZ', 'TEST'.padEnd(15), '261216', '1200', '^', '00501', '000000001', '0', 'T', ':',
].join('*');
const mixed = [
  isa, 'GS*FIX*FROM*TO***9**PRO',
  'ST*837*01*PRO', 'CLM*FIRST', 'SE*3*01',
  'ST*837*02*PRO', 'CLM*SECOND', 'LX*1', 'SE*4*02', 'GE*2*9',
  'GS*FIX*FROM*TO***10**FAC', 'ST*837*01*FAC', 'CLM*THIRD', 'SE*3*01', 'GE*1*10',
  'IEA*2*000000001', '',
].join('~');
const receipt = (text: string) => ({
  size: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex'),
});
const inspect = (text: string, profile = route) => indexClaimArchive(Buffer.from(text), receipt(text), profile);

test('route all groups by explicit format and retain one-based inclusive boundaries', () => {
  const result = inspect(mixed);
  assert.equal(result.groups, 2);
  assert.equal(result.interchange, '000000001');
  assert.deepEqual(result.entries, [
    { group: '9', transaction: '01', version: 'PRO', format: '837P', firstSegment: 3, lastSegment: 5 },
    { group: '9', transaction: '02', version: 'PRO', format: '837P', firstSegment: 6, lastSegment: 9 },
    { group: '10', transaction: '01', version: 'FAC', format: '837I', firstSegment: 12, lastSegment: 14 },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /FIRST|SECOND|THIRD|FROM|TEST/);
  const alt = mixed.replaceAll('*', '|').replaceAll('~', '!\r\n').replace('^', '?').replace(':', '>');
  assert.deepEqual(inspect(alt).entries, result.entries);
  assert.throws(() => indexClaimArchive(Buffer.from(alt), receipt(mixed), route), /ARCHIVE_MISMATCH/);
  assert.throws(() => indexClaimArchive(Buffer.from(mixed.replace('THIRD', 'OTHER')), receipt(mixed), route),
    /ARCHIVE_MISMATCH/);
});

test('reject wrong parties, environment, version and incomplete or ambiguous configuration', () => {
  for (const [from, to] of [
    ['SYN', 'NEW'], ['TEST', 'ELSE'], ['ZZ', 'AB'], ['FROM', 'OTHER'], ['*TO*', '*OTHER*'],
    ['00501', '00000'], ['*T*', '*P*'], ['GS*FIX', 'GS*OTHER'],
  ] as const) assert.throws(() => inspect(mixed.replace(from, to)), /MISMATCH/);
  assert.throws(() => inspect(mixed, { ...route, guides: [] }), /INVALID_CLAIM_ROUTE/);
  assert.throws(() => inspect(mixed, { ...route, guides: [...route.guides, route.guides[0]!] }),
    /AMBIGUOUS_CLAIM_ROUTE/);
  assert.throws(() => inspect(mixed, { ...route, guides: route.guides.slice(0, 1) }), /UNSUPPORTED_VERSION/);
  assert.throws(() => inspect(mixed, { ...route, direction: 'outbound' }), /INVALID_CLAIM_ROUTE/);
  assert.throws(() => inspect(mixed, { ...route, sender: { ...route.sender, applicationId: '' } }),
    /INVALID_CLAIM_ROUTE/);
});

test('reject the complete index when a later group or transaction is invalid', () => {
  for (const [bad, expected] of [
    [mixed.replace('ST*837*01*FAC', 'ST*835*01*FAC'), /TRANSACTION_ROUTE_MISMATCH/],
    [mixed.replace('CLM*THIRD~SE*3', 'SE*2'), /EMPTY_TRANSACTION/],
    [mixed.replaceAll('*02', '*01'), /INVALID_TRANSACTION_CONTROL/],
    [mixed.replaceAll('*02', '*0:2'), /INVALID_TRANSACTION_CONTROL/],
    [mixed.replaceAll('*10', '*9'), /INVALID_GROUP_CONTROL/],
    [mixed.replace('GE*1*10', 'GE*1*10*EXTRA'), /INVALID_TRAILER/],
    [mixed.replace('SE*4*02', 'SE*4*02*EXTRA'), /INVALID_TRAILER/],
    [mixed.replace('IEA*2', 'IEA*1'), /COUNT_MISMATCH/],
  ] as const) assert.throws(() => inspect(bad), expected);
});

test('an outbound route requires reversed parties and an explicit 835 profile', () => {
  const outbound: ClaimRoute = {
    ...route, direction: 'outbound', sender: route.receiver, receiver: route.sender,
    guides: [{ group: 'FIX', version: 'REMIT', format: '835' }],
  };
  const reverse = isa.replace('SYN'.padEnd(15), 'TEST'.padEnd(15))
    .replace('ZZ*TEST'.padEnd(18) + '*261216', 'ZZ*SYN'.padEnd(18) + '*261216');
  // This payload is opaque to envelope validation and is never published.
  const text = reverse + '~GS*FIX*TO*FROM***1**REMIT~ST*835*04~XX*EXAMPLE~SE*3*04~GE*1*1~IEA*1*000000001~';
  assert.equal(inspect(text, outbound).entries[0]!.format, '835');
  assert.throws(() => inspect(text.replace('835', '837'), outbound), /TRANSACTION_ROUTE_MISMATCH/);
  assert.throws(() => inspect(text.replace(reverse, isa), outbound), /INTERCHANGE_ROUTE_MISMATCH/);
});
