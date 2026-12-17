import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { scheduleCoverage, scheduleHold } from '@rez-claims/domain';

const signed = {
  id: randomUUID(),
  status: 'SIGNED' as const,
  signedBy: 'fixture',
  effectiveFrom: '2026-02-01',
  effectiveThrough: '2026-02-28',
};
test('all service dates must be valid and inside inclusive bounds', () => {
  assert.equal(scheduleHold(signed, ['2026-02-01', '2026-02-28']), null);
  for (const dates of [[], ['2026-02-29'], ['2026-02-02', '2026-03-01'], ['2026-01-31']])
    assert.equal(scheduleHold(signed, dates), 'SCHEDULE_NOT_EFFECTIVE');
  assert.equal(scheduleHold({ ...signed, signedBy: ' ' }, ['2026-02-01']), 'SCHEDULE_NOT_SIGNED');
});
test('group lines by date with gaps, unsigned, invalid, superseded and overlapping versions', () => {
  const next = {
    ...signed,
    id: randomUUID(),
    effectiveFrom: '2026-02-28',
    effectiveThrough: '2026-03-31',
  };
  const dates = [
    '2026-04-01',
    '2026-02-28',
    '2026-02-01',
    '2026-02-01',
    '2026-03-01',
    '2026-01-31',
  ];
  const report = scheduleCoverage(
    randomUUID(),
    1,
    [{ id: randomUUID(), scenario: 'professional', dates }],
    [
      next,
      signed,
      { ...signed, id: randomUUID(), status: 'SUPERSEDED', effectiveThrough: '2026-04-01' },
      {
        ...signed,
        id: randomUUID(),
        signedBy: null,
        status: 'PROPOSED',
        effectiveThrough: '2026-04-01',
      },
      { ...next, id: randomUUID(), signedBy: ' ', effectiveFrom: '2026-03-01' },
    ],
  );
  assert.deepEqual(
    report.claims[0]?.days.map((d) => [d.date, d.lines, d.signed, d.unsigned, d.invalid]),
    [
      ['2026-01-31', 1, [], 0, 0],
      ['2026-02-01', 2, [signed.id], 1, 0],
      ['2026-02-28', 1, [signed.id, next.id].sort(), 1, 0],
      ['2026-03-01', 1, [next.id], 1, 1],
      ['2026-04-01', 1, [], 1, 0],
    ],
  );
});
