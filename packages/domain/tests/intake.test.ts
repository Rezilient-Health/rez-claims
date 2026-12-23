import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCanonicalClaim } from '@rez-claims/contracts';
import { intakeChecks, validNpiChecksum } from '@rez-claims/domain';

const line = {
  lineNo: 1,
  sourceSegment: 8,
  codeSystem: 'TEST',
  code: 'SYN',
  modifiers: [],
  revenueCode: null,
  serviceDate: '2026-01-01',
  billedCents: 1,
  units: '1',
};
const sample = parseCanonicalClaim({
  source: {
    receiptId: '00000000-0000-4000-8000-000000000000',
    sha256: 'a'.repeat(64),
    interchange: 'I',
    group: 'G',
    transaction: 'T',
    version: 'TEST',
    claimSegment: 6,
  },
  type: '837P',
  claimReference: 'SYN-A',
  memberId: 'SYN-M',
  billingNpi: '0000000006',
  payerId: 'SYN-P',
  filingIndicator: 'CI',
  billType: null,
  billedCents: 2,
  lines: [line, { ...line, lineNo: 2, sourceSegment: 10, code: 'SYN2' }],
});

test('canonical preflight checks all charges and configuration without returning source values', () => {
  assert.equal(validNpiChecksum('1234567893'), true);
  assert.equal(validNpiChecksum('1234567894'), false);
  assert.throws(() => intakeChecks(sample, '', []), /PAYER_CONFIGURATION/);
  assert.deepEqual(intakeChecks(sample, 'SYN-P', []), { errors: [], holds: [] });
  assert.deepEqual(
    intakeChecks(
      { ...sample, billedCents: 3, billingNpi: '0000000000', filingIndicator: 'TEST' },
      'SYN-X',
      [],
    ).errors,
    ['PAYER_MISMATCH', 'INVALID_FILING_INDICATOR', 'INVALID_NPI_CHECKSUM', 'CHARGE_MISMATCH'],
  );
  assert.deepEqual(intakeChecks({}, 'SYN-P', []).errors, ['INVALID_CLAIM']);
});
test('exact duplicates take precedence over possible duplicates across reordered lines', () => {
  const changed = { ...sample, claimReference: 'SYN-NEW', lines: [...sample.lines].reverse() };
  assert.deepEqual(intakeChecks(sample, 'SYN-P', [changed, sample]), {
    errors: ['EXACT_DUPLICATE'],
    holds: [],
  });
  assert.deepEqual(intakeChecks(changed, 'SYN-P', [sample]), {
    errors: [],
    holds: ['POTENTIAL_DUPLICATE'],
  });
  assert.deepEqual(
    intakeChecks({ ...changed, memberId: 'SYN-OTHER' }, 'SYN-P', [sample]).holds,
    [],
  );
  assert.deepEqual(
    intakeChecks(
      { ...changed, lines: changed.lines.map((l) => ({ ...l, code: 'OTHER' })) },
      'SYN-P',
      [sample],
    ).holds,
    [],
  );
});

import { reviewGate } from '@rez-claims/domain';
import { parseRoster } from '@rez-claims/contracts';

test('intake errors stop early, typed evidence holds survive and clean claims still require review', () => {
  const snapshot = {
    id: 'snapshot',
    sourceHash: 'a'.repeat(64),
    records: parseRoster({
      members: 'member,employer,engaged,raleigh,start,end\nSYN-M,SYN-E,Y,Y,2026-01-01,2026-12-31',
      employers: 'employer,start,end\nSYN-E,2026-01-01,2026-12-31',
      providers: 'provider,npi,start,end\nSYN-P,0000000006,2026-01-01,2026-12-31',
    }),
  };
  const base = {
    claim: sample,
    expectedPayer: 'SYN-P',
    prior: [],
    snapshot,
    employerId: 'SYN-E',
    pricingHolds: [],
  };
  const amounts = {
    id: sample.claimReference,
    billed: 2,
    paid: 2,
    lines: sample.lines.map(() => ({ billed: 1, paid: 1, adjustments: [] })),
  };
  const clean = reviewGate({ ...base, amounts });
  assert.equal(clean.route, 'MANUAL_REVIEW');
  assert.deepEqual(clean.holds, []);
  assert.equal(clean.eligibility?.snapshotId, snapshot.id);
  assert.deepEqual(reviewGate({ ...base, prior: [sample] }).errors, ['EXACT_DUPLICATE']);
  const held = reviewGate({
    ...base,
    employerId: 'SYN-OTHER',
    prior: [{ ...sample, claimReference: 'SYN-X' }],
    pricingHolds: ['CODE_NOT_ON_SCHEDULE'],
  });
  assert.deepEqual(held.holds, [
    'POTENTIAL_DUPLICATE',
    'NOT_ELIGIBLE_ON_DOS',
    'CODE_NOT_ON_SCHEDULE',
    'PRICING_REQUIRED',
  ]);
  for (const invalid of [
    { ...amounts, id: 'other' },
    { ...amounts, paid: 1 },
  ]) {
    assert.deepEqual(reviewGate({ ...base, amounts: invalid }).holds, ['BALANCE_ERROR']);
  }
});

import { mixedIntake } from '@rez-claims/domain';
test('mixed intake isolates rejected claims and checks prior accepted references in archive order', () => {
  const at = (claimSegment: number, claimReference: string) => ({
    ...sample,
    claimReference,
    source: { ...sample.source, claimSegment, transaction: String(claimSegment) },
    lines: sample.lines.map((line) => ({ ...line, sourceSegment: claimSegment + line.lineNo })),
  });
  const claims = [
    { ...at(4, 'A'), filingIndicator: 'TEST' },
    at(10, 'A'),
    at(16, 'B'),
    at(22, 'B'),
    { ...at(28, 'C'), memberId: 'SYN-OTHER' },
  ];
  assert.deepEqual(mixedIntake(claims, 'SYN-P'), [
    { status: 'rejected', reasons: ['INVALID_FILING_INDICATOR'], matchedSegment: null },
    { status: 'passed', reasons: [], matchedSegment: null },
    { status: 'held', reasons: ['POTENTIAL_DUPLICATE'], matchedSegment: 10 },
    { status: 'rejected', reasons: ['EXACT_DUPLICATE'], matchedSegment: 16 },
    { status: 'passed', reasons: [], matchedSegment: null },
  ]);
  assert.throws(() => mixedIntake([...claims].reverse(), 'SYN-P'), /INVALID_MIXED_SEQUENCE/);
  assert.throws(
    () =>
      mixedIntake(
        [at(4, 'A'), { ...at(10, 'B'), source: { ...at(10, 'B').source, sha256: 'b'.repeat(64) } }],
        'SYN-P',
      ),
    /INVALID_MIXED_SEQUENCE/,
  );
});

test('a changed submission under one reference stays held and each exact replay finds its own pair', () => {
  const at = (claimSegment: number, units: string) => ({
    ...sample, source: { ...sample.source, claimSegment },
    lines: sample.lines.map(l => ({ ...l, units, sourceSegment: claimSegment + l.lineNo })),
  });
  const first = at(6, '1');
  for (const patch of [{ modifiers: ['25'] }, { code: 'OTHER' }, { units: '2' }]) {
    const changed = { ...first, lines: first.lines.map(l => ({ ...l, ...patch })) };
    assert.deepEqual(intakeChecks(changed, 'SYN-P', [first]), { errors: [], holds: ['POTENTIAL_DUPLICATE'] });
  }
  const more = { ...first, billedCents: 4, lines: first.lines.map(l => ({ ...l, billedCents: 2 })) };
  assert.deepEqual(intakeChecks(more, 'SYN-P', [first]).holds, ['POTENTIAL_DUPLICATE']);
  assert.deepEqual(intakeChecks({ ...first, lines: [...first.lines].reverse() }, 'SYN-P', [first]).errors, ['EXACT_DUPLICATE']);
  assert.deepEqual(mixedIntake([first,at(10,'2'),at(14,'1'),at(18,'2')], 'SYN-P').map(r=>[r.status,r.matchedSegment]), [
    ['passed',null], ['held',6], ['rejected',6], ['rejected',10],
  ]);
});

test('shared coverage cannot make conflicting patient or subscriber evidence an exact replay', () => {
  const person = {name:'Riley Example', birthDate:'2017-01-02', sex:'Female',
    address:'100 Example Lane, Sample City, NC 00000'} as const;
  const subscriber = {...person, name:'Avery Example', birthDate:'1980-01-02'};
  const parties = {patient:person, subscriber, relationship:'Child', payer:'Example Health Plan',
    subscriberId:'SYN-SUB-1', groupNumber:'SYN-GROUP-1'} as const;
  const first = parseCanonicalClaim({...sample, syntheticParties:parties});
  for (const patch of [
    {patient:{...person, birthDate:'2017-01-03'}},
    {patient:{...person, name:'Jordan Example'}},
    {subscriber:{...subscriber, birthDate:'1979-01-02'}},
    {relationship:'Self'},
  ]) {
    const changed = parseCanonicalClaim({...first, syntheticParties:{...parties,...patch}});
    assert.deepEqual(intakeChecks(changed,'SYN-P',[first]), {errors:[], holds:['POTENTIAL_DUPLICATE']});
    const rows = mixedIntake([first, changed, first, changed].map((c, i) => ({
      ...c, source:{...c.source, claimSegment:6+i*6},
      lines:c.lines.map(l=>({...l, sourceSegment:l.sourceSegment+i*6})),
    })), 'SYN-P');
    assert.deepEqual(rows.map(r=>[r.status,r.matchedSegment]), [
      ['passed',null], ['held',6], ['rejected',6], ['rejected',12],
    ]);
    assert.doesNotMatch(JSON.stringify(rows), /Example|2017|1980/);
  }
});

test('date edits under a reused reference require review and preserve each original pair', () => {
  const at = (segment: number, day: string) => parseCanonicalClaim({
    ...sample,
    source: { ...sample.source, claimSegment: segment },
    lines: sample.lines.map(l => ({ ...l, sourceSegment: segment + l.lineNo, serviceDate: day })),
  });
  const first = at(6, '2026-01-01');
  const moved = at(16, '2026-01-02');
  assert.deepEqual(intakeChecks(moved, 'SYN-P', [first]),
    { errors: [], holds: ['POTENTIAL_DUPLICATE'] });
  const partial = at(26, '2026-01-01');
  partial.lines[1]!.serviceDate = '2026-01-03';
  assert.deepEqual(intakeChecks(partial, 'SYN-P', [first]).holds, ['POTENTIAL_DUPLICATE']);
  const other = at(36, '2026-01-04');
  for (const patch of [{ memberId: 'OTHER' }, { billingNpi: '0000000014' }, { claimReference: 'OTHER' }])
    assert.deepEqual(intakeChecks({ ...other, ...patch }, 'SYN-P', [first]), { errors: [], holds: [] });
  const changed = at(46, '2026-01-02');
  changed.lines[0]!.units = '2';
  assert.deepEqual(mixedIntake([first, moved, partial, changed, at(56, '2026-01-02'),
    at(66, '2026-01-01')], 'SYN-P').map(row => [row.status, row.matchedSegment]), [
    ['passed', null], ['held', 6], ['held', 6], ['held', 16], ['rejected', 16], ['rejected', 6],
  ]);
});
