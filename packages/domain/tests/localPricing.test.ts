import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localLine } from '@rez-claims/domain';
const professional = { type: '837P', billType: null } as const;
const line = {
  lineNo: 1,
  sourceSegment: 4,
  serviceDate: '2026-01-01',
  codeSystem: 'SYN',
  code: 'T15',
  units: '2',
  modifiers: [],
  revenueCode: null,
  billedCents: 101,
};
const entry = {
  entry_id: 'wide',
  code_system: 'SYN',
  code_start: 'T01',
  code_end: 'T99',
  setting: 'PROFESSIONAL',
  basis: 'PER_UNIT',
  rate_cents: 10,
  percent_bps: null,
  modifiers: [],
};
const schedule = {
  id: 'sample',
  effective_from: new Date('2026-01-01'),
  effective_through: new Date('2026-12-31'),
  entries: [entry],
};
test('candidate selection is order independent and holds on ties', () => {
  const narrow = { ...entry, entry_id: 'narrow', code_start: 'T12', code_end: 'T18' };
  const exact = { ...entry, entry_id: 'exact', code_start: 'T15', code_end: 'T15' };
  const pick = (...entries: (typeof entry)[]) =>
    localLine(professional, line, { ...schedule, entries });
  assert.equal(pick(entry, narrow).entryId, 'narrow');
  assert.equal(pick(exact, narrow, entry).entryId, 'exact');
  assert.equal(pick(narrow, entry, exact).paid, 20);
  assert.equal(
    pick(narrow, { ...narrow, code_start: 'T13', code_end: 'T19' }).hold,
    'AMBIGUOUS_CODE_MATCH',
  );
  assert.equal(pick({ ...entry, code_end: 'U99' }).hold, 'CODE_NOT_ON_SCHEDULE');
  assert.equal(localLine(professional, { ...line, modifiers: ['SYNM'] }, schedule).paid, null);
});
test('fixture basis points round half up and unresolved pricing never pays', () => {
  const calc = (
    overrides: Partial<typeof line>,
    fields: Partial<Parameters<typeof localLine>[2]['entries'][number]>,
  ) =>
    localLine(
      professional,
      { ...line, ...overrides },
      { ...schedule, entries: [{ ...entry, ...fields }] },
    );
  const pct = { basis: 'PERCENT_OF_CHARGES', rate_cents: null, percent_bps: 5000 };
  assert.equal(calc({}, pct).paid, 51);
  assert.equal(calc({ billedCents: 100 }, { ...pct, percent_bps: 5049 }).paid, 50);
  assert.equal(calc({ serviceDate: '2027-01-01' }, {}).hold, 'SCHEDULE_NOT_EFFECTIVE');
  assert.equal(calc({ units: '1.5' }, {}).paid, null);
  for (const basis of ['FLAT', 'PER_DIEM', 'DRG']) assert.equal(calc({}, { basis }).paid, null);
  assert.equal(
    localLine({ type: '837I', billType: '11X' }, line, schedule).hold,
    'INPATIENT_METHOD_UNSET',
  );
  assert.equal(
    localLine({ type: '837I', billType: '99X' }, line, schedule).hold,
    'UNSUPPORTED_BILL_TYPE',
  );
});
