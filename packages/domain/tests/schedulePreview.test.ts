import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compareSchedules,
  checkExpected,
  simulateSchedule,
  type SampleLine,
} from '@rez-claims/domain/schedule-preview';
import { ScheduleReview, type ScheduleRow } from '@rez-claims/contracts';
const line: SampleLine = {
  section: 'Professional',
  setting: 'Non-facility',
  row: 2,
  code: '00123',
  modifier: 'TC',
  units: '3',
  billed: '100.00',
};
const pro: ScheduleRow = {
  section: 'Professional',
  sheet: 'Sample',
  row: 2,
  fields: ['00123', 'TC', 'Sample', '10.005', '15.25'],
  flags: ['Rounding policy needed'],
};
test('exact modifier and column select a single row and preserve sub-cent differences', () => {
  const baseline = structuredClone(pro);
  const result = simulateSchedule([pro], line);
  assert.equal(result.kind, 'example');
  assert.equal(result.perLineCents, 3002);
  assert.equal(result.perUnitCents, 3003);
  assert.equal(result.billedCents, 10000);
  assert.equal(result.warnings.length, 2);
  const facility = simulateSchedule([pro], {
    ...line,
    setting: 'Facility',
    modifier: 'tc',
    billed: '20',
  });
  assert.equal(facility.kind, 'example');
  assert.equal(facility.perLineCents, 4575);
  assert.equal(facility.perUnitCents, 4575);
  assert.match(facility.warnings.join(' '), /lesser-of/);
  assert.deepEqual(pro, baseline);
});
test('missing, invalid or ambiguous inputs never select a fallback price', () => {
  for (const invalid of [
    { modifier: '' },
    { code: '123' },
    { code: '99999' },
    { units: '0' },
    { units: '1.5' },
    { billed: '0.001' },
    { billed: '1e4' },
  ]) {
    assert.equal(simulateSchedule([pro], { ...line, ...invalid }).kind, 'review');
  }
  assert.equal(simulateSchedule([pro, { ...pro, row: 3 }], line).kind, 'review');
  for (const invalid of [
    'Anesthesia Conversion Factor',
    '0',
    '-3',
    '1 (percentage fraction)',
    '999999999999.00',
    '',
  ]) {
    const row = { ...pro, fields: pro.fields.map((v, i) => (i === 3 ? invalid : v)) };
    assert.equal(simulateSchedule([row], { ...line, units: '999999' }).kind, 'review');
  }
});
test('outpatient fixed cases are single events, inpatient and benchmark rules remain on hold', () => {
  const op: ScheduleRow = {
    ...pro,
    section: 'OP',
    fields: ['', 'OP', 'Example', 'Per Visit', '', '29.99'],
    flags: [],
  };
  const input: SampleLine = { ...line, section: 'OP', units: '1' };
  const example = simulateSchedule([op], input);
  assert.equal(example.kind, 'example');
  assert.equal(example.perLineCents, 2999);
  const duplicate = { ...op, row: op.row + 1, fields: ['', 'OP', ' EXAMPLE ', 'Per Case', '', '42'] };
  const conflict = simulateSchedule([op, duplicate], input);
  assert.equal(conflict.kind, 'review');
  assert.deepEqual(conflict.sources, [op, duplicate]);
  assert.equal(simulateSchedule([op, { ...duplicate, section: 'IP' }], input).kind, 'example');
  assert.equal(simulateSchedule([{ ...op, fields: ['', 'OP', ' ', 'Per Visit', '', '42'] }], input).kind, 'review');
  assert.equal(simulateSchedule([op], { ...input, units: '2' }).kind, 'review');
  for (const method of ['', 'Per Diem', 'POC', '% of Medicare', 'POC Per Case']) {
    assert.equal(
      simulateSchedule([{ ...op, fields: ['', 'OP', 'Example', method, '', '0.40'] }], input).kind,
      'review',
    );
  }
  assert.equal(
    simulateSchedule([{ ...op, section: 'IP' }], { ...input, section: 'IP' }).kind,
    'review',
  );
  assert.equal(
    simulateSchedule([{ ...op, flags: ['Check percentage format'] }], input).kind,
    'review',
  );
});
test('ASP, Excel errors and empty staged files fail closed', () => {
  const asp: ScheduleRow = {
    ...pro,
    section: 'ASP',
    fields: ['00123', 'Example', '20'],
    flags: [],
  };
  const input: SampleLine = { ...line, section: 'ASP' };
  assert.equal(simulateSchedule([asp], input).kind, 'review');
  const invalid = simulateSchedule([{ ...asp, flags: ['Excel error'] }], input);
  assert.equal(invalid.kind, 'review');
  assert.match(invalid.reason, /Excel error/);
  assert.equal(
    ScheduleReview.safeParse({
      format: 'schedule-review-v1',
      sources: ['a'.repeat(64), 'b'.repeat(64)],
      rows: [],
    }).success,
    false,
  );
});
test('version comparison ignores moved procedure rows but reports changed terms, new modifiers and duplicate keys', () => {
  const moved = { ...pro, row: 50, sheet: 'Other' };
  const different = { ...pro, fields: ['00123', 'TC', 'Sample', '10.01', '15.25'] };
  const added = { ...pro, fields: ['00123', '26', 'Sample', '10.01', '15.25'] };
  assert.equal(compareSchedules([pro], [moved])[0]?.kind, 'Unchanged');
  assert.deepEqual(
    compareSchedules([pro], [different, added]).map((r) => r.kind),
    ['Changed', 'Added'],
  );
  assert.equal(compareSchedules([added], [])[0]?.kind, 'Removed');
  assert.equal(compareSchedules([pro], [different, moved])[0]?.kind, 'Ambiguous');
  const facility: ScheduleRow = {
    ...pro,
    section: 'OP',
    fields: ['', 'OP', 'Sample visit', 'Per Visit', '', '100'],
  };
  assert.equal(
    compareSchedules(
      [facility],
      [{ ...facility, fields: ['', 'OP', 'Sample visit', 'POC', '', '0.25'] }],
    )[0]?.kind,
    'Changed',
  );
});
test('independent amount comparison distinguishes rounding order and never converts a hold', () => {
  const result = simulateSchedule([pro], line);
  assert.match(checkExpected('30.02', result), /line total/);
  assert.match(checkExpected('30.03', result), /each unit/);
  assert.match(checkExpected('30.04', result), /differs/);
  assert.match(checkExpected('30.025', result), /two decimals/);
  assert.match(checkExpected('0', simulateSchedule([], line)), /unavailable/);
});
