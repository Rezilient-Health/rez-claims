import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePlan } from '@rez-claims/domain';
import type { PlanEvent } from '@rez-claims/contracts';
const start = '2026-01-01',
  end = '2026-12-31',
  plan = 'SYN-P',
  group = 'SYN-A',
  personId = crypto.randomUUID();
const coverage = { group, plan, personId, start, end, recordedAt: '2025-12-01T00:00:00Z' };
const input = { personId, date: start, asOf: '2026-02-01T00:00:00Z', service: 'ZERO' };
function version(n: number, at: string, from = start): PlanEvent[] {
  const request = crypto.randomUUID();
  const line = {
    group,
    service: input.service,
    reference: { plan, kind: 'BUNDLE' as const, section: 'B', version: 'V' + n, start: from, end },
  };
  const e = {
    id: request,
    request,
    version: n,
    line,
    at,
    actor: 'sandbox' as const,
    claim: null,
    batch: null,
    revision: null,
  };
  return [
    { ...e, action: 'propose' },
    { ...e, id: crypto.randomUUID(), action: 'publish' },
  ];
}
const events = [...version(1, '2026-01-01T00:00:00Z'), ...version(2, '2026-03-01T00:00:00Z')];
test('inclusive dates, prior publication and corrections are reproducible', () => {
  for (const date of [start, end])
    assert.equal(resolvePlan(events, [coverage], { ...input, date }).version, 1);
  assert.equal(resolvePlan(events, [coverage], { ...input, asOf: '2026-04-01T00:00:00Z' }).version, 2);
  assert.equal(
    resolvePlan(events, [coverage], { ...input, asOf: '2025-12-31T00:00:00Z' }).status,
    'Missing version',
  );
  assert.equal(
    resolvePlan([...events, ...version(3, coverage.recordedAt, '2026-01-02')], [coverage], {
      ...input,
      date: end,
    }).status,
    'Conflicting provisions',
  );
});
test('isolate employer, person and service in mixed batches and withhold ambiguous results', () => {
  const other = { ...coverage, group: 'SYN-B', personId: crypto.randomUUID() };
  assert.deepEqual(
    [input, { ...input, personId: other.personId }, { ...input, service: 'VISIT' }].map(
      (l) => resolvePlan(events, [coverage, other], l).status,
    ),
    ['Matched', 'Missing version', 'Missing provision'],
  );
  assert.equal(
    resolvePlan(events, [coverage, { ...coverage, plan: 'SYN-NEW' }], input).status,
    'Ambiguous enrollment',
  );
  assert.equal(
    resolvePlan(events, [coverage], { ...input, date: '2027-01-01' }).status,
    'Missing enrollment',
  );
  assert.equal(
    resolvePlan(
      events,
      [
        { ...coverage, end: start },
        { ...coverage, start: '2026-01-02', plan: 'SYN-NEW' },
      ],
      { ...input, date: end },
    ).status,
    'Missing version',
  );
});
