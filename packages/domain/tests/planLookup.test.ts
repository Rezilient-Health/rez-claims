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
test('a conflicting submitted group cannot expose the enrolled provision', () => {
  assert.deepEqual(resolvePlan(events, [coverage], { ...input, submittedGroup: 'SYN-OTHER' }),
    { status: 'Group conflict' });
  assert.equal(resolvePlan(events, [coverage], { ...input, submittedGroup: group }).version, 1);
});
test('inclusive dates, prior publication and corrections are reproducible', () => {
  for (const date of [start, end])
    assert.equal(resolvePlan(events, [coverage], { ...input, date }).version, 1);
  assert.equal(
    resolvePlan(events, [coverage], { ...input, asOf: '2026-04-01T00:00:00Z' }).version,
    2,
  );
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

import { claimForm, planRoute } from '@rez-claims/domain';
test('dated plan routing isolates employer, site, contract and recording time', () => {
  const a = {
    action: 'add_route' as const,
    group,
    plan,
    start,
    end,
    recordedAt: coverage.recordedAt,
    system: 'SYN-X',
    location: 'SYN-A',
    contract: 'SYN-C',
    schedule: 'SYN-S',
    revision: 1,
    funding: 'SYN-F',
  };
  const b = { ...a, location: 'SYN-B', schedule: 'SYN-T' };
  const q = { group, plan, date: start, asOf: input.asOf };
  const pb = claimForm({ type: '837P', billType: null });
  const hb = claimForm({ type: '837I', billType: '131' });
  const inpatient = claimForm({ type: '837I', billType: '111' });
  for (const forms of ['PB', 'HB_OUTPATIENT', 'BOTH'] as const) {
    const scoped = { ...a, comparison: { network: 'SYN-N', confirmed: true as const, forms } };
    for (const [form, allowed] of [[pb, forms !== 'HB_OUTPATIENT'], [hb, forms !== 'PB'], [inpatient, false]] as const) {
      const result = planRoute([scoped], { ...q, form, date: end });
      if (allowed) assert.equal(result.schedule, a.schedule);
      else assert.deepEqual(result, { status: 'Claim type conflict' });
    }
    assert.deepEqual(planRoute([scoped], q), { status: 'Claim type conflict' });
    assert.equal(planRoute([scoped, b], { ...q, form: pb }).status, 'Competing routes');
  }
  assert.deepEqual(planRoute([a, b, { ...b, group: 'SYN-OTHER' }, { ...a, start: '2026-02-01' }], q), {
    status: 'Competing routes',
    candidates: [
      { system: a.system, location: a.location, schedule: a.schedule, start, end },
      { system: b.system, location: b.location, schedule: b.schedule, start, end },
    ],
  });
  assert.equal(planRoute([a, b], { ...q, site: b, date: end }).schedule, b.schedule);
  assert.equal(planRoute([a], { ...q, site: b }).status, 'Missing route');
  assert.equal(planRoute([a], { ...q, submittedGroup: 'SYN-WRONG' }).status, 'Group conflict');
  for (const change of [
    { start: '2026-02-01' },
    { recordedAt: '2026-04-01T00:00:00Z' },
    { plan: 'SYN-Q' },
    { group: 'SYN-OTHER' },
  ]) {
    assert.equal(planRoute([a, { ...b, ...change }], q).schedule, a.schedule);
  }
});

test('competing publications at the same revision never select a rule by input order', () => {
  const competing = version(2, '2026-03-02T00:00:00Z');
  for (const event of competing) event.line.reference.section = 'OTHER';
  for (const history of [[...events, ...competing], [...competing, ...events]]) {
    assert.equal(resolvePlan(history, [coverage], input).version, 1);
    const result = resolvePlan(history, [coverage], { ...input, asOf: '2026-04-01T00:00:00Z' });
    assert.equal(result.status, 'Conflicting provisions');
    assert.equal(result.group, group);
    assert.equal(result.plan, plan);
    assert.equal(result.request, undefined);
    assert.deepEqual(result.conflicts?.map(c => c.section).sort(), [events[2]!.line.reference.section, 'OTHER'].sort());
    assert.ok(result.conflicts?.every(c => c.revision === 2));
    const correction = version(3, '2026-04-02T00:00:00Z');
    assert.equal(resolvePlan([...history, ...correction], [coverage],
      { ...input, asOf: '2026-05-01T00:00:00Z' }).version, 3);
  }
});

test('a backdated decision cannot expose a proposal unknown at the lookup cutoff', () => {
  const future = version(2, '2026-03-01T00:00:00Z');
  future[1]!.at = coverage.recordedAt;
  assert.equal(resolvePlan([...events, ...future], [coverage], input).version, 1);
});

test('dated conflict evidence excludes replaced terms, unrelated services and future decisions', () => {
  const overlap = version(3, coverage.recordedAt, '2026-01-02');
  const other = version(4, coverage.recordedAt, '2026-01-03');
  other[0]!.line.service = 'UNRELATED';
  const future = version(5, '2027-01-01T00:00:00Z');
  const history = [...events, ...overlap, ...other, ...future];
  const query = { ...input, date: end, asOf: '2026-05-01T00:00:00Z' };
  const finding = resolvePlan(history, [coverage], query);
  assert.equal(finding.status, 'Conflicting provisions');
  assert.deepEqual(finding.conflicts?.map(c => c.revision), [2, 3]);
  assert.deepEqual(resolvePlan(history.slice().reverse(), [coverage], query), finding);
  assert.equal(resolvePlan(history, [coverage], { ...query, submittedGroup: 'SYN-OTHER' }).conflicts, undefined);
  assert.equal(resolvePlan(history, [coverage, coverage], query).conflicts, undefined);
  assert.equal(resolvePlan(history, [coverage], { ...query, date: start }).version, 2);
});

test('a publication must match its proposal before it can replace a dated rule', () => {
  const later = version(2, '2026-01-15T00:00:00Z');
  const proposal = later[0]!;
  const approval = later[1]!;
  for (const change of [
    { version: 3 },
    { at: coverage.recordedAt },
    { line: { ...approval.line, service: 'OTHER' } },
    { line: { ...approval.line, reference: { ...approval.line.reference, section: 'DIFFERENT' } } },
  ]) {
    const history = [...events.slice(0, 2), proposal, { ...approval, ...change }];
    for (const order of [history, [...history].reverse()]) {
      const result = resolvePlan(order, [coverage], input);
      assert.equal(result.status, 'Conflicting provisions');
      assert.equal(result.request, undefined);
      assert.equal(result.reference, undefined);
      assert.equal(result.conflicts, undefined);
      assert.equal(resolvePlan(order, [coverage], { ...input, service: 'UNRELATED' }).status,
        'Missing provision');
    }
  }
});

test('missing and contradictory publication history holds only the affected scope at the cutoff', () => {
  const published = events[1]!;
  const rejection: PlanEvent = {
    ...published, id: crypto.randomUUID(), action: 'reject', at: '2026-02-02T00:00:00Z',
  };
  const approvalOnly = resolvePlan([published], [coverage], input);
  assert.equal(approvalOnly.publicationMismatch, true);
  const history = [rejection, ...events];
  assert.equal(resolvePlan(history, [coverage], input).version, 1);
  assert.equal(resolvePlan(history, [coverage], {
    ...input, asOf: rejection.at,
  }).publicationMismatch, true);
  const another = { ...coverage, group: 'SYN-B' };
  const otherDecision = { ...published, line: { ...published.line, group: another.group } };
  for (const enrolled of [coverage, another]) {
    const finding = resolvePlan([events[0]!, otherDecision], [enrolled], input);
    assert.deepEqual(finding, {
      group: enrolled.group, plan, status: 'Conflicting provisions', publicationMismatch: true,
    });
  }
  assert.equal(resolvePlan([published], [another], input).status, 'Missing version');
});
