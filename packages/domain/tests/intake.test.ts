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
