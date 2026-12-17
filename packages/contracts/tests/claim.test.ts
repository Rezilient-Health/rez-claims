import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCanonicalClaim } from '@rez-claims/contracts';

const line = {
  lineNo: 1,
  sourceSegment: 8,
  codeSystem: 'TEST',
  code: 'SYN',
  modifiers: [],
  revenueCode: null,
  serviceDate: '2026-01-01',
  billedCents: 1,
  units: '1.250',
};
const sample = {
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
  billingNpi: '0000000000',
  payerId: 'SYN-P',
  filingIndicator: 'CI',
  billType: null,
  billedCents: 1,
  lines: [line],
};
test('professional and institutional contracts retain provenance and exact unit spelling', () => {
  assert.deepEqual(parseCanonicalClaim(sample), sample);
  const facility = {
    ...sample,
    type: '837I',
    billType: '13X',
    lines: [{ ...line, code: null, codeSystem: null, revenueCode: 'TEST' }],
  };
  assert.deepEqual(parseCanonicalClaim(facility), facility);
});
test('malformed provenance, missing fields and unsafe amounts are rejected opaquely', () => {
  for (const invalid of [
    { type: '837D' },
    { type: '837I' },
    { source: null },
    { billedCents: 1.1 },
    { lines: [line, line] },
    { lines: [{ ...line, units: '0.00' }] },
    { lines: [{ ...line, sourceSegment: 1 }] },
    { lines: [{ ...line, code: null, codeSystem: null }] },
    { lines: [{ ...line, serviceDate: '2026-02-30' }] },
  ]) {
    assert.throws(() => parseCanonicalClaim({ ...sample, ...invalid }), {
      message: 'INVALID_CANONICAL_CLAIM',
    });
  }
});
