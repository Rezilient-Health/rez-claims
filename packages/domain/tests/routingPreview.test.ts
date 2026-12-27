import { syntheticPreparer } from '@rez-claims/domain/reservation-evidence';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  routingOwner,
  fundingCheck,
  registeredRoute,
  previewRouting,
  previewFunding,
} from '@rez-claims/domain/routing-preview';
import { EmployerDirectory, scenarios } from '@rez-claims/contracts';

const rows = scenarios.map((scenario, id) => ({
  scenario,
  id: String(id),
  claim: ['exact-duplicate', 'bad-isa', 'reused-control'].includes(scenario)
    ? 'REJECTED'
    : 'REVIEW',
  review: { schedule: 'original' },
  personId: 'person',
  submission: { lines: [{ serviceDate: '2026-04-10' }] },
}));
test('comparison uses recorded dates and schedule without changing the baseline', () => {
  const before = structuredClone(rows);
  const baseline = previewRouting(rows, 'Mixed employers');
  assert.equal(baseline.filter((r) => r.status === 'skipped').length, 3);
  assert.deepEqual(
    baseline
      .filter((r) => r.status === 'matched')
      .slice(0, 3)
      .map((r) => r.lines[0]?.schedule),
    ['SYN-V1', 'SYN-V2', 'SYN-V3'],
  );
  assert.ok(baseline.every((r) => r.schedule === 'original'));
  const expired = previewRouting(
    [{ ...rows[0]!, submission: { lines: [{ serviceDate: '2027-01-01' }] } }],
    'Mixed employers',
  )[0]!;
  assert.equal(expired.status, 'held');
  assert.equal(expired.reason, 'NO_ACTIVE_ENROLLMENT');
  assert.deepEqual(rows, before);
});
test('routing exceptions propose owners without exposing a partial funding route', () => {
  for (const [mode, index, reason, owner] of [
    ['Overlapping contracts', 0, 'ROUTE_AMBIGUOUS', 'Pricing'],
    ['Missing location route', 1, 'ROUTE_MISSING', 'Pricing'],
    ['Missing individual ID', 0, 'IDENTITY_INCOMPLETE', 'Benefits'],
    ['Conflicting identity', 0, 'IDENTITY_CONFLICT', 'Benefits'],
  ] as const) {
    const result = previewRouting(rows, mode)[index]!;
    assert.equal(result.status, 'held');
    assert.equal(result.owner, owner);
    assert.equal(result.reason, reason);
    assert.equal(result.evidence[0]?.rosterMatches, 2);
    assert.ok(!('lines' in result));
  }
});
test('recorded claim checks the whole site assignment between submitted lines', () => {
  const personId = crypto.randomUUID();
  const group = 'SYN-A';
  const site = { system: 'SYN-X', location: 'SYN-NORTH' };
  const term = { start: '2026-06-29', end: '2026-07-01', plan: 'SYN-A' };
  const route = { ...site, ...term, action: 'add_route', contract: 'SYN-C', schedule: 'SYN-V', funding: 'SYN-F' };
  const middle = '2026-06-30';
  const claim = { ...rows[0]!, personId, submission: { lines: [{ serviceDate: term.end }, { serviceDate: term.start }] } };
  for (const [change, reason] of [
    [{}, null], [null, 'ROUTE_MISSING'], [{ location: 'SYN-OTHER' }, 'ROUTE_MISSING'],
    [{ schedule: 'SYN-V2' }, 'SCHEDULE_CHANGED'], [{ contract: 'SYN-C2' }, 'CONTRACT_CHANGED'],
    [{ funding: 'SYN-F2' }, 'FUNDING_CHANGED'],
  ] as const) {
    const { history } = EmployerDirectory.parse({
      people: [],
      history: [
        { action: 'register_employer', issuer: 'SYN-R', roster: 'SYN-V' },
        { ...route, start: term.end }, { ...route, end: term.start },
        ...(change ? [{ ...route, ...change, start: middle, end: middle }] : []),
        { ...term, action: 'add_coverage', personId, individual: 'SYN-IND', eligibilityId: 'SYN-OLD' },
      ].map((entry, revision) => ({
        id: crypto.randomUUID(), at: new Date().toISOString(), change: { ...entry, group, revision },
      })),
    });
    const result = registeredRoute(history, group, site, claim);
    if (!reason) assert.equal(result.status, 'matched');
    else {
      assert.deepEqual(result, { status: 'held', reason, date: middle });
      assert.equal(routingOwner(reason), reason === 'ROUTE_MISSING' ? 'Pricing' : 'Finance');
    }
    assert.equal(registeredRoute(history, group, site, {
      ...claim, submission: { lines: claim.submission.lines.slice(0, 1) },
    }).status, 'matched');
  }
});

test('registered routes use each dated enrollment and never borrow coverage from another group', () => {
  const personId = crypto.randomUUID();
  const group = 'SYN-A';
  const first = { start: '2026-01-01', end: '2026-06-30', plan: 'SYN-A' };
  const second = { start: '2026-07-01', end: '2026-12-31', plan: 'SYN-B' };
  const location = { system: 'SYN-X', location: 'SYN-NORTH' };
  const route = {
    action: 'add_route',
    ...location,
    contract: 'SYN-C',
    schedule: 'SYN-ONE',
    funding: 'SYN-F',
  };
  const coverage = {
    action: 'add_coverage',
    personId,
    individual: 'SYN-IND',
    eligibilityId: 'SYN-OLD',
  };
  const history = EmployerDirectory.parse({
    people: [],
    history: [
      { action: 'register_employer', issuer: 'SYN-R', roster: 'SYN-V' },
      { ...route, ...first },
      { ...route, ...second, schedule: 'SYN-TWO' },
      { ...coverage, ...first },
      { ...coverage, ...second, eligibilityId: 'SYN-NEW' },
    ].map((change, revision) => ({
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      change: { ...change, group, revision },
    })),
  }).history;
  const claim = {
    ...rows[0]!,
    personId,
    submission: { lines: [{ serviceDate: first.end }, { serviceDate: second.start }] },
  };
  const result = registeredRoute(history, group, location, claim);
  const configured = history.map(entry => entry.change.action === 'add_route'
    ? { ...entry, change: { ...entry.change, comparison: {
        network: 'SYN-NET', forms: 'PB' as const, confirmed: true as const,
      } } }
    : entry);
  assert.deepEqual(registeredRoute(configured, group, location, claim), result);
  assert.equal(result.status, 'matched');
  assert.deepEqual(
    result.lines.map((l) => l.schedule),
    ['SYN-ONE', 'SYN-TWO'],
  );
  assert.deepEqual(result.attribution, { reason: 'Group or plan changed' });
  const previous = history[3]!;
  assert.equal(previous.change.action, 'add_coverage');
  const outside = {
    ...previous,
    id: crypto.randomUUID(),
    change: { ...previous.change, group: 'SYN-OTHER' },
  };
  const overlapping = registeredRoute([...history, outside], group, location, claim);
  assert.deepEqual(overlapping, {
    status: 'held',
    reason: 'OVERLAPPING_COVERAGE',
    date: first.end,
  });
  const transferred = registeredRoute(
    history.map((e) => (e === previous ? outside : e)),
    group,
    location,
    claim,
  );
  assert.deepEqual(transferred, { status: 'held', reason: 'DIFFERENT_EMPLOYER', date: first.end });
  const laterOnly = registeredRoute([...history, outside], group, location, {
    ...claim,
    submission: { lines: [{ serviceDate: second.start }] },
  });
  assert.equal(laterOnly.status, 'matched');
  assert.deepEqual(laterOnly.attribution, { group, plan: second.plan });
  assert.equal(registeredRoute(history, 'SYN-B', location, claim).status, 'held');
  assert.equal(
    registeredRoute(history, group, location, { ...claim, claim: 'REJECTED' }).status,
    'skipped',
  );
  const later = history[2]!.change;
  assert.equal(later.action, 'add_route');
  later.funding = 'SYN-OTHER';
  const conflict = registeredRoute(history, group, location, claim);
  assert.equal(conflict.status, 'held');
  assert.equal(conflict.reason, 'FUNDING_CHANGED');
  assert.ok(!('lines' in conflict));
});

const approvals = rows.slice(0, 4).map((r, i) => ({
  ...r,
  claim: 'APPROVED',
  payment: i ? 'NONE' : 'AWAITING_FUNDS',
  review: { ...r.review, total: 100 + i },
  events: [{ action: 'APPROVE', actor_id: syntheticPreparer, amount: 100 + i, consumedAt: null }],
}));
test('funding preview separates employers sharing a payee and payees sharing an account', () => {
  const before = structuredClone(approvals);
  const r = previewFunding(approvals, 'Mixed employers');
  assert.deepEqual(
    r.groups.map((g) => [g.group, g.funding, g.payee, g.total]),
    [
      ['SYN-A', 'SYN-FA', 'SYN-P1', 203],
      ['SYN-A', 'SYN-FA', 'SYN-P2', 101],
      ['SYN-B', 'SYN-FB', 'SYN-P1', 102],
    ],
  );
  assert.equal(r.exceptions.length, 0);
  assert.deepEqual(approvals, before);
});
test('only verified unpaid approvals enter the proposal, with no fallback payee or identity', () => {
  const a = approvals[0]!;
  for (const mode of [
    'Missing payee',
    'Conflicting payees',
    'Missing individual ID',
    'Overlapping contracts',
  ] as const) {
    const r = previewFunding([a], mode);
    assert.equal(r.groups.length, 0);
    assert.equal(r.exceptions.length, 1);
  }
  for (const row of [
    { ...a, review: null },
    { ...a, events: [] },
    { ...a, events: [{ ...a.events[0]!, amount: null }] },
    { ...a, events: [{ ...a.events[0]!, consumedAt: '2026-01-01' }] },
    { ...a, personId: null },
  ]) {
    assert.equal(previewFunding([row], 'Mixed employers').exceptions.length, 1);
  }
  assert.equal(previewFunding([a, a], 'Mixed employers').exceptions.length, 2);
  assert.equal(
    previewFunding(
      [
        { ...a, payment: 'RESERVED' },
        { ...a, claim: 'HELD' },
        { ...a, payment: 'SETTLED' },
      ],
      'Mixed employers',
    ).pending,
    0,
  );
});
test('funding preview holds repeated claim IDs across payment states and ignores UUID case', () => {
  const id = 'a677ab6b-049b-4f54-a874-3e56324eaa3a';
  const pending = { ...approvals[0]!, id };
  const separate = approvals[1]!;
  for (const payment of ['NONE', 'RESERVED', 'SETTLED', 'RETURNED']) {
    const copy = { ...pending, id: id.toUpperCase(), payment };
    const result = previewFunding([copy, separate, pending], 'Mixed employers');
    assert.deepEqual(result.groups.flatMap(g => g.items.map(i => i.id)), [separate.id]);
    assert.deepEqual(result.exceptions.map(e => e.id), payment === 'NONE' ? [copy.id, id] : [id]);
    assert.ok(result.exceptions.every(e => e.owner === 'Finance' && e.reason === 'Duplicate claim reference'));
    assert.equal(fundingCheck(result, new Map()).status, 'Resolve claim exceptions');
  }
  for (const invalid of ['', ' ', id + ' ']) {
    const result = previewFunding([{ ...pending, id: invalid }], 'Mixed employers');
    assert.equal(result.groups.length, 0);
    assert.equal(result.exceptions[0]?.reason, 'Verify claim reference');
  }
});

test('multiple payees share one balance and surplus cannot cross employers', () => {
  const review = previewFunding(approvals, 'Mixed employers');
  const inputs = new Map<string, string>();
  const result = () => fundingCheck(review, inputs);
  const [a, b] = result().accounts;
  assert.ok(a && b);
  assert.equal(a.required, 304);
  assert.equal(b.required, 102);
  inputs.set(b.key, '5000');
  for (const raw of ['', '-1', '1e3', '0.011', 'Infinity', '10000000000000']) {
    inputs.set(a.key, raw);
    assert.equal(result().status, 'Check all account balances');
  }
  inputs.set(a.key, '3.03');
  assert.equal(result().accounts[0]!.gap, 1);
  assert.equal(result().status, 'Funding shortfall · entire run waits');
  inputs.set(a.key, '3.04');
  assert.equal(result().status, 'All proposed batches covered');
  assert.equal(
    fundingCheck(previewFunding(approvals, 'Missing payee'), inputs).status,
    'Resolve claim exceptions',
  );
  inputs.clear();
  assert.equal(result().status, 'Check all account balances');
});

test('source evidence holds precede both simulated and registered directory matches', () => {
  for (const [reason, owner] of [
    ['PATIENT_LINK_MISMATCH', 'Operations'],
    ['DUPLICATE_EVIDENCE_MISMATCH', 'Operations'],
    ['REFERENCE_MISMATCH', 'Operations'],
    ['ROSTER_MISMATCH', 'Benefits'],
    ['SCHEDULE_MISMATCH', 'Pricing'],
    ['ACKNOWLEDGMENT_MISMATCH', 'Operations'],
  ] as const) {
    const row = {
      ...approvals[0]!,
      ...(reason === 'ACKNOWLEDGMENT_MISMATCH'
        ? { acknowledgmentIssue: true }
        : { referenceIssues: [reason] }),
    };
    const [preview] = previewRouting([row], 'Mixed employers');
    const registered = registeredRoute([], 'SYN-A', { system: 'SYN-X', location: 'SYN-NORTH' }, row);
    for (const result of [preview!, registered]) {
      assert.equal(result.status, 'held');
      assert.equal(result.reason, reason);
      assert.ok(!('lines' in result));
    }
    assert.equal(preview!.status, 'held');
    assert.equal(preview!.owner, owner);
    const proposal = previewFunding([row, approvals[1]!], 'Mixed employers');
    assert.deepEqual(proposal.exceptions.map((e) => [e.owner, e.reason]), [[owner, reason]]);
    assert.deepEqual(proposal.groups.map((g) => g.total), [101]);
    assert.equal(fundingCheck(proposal, new Map()).status, 'Resolve claim exceptions');
  }
});

test('disputed financial records never contribute to simulated account demand', () => {
  const claim = approvals[0]!;
  for (const [flag, owner] of [
    [{ approvalAuditIssue: true }, 'Finance'],
    [{ bankIssue: true }, 'Finance'],
    [{ responseIssue: true, responseProblem: 'PAYMENT' }, 'Finance'],
    [{ responseIssue: true, responseProblem: 'RESERVATION', missingAcceptance: true }, 'Operations'],
  ] as const) {
    const proposal = previewFunding([{ ...claim, ...flag }], 'Mixed employers');
    assert.equal(proposal.exceptions[0]?.owner, owner);
    assert.equal(proposal.groups.length, 0);
    assert.equal(fundingCheck(proposal, new Map()).accounts.length, 0);
  }
});
