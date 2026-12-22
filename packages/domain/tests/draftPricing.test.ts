import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Reference, referenceTemplate, ScheduleLines } from '@rez-claims/contracts';
import { comparePricing } from '@rez-claims/domain/schedule-preview';

const base = Reference.parse(referenceTemplate);
const line = {
  lineNo: 1,
  codeSystem: 'SYN',
  code: 'VISIT',
  modifiers: [],
  units: '2',
  serviceDate: '2026-04-10',
  billedCents: 30000,
};
const make = (lines: unknown[]) =>
  ScheduleLines.parse({
    batch: randomUUID(),
    version: 'SYN-LOCAL-V1',
    claims: [
      {
        evidence: 'Matched',
        id: randomUUID(),
        scenario: 'multi-line',
        type: '837P',
        billType: null,
        lines,
      },
    ],
  });
const visit = base.entries[0]!;
const draft = (patch: Partial<typeof visit>) =>
  Reference.parse({ ...base, entries: [{ ...visit, ...patch }, ...base.entries.slice(1)] });
test('compare cents across multi-unit, modifier and percentage lines without changing the source', () => {
  const input = make([line, { ...line, units: '1', lineNo: 2, modifiers: ['SYNM'] }]);
  const before = structuredClone(input);
  const result = comparePricing(base, draft({ rateCents: 13000 }), input);
  assert.deepEqual(result.totals, { count: 1, source: 40000, draft: 41000 });
  assert.equal(result.rows[0]?.delta, 1000);
  assert.deepEqual(
    result.rows[0]?.lines.map((l) => l.changed),
    [true, false],
  );
  assert.deepEqual(input, before);
  const percent = comparePricing(
    base,
    draft({ basis: 'PERCENT_OF_CHARGES', rateCents: null, percentBps: 5000 }),
    make([{ ...line, billedCents: 30001 }]),
  );
  assert.deepEqual(percent.totals, { count: 1, source: 25000, draft: 15001 });
});
test('held lines never turn into zero-dollar savings or partial claim totals', () => {
  const input = make([line, { ...line, lineNo: 2, code: 'LAB' }]);
  for (const [version, hold] of [
    [draft({ rateCents: 15001 }), 'BILLED_LESS_THAN_ALLOWED'],
    [Reference.parse({ ...base, entries: base.entries.slice(1) }), 'CODE_NOT_ON_SCHEDULE'],
    [
      Reference.parse({ ...base, entries: [...base.entries, { ...visit, id: 'SYN-NEW' }] }),
      'AMBIGUOUS_CODE_MATCH',
    ],
    [Reference.parse({ ...base, effectiveFrom: '2026-04-11' }), 'SCHEDULE_NOT_EFFECTIVE'],
  ] as const) {
    const result = comparePricing(base, version, input);
    assert.ok(result.rows[0]?.after.holds.has(hold));
    assert.equal(result.rows[0]?.delta, null);
    assert.deepEqual(result.totals, { count: 0, source: 0, draft: 0 });
    assert.equal(comparePricing(version, base, input).rows[0]?.delta, null);
  }
  const zero = comparePricing(base, draft({ rateCents: 0 }), make([line]));
  assert.ok(zero.rows[0]?.after.holds.has('ZERO_PAY_REVIEW'));
  assert.equal(zero.totals.count, 0);
});
test('reject a foreign code system or extra identity data in the service projection', () => {
  assert.throws(() => make([{ ...line, codeSystem: 'OTHER' }]));
  assert.throws(() => make([{ ...line, memberId: 'SYN-M' }]));
  assert.throws(() => make([line, line]));
});

test('a positive sibling cannot clear a zero service or count it as savings', () => {
  const input = make([line, { ...line, units: '1', lineNo: 2, modifiers: ['SYNM'] }]);
  const result = comparePricing(base, draft({ rateCents: 0 }), input);
  assert.equal(result.rows[0]?.after.total, 15000);
  assert.ok(result.rows[0]?.after.holds.has('ZERO_PAY_REVIEW'));
  assert.equal(result.totals.count, 0);
  assert.equal(result.rows[0]?.delta, null);
});
