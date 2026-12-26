import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syntheticRouter, syntheticSetupGaps, localLine } from '@rez-claims/domain';

const year = { start: '2026-01-01', end: '2026-12-31' };
const subscriber = {
  ...year,
  issuer: 'SYN-I',
  group: 'SYN-A',
  eligibilityId: 'SYN-FAMILY',
  individual: 'SYN-01',
  person: 'SYN-P1',
  plan: 'SYN-BASIC',
  enrollment: 'SYN-E1',
  end: '2026-06-30',
};
const dependent = { ...subscriber, individual: 'SYN-02', person: 'SYN-P2', enrollment: 'SYN-E2' };
const renewed = {
  ...subscriber,
  ...year,
  start: '2026-07-01',
  eligibilityId: 'SYN-NEW',
  enrollment: 'SYN-E3',
  plan: 'SYN-PLUS',
};
const other = { ...subscriber, group: 'SYN-B', person: 'SYN-P3', enrollment: 'SYN-E4' };
const north = {
  ...year,
  group: 'SYN-A',
  plan: 'SYN-BASIC',
  system: 'SYN-X',
  location: 'SYN-NORTH',
  contract: 'SYN-AX',
  schedule: 'SYN-V1',
  funding: 'SYN-FA',
};
const south = {
  ...north,
  system: 'SYN-Y',
  location: 'SYN-SOUTH',
  contract: 'SYN-AY',
  schedule: 'SYN-V2',
};
const routes = [
  north,
  south,
  { ...north, group: 'SYN-B', contract: 'SYN-BX', schedule: 'SYN-V3', funding: 'SYN-FB' },
  { ...south, plan: 'SYN-PLUS', schedule: 'SYN-V4' },
];
const enrollments = [subscriber, dependent, renewed, other];
const resolve = syntheticRouter({ enrollments, routes });
const claim = {
  issuer: 'SYN-I',
  group: 'SYN-A',
  eligibilityId: 'SYN-FAMILY',
  individual: 'SYN-01',
  system: 'SYN-X',
  location: 'SYN-NORTH',
  serviceDates: ['2026-06-30'],
};
const second = { ...claim, system: 'SYN-Y', location: 'SYN-SOUTH' };
const assertHeld = (result: ReturnType<typeof resolve>, reason: string) => {
  assert.equal(result.status, 'held');
  assert.equal(result.reason, reason);
  assert.ok(!('lines' in result));
};
function matched(request: unknown) {
  const result = resolve(request);
  assert.equal(result.status, 'matched');
  return result.lines[0]!;
}
test('ID-01 renewal preserves the person, original evidence and deterministic replay', () => {
  const before = matched(claim);
  const after = matched({ ...second, eligibilityId: 'SYN-NEW', serviceDates: ['2026-07-01'] });
  assert.equal(before.person, after.person);
  assert.equal(after.enrollment, 'SYN-E3');
  assert.equal(before.enrollment, 'SYN-E1');
  assert.equal(after.schedule, 'SYN-V4');
  assert.deepEqual(matched(claim), before);
});
test('ID-02 and ID-03 shared family identifiers, conflicting evidence and reused IDs', () => {
  assert.equal(matched({ ...claim, individual: 'SYN-02' }).person, 'SYN-P2');
  assert.equal(matched({ ...claim, group: 'SYN-B' }).person, 'SYN-P3');
  assertHeld(resolve({ ...claim, individual: undefined }), 'IDENTITY_INCOMPLETE');
  assertHeld(resolve({ ...claim, issuer: undefined }), 'IDENTITY_INCOMPLETE');
  assertHeld(resolve({ ...claim, verifiedPerson: 'SYN-P3' }), 'IDENTITY_CONFLICT');
  assertHeld(resolve({ ...claim, group: 'SYN-B', individual: 'SYN-02' }), 'PERSON_UNVERIFIED');
  assertHeld(
    syntheticRouter({ routes, enrollments: [...enrollments, { ...subscriber, person: 'SYN-P4' }] })(
      claim,
    ),
    'ENROLLMENT_AMBIGUOUS',
  );
});
test('ID-04 compare eligibility, individual and corroborated identity against labeled people', (t) => {
  // Offline counterfactual only. Never pass the expected person to the router.
  const groupB = { ...claim, group: 'SYN-B' };
  const cases = [
    ['Subscriber', claim, 'SYN-P1', 'SYN-P1', ['ambiguous', 'correct', 'correct']],
    ['Dependent', { ...claim, individual: 'SYN-02' }, 'SYN-P2', 'SYN-P2', ['ambiguous', 'correct', 'correct']],
    ['Other group', groupB, 'SYN-P3', 'SYN-P3', ['correct', 'correct', 'correct']],
    ['Renewal', { ...second, eligibilityId: 'SYN-NEW', serviceDates: ['2026-07-01'] },
      'SYN-P1', 'SYN-P1', ['correct', 'correct', 'correct']],
    ['Missing discriminator', { ...groupB, individual: undefined },
      'SYN-P3', 'SYN-P3', ['correct', 'missed', 'missed']],
    ['Family number only', { ...claim, individual: undefined },
      'SYN-P2', 'SYN-P2', ['ambiguous', 'missed', 'missed']],
    // The submitter supplied the subscriber discriminator on a dependent encounter.
    ['Misattributed dependent', claim, 'SYN-P2', 'SYN-P2', ['ambiguous', 'wrong', 'conflict']],
    // Independent evidence can also disagree with a correct roster link.
    ['Conflicting confirmation', groupB, 'SYN-P3', 'SYN-P4', ['correct', 'correct', 'conflict']],
    // A unique eligible subscriber cannot establish coverage for an unenrolled dependent.
    ['Unenrolled dependent', { ...groupB, individual: 'SYN-02' },
      null, 'SYN-P4', ['wrong', 'held', 'held']],
  ] as const;
  const originalCounts: number[][] = [];
  const totals = Array.from({ length: 3 }, () => ({
    correct: 0, wrong: 0, missed: 0, ambiguous: 0, conflict: 0, held: 0,
  }));
  for (const [label, input, truth, independent, expected] of cases) {
    const date = input.serviceDates[0]!;
    const eligible = enrollments.filter(e => e.group === input.group && e.issuer === input.issuer &&
      e.eligibilityId === input.eligibilityId && e.start <= date && date <= e.end);
    const score = (person?: string) => person === undefined
      ? truth === null ? 'held' : 'missed'
      : person === truth ? 'correct' : 'wrong';
    const assess = (result: ReturnType<typeof resolve>) => {
      const line = result.status === 'held' ? result.evidence[0]! : result.lines[0]!;
      assert.equal(line.rosterMatches, eligible.length, label);
      assert.equal(line.individualMatches, eligible.filter(e => e.individual === input.individual).length, label);
      if (result.status === 'matched') return score(result.lines[0]!.person);
      if (result.reason === 'IDENTITY_CONFLICT') return 'conflict';
      if (result.reason === 'ENROLLMENT_AMBIGUOUS') return 'ambiguous';
      assert.ok(['IDENTITY_INCOMPLETE', 'PERSON_UNVERIFIED'].includes(result.reason), label);
      return score();
    };
    const individual = resolve(input);
    if (originalCounts.length < 3) {
      assert.equal(individual.status, 'matched');
      const { rosterMatches, individualMatches } = individual.lines[0]!;
      originalCounts.push([rosterMatches, individualMatches]);
    }
    const outcomes = [
      eligible.length > 1 ? 'ambiguous' : score(eligible[0]?.person),
      assess(individual),
      assess(resolve({ ...input, verifiedPerson: independent })),
    ] as const;
    assert.deepEqual(outcomes, expected, label);
    outcomes.forEach((outcome, index) => totals[index]![outcome]++);
    t.diagnostic(label + ' · ' + outcomes.join(' / '));
  }
  assert.deepEqual(originalCounts, [[2, 1], [2, 1], [1, 1]]);
  assert.deepEqual(totals, [
    { correct: 4, wrong: 1, missed: 0, ambiguous: 4, conflict: 0, held: 0 },
    { correct: 5, wrong: 1, missed: 2, ambiguous: 0, conflict: 0, held: 1 },
    { correct: 4, wrong: 0, missed: 2, ambiguous: 0, conflict: 2, held: 1 },
  ]);
  t.diagnostic(JSON.stringify({ eligibility: totals[0], individual: totals[1], corroborated: totals[2] }));
});
test('GR-01 mixed file selects independent contracts, funding and synthetic line prices', () => {
  const expectedRates: Record<string, number> = { 'SYN-V1': 100, 'SYN-V2': 200, 'SYN-V3': 300 };
  const actual = [claim, second, { ...claim, group: 'SYN-B' }].map((request) => {
    const line = matched(request);
    const price = localLine(
      { type: '837P', billType: null },
      {
        lineNo: 1,
        sourceSegment: 2,
        codeSystem: 'SYN',
        code: 'VISIT',
        modifiers: [],
        revenueCode: null,
        serviceDate: line.date,
        billedCents: 500,
        units: '1',
      },
      {
        id: line.schedule,
        effective_from: new Date(year.start),
        effective_through: new Date(year.end),
        entries: [
          {
            entry_id: line.schedule,
            code_system: 'SYN',
            code_start: 'VISIT',
            code_end: 'VISIT',
            setting: 'PROFESSIONAL',
            modifiers: [],
            basis: 'PER_UNIT',
            rate_cents: expectedRates[line.schedule]!,
            percent_bps: null,
          },
        ],
      },
    );
    return [line.contract, price.entryId, line.funding, price.paid];
  });
  assert.deepEqual(actual, [
    ['SYN-AX', 'SYN-V1', 'SYN-FA', 100],
    ['SYN-AY', 'SYN-V2', 'SYN-FA', 200],
    ['SYN-BX', 'SYN-V3', 'SYN-FB', 300],
  ]);
});
test('GR-02 service date boundaries, conflicting routes and partial matches stop the whole claim', () => {
  assertHeld(resolve({ ...claim, location: 'SYN-SOUTH' }), 'ROUTE_MISSING');
  assertHeld(
    resolve({ ...claim, serviceDates: ['2026-06-30', '2026-07-01'] }),
    'NO_ACTIVE_ENROLLMENT',
  );
  assertHeld(
    syntheticRouter({ enrollments, routes: [...routes, { ...north, schedule: 'SYN-V5' }] })(claim),
    'ROUTE_AMBIGUOUS',
  );
  const later = { ...north, start: '2026-06-01', funding: 'SYN-F2' };
  const split = syntheticRouter({ enrollments, routes: [later, { ...north, end: '2026-05-31' }] });
  assertHeld(split({ ...claim, serviceDates: ['2026-05-31', '2026-06-01'] }), 'FUNDING_CHANGED');
  assert.throws(() => resolve({ ...claim, serviceDates: ['2026-02-30'] }));
  assert.throws(() => resolve({ ...claim, group: 'unscoped' }));
});
test('GR-03 check onboarding prerequisites without activating a group', () => {
  const setup = {
    group: 'SYN-A',
    plan: 'SYN-BASIC',
    roster: 'SYN-R',
    schedule: 'SYN-V1',
    funding: 'SYN-FA',
    reportingGroup: 'SYN-A',
  };
  assert.deepEqual(syntheticSetupGaps(setup, 'admin'), []);
  for (const key of ['plan', 'roster', 'schedule', 'funding', 'reportingGroup'])
    assert.deepEqual(syntheticSetupGaps({ ...setup, [key]: undefined }, 'admin'), [key]);
  assert.deepEqual(syntheticSetupGaps({ ...setup, reportingGroup: 'SYN-B' }, 'admin'), [
    'reportingGroup',
  ]);
  assert.deepEqual(syntheticSetupGaps(setup, 'reviewer'), ['permission']);
});
