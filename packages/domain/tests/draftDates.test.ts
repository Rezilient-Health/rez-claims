import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparePeriods } from '@rez-claims/domain/schedule-preview';

test('draft date comparison counts both directions on the same claim and respects endpoints', () => {
  const source = { effectiveFrom: '2026-03-01', effectiveThrough: '2026-03-31' };
  const draft = { effectiveFrom: '2026-03-31', effectiveThrough: '2026-04-30' };
  const claim = {
    id: 'example',
    scenario: 'multi-line' as const,
    days: ['2026-03-01', '2026-03-31', '2026-04-30', '2026-05-01'].map((date, i) => ({
      date,
      lines: i + 1,
      signed: [],
      unsigned: 0,
      invalid: 0,
    })),
  };
  assert.deepEqual(comparePeriods(source, draft, [claim]), {
    totals: { removed: 1, inside: 2, added: 3, outside: 4 },
    affected: [
      {
        id: 'example',
        scenario: 'multi-line',
        changes: [
          { date: '2026-03-01', lines: 1, added: false },
          { date: '2026-04-30', lines: 3, added: true },
        ],
      },
    ],
  });
  assert.deepEqual(comparePeriods(source, source, [claim]).affected, []);
});
