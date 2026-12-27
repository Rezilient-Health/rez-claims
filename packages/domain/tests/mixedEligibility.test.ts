import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRoster, referenceTemplate, type EmployerChange } from '@rez-claims/contracts';
import { mixedEligibility } from '@rez-claims/domain';

const period = { start: '2026-01-01', end: '2026-12-31' };
const group = 'SYN-E';
const personId = 'a7c62795-ae89-41cd-a590-c1db66f7b563';
const plan = 'SYN-A';
const registration = {
  action: 'register_employer', group, issuer: 'SYN-ISS', revision: 0, roster: 'SYN-LAB-1',
} as const;
const coverage = {
  action: 'add_coverage', group, plan, ...period, eligibilityId: 'SYN-FAMILY',
  individual: 'SYN-ONE', personId, revision: 2,
} as const;
const route = {
  action: 'add_route', group, plan, ...period, revision: 1, system: 'SYN-X',
  location: 'SYN-Y', schedule: 'SYN-R', funding: 'SYN-F', contract: 'SYN-C',
} as const;
const history = [registration, route, coverage];
const claim = {
  memberId: 'SYN-M0', billingNpi: '0000000006',
  lines: [period.start, period.end].map((serviceDate, i) => ({
    serviceDate, lineNo: i + 1, sourceSegment: i + 4, codeSystem: 'SYN', code: 'VISIT',
    modifiers: [], units: '1', billedCents: 100, revenueCode: null,
  })),
};
function compare(rows: EmployerChange[] | null = history, records = parseRoster(referenceTemplate.roster)) {
  return mixedEligibility(rows, new Map([[registration.roster, { id: 'roster', sourceHash: 'a'.repeat(64), records }]]));
}

test('each service date requires exactly one matching enrollment and a consistent plan', () => {
  const first = { ...coverage, end: '2026-06-30' };
  const second = { ...coverage, start: '2026-07-01', plan: 'SYN-B' };
  assert.equal(compare(null)(claim, personId).outcome, 'History unavailable');
  assert.equal(compare()(claim, 'unknown').outcome, 'No coverage');
  assert.equal(compare([...history, second])(claim, personId).outcome, 'Overlapping coverage');
  const split = compare([registration, route, first, second])(claim, personId);
  assert.equal(split.outcome, 'Group or plan changed');
  assert.deepEqual(split.lines.map(l => l.plan), ['SYN-A','SYN-B']);
  assert.equal(compare([registration, route, first])(claim, personId).outcome, 'No coverage');
});

test('provider expiration affects only the later service and a single route never proves the site', () => {
  const result = compare()(claim, personId);
  assert.equal(result.outcome, 'Site required');
  assert.equal(result.owner, 'Claims Review');
  assert.ok(result.lines.every(l => l.routes === 1 && l.evidence?.providerListed));
  assert.equal(compare([registration, coverage])(claim, personId).outcome, 'No dated route');
  const records = parseRoster(referenceTemplate.roster);
  records.providers[0]!.end = '2026-12-30';
  const failed = compare(history, records)(claim, personId);
  assert.equal(failed.owner, 'Benefits');
  assert.deepEqual(failed.lines.map(l => l.evidence?.providerListed), [true, false]);
  assert.equal(failed.lines[1]?.issue, 'Eligibility check failed');
});

test('submitted group conflict cannot be resolved by a matching subscriber or roster', () => {
  const patient = { name: 'Test Example', birthDate: '2000-01-01', sex: 'Male',
    address: '100 Example Lane, Sample City, NC 00000' } as const;
  const result = compare()({ ...claim, syntheticParties: { patient, subscriber: patient,
    relationship: 'Self', subscriberId: 'SYN-SUB-12', groupNumber: 'SYN-GROUP-41',
    payer: 'Example Health Plan' } }, personId);
  assert.equal(result.outcome, 'Group conflict');
  assert.ok(result.lines.every(l => !l.evidence && !l.routes));
});

test('outdated roster blocks the affected date and leaves no route to site confirmation', () => {
  const roster = { ...referenceTemplate.roster, verifiedThrough: period.start };
  const result = compare(history, parseRoster(roster))(claim, personId);
  assert.equal(result.outcome, 'Roster update required');
  assert.equal(result.owner, 'Benefits');
  assert.equal(result.lines[0]?.routes, 1);
  assert.equal(result.lines[1]?.routes, undefined);
  assert.equal(result.lines[1]?.verifiedThrough, period.start);
  assert.equal(result.lines[1]?.providerReview, undefined);
  const missing = parseRoster(roster);
  missing.providers[0]!.end = period.start;
  const compound = compare(history, missing)(claim, personId);
  assert.equal(compound.outcome, 'Roster update required');
  assert.deepEqual(compound.lines.map(l => l.providerReview), [undefined, true]);
  assert.equal(compound.lines[1]?.routes, undefined);
  assert.equal(compound.lines[1]?.evidence, undefined);
  assert.throws(() => parseRoster({ ...roster, verifiedThrough: '2026-02-29' }));
});

test('Benefits sees only the affected patient’s nearest enrollment dates and overlap count', () => {
  const day = { ...claim, lines: [{ ...claim.lines[0]!, serviceDate: '2026-06-15' }] };
  const early = { ...coverage, end: '2026-06-14' };
  const later = { ...coverage, start: '2026-06-16' };
  const unrelated = { ...coverage, personId: '00000000-0000-4000-8000-000000000002' };
  const check = (terms: Extract<EmployerChange, {action: 'add_coverage'}>[], expected: object) => {
    const result = compare([registration, route, unrelated, ...terms])(day, personId);
    assert.equal(result.owner, 'Benefits');
    const line = result.lines[0]!;
    assert.equal(line.date, '2026-06-15');
    assert.deepEqual(line.enrollmentGap, expected);
    assert.ok(!line.routes && !line.evidence && !line.site && !line.group && !line.plan);
  };
  check([], { matches: 0 });
  check([early], { matches: 0, previousEnd: early.end });
  check([later], { matches: 0, nextStart: later.start });
  check([later, early, { ...early, end: '2026-02-01' }], {
    matches: 0, previousEnd: early.end, nextStart: later.start,
  });
  check([coverage, { ...coverage, group: 'SYN-B' }], { matches: 2 });
  assert.equal(compare(null)(day, personId).lines[0]!.enrollmentGap, undefined);
  const inclusive = compare()(claim, personId);
  assert.ok(inclusive.lines.every(l => l.evidence?.covered && !l.enrollmentGap));
});
