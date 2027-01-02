import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Roster, submissionTasks } from '@rez-claims/contracts';
import { inspectTestSubmissions } from '@rez-claims/x12';
import { checkEligibility, reviewMisroute, submissionGate } from '@rez-claims/domain';
import { library, policy, schedule } from './schedule-task-fixtures.mjs';
import { guide, evaluate } from './analysis/guided.mjs';
import { cases, mixed, specimen } from './wakemed-acceptance.mjs';

import { wakeMed } from './wakemed-group.mjs';
const employer = wakeMed.organization;
const period = { start: '2026-01-01', end: '2026-12-31' };
function coverage(item, memberId, options = {}) {
  const records = Roster.parse({
    verifiedThrough: options.through ?? period.end,
    employers: [{ employer, ...period }],
    providers: [{ provider: 'SYN-HB', npi: '0000000006', ...period }],
    members: ['GOOD', 'M01', 'M02', 'M03', 'M04', 'M05', 'M06', 'M07', 'M08', 'DEPENDENT'].map((id) => ({
      member: 'SYN-' + id,
      employer,
      engaged: id === 'M01' ? 'N' : 'Y',
      raleigh: 'Y',
      ...period,
      ...(id === 'GOOD' ? options.record : {}),
    })),
  });
  return checkEligibility(
    { records, id: 'SYN-UAT', sourceHash: 'a'.repeat(64) },
    {
      memberId,
      employerId: options.employer ?? employer,
      billingNpi: item.billingNpi,
      serviceDates: item.lines.flatMap((l) =>
        l.dates.map((d) => d.replace(/^(....)(..)(..)$/, '$1-$2-$3')),
      ),
    },
  ).holds;
}
const parse = (data) => inspectTestSubmissions(data, 'SYN-PLAN');
const read = (row) => parse(specimen(row))[0];
const allowList = ['SCN-02/included', 'SCN-03A/office', 'SCN-06/ed', 'SCN-06/included'];
// Exercise every task derived from the parsed file. Inject evidence states at the
// policy boundary. No model receives raw claim data or gains payment authority.
function verifyPilotRoutes(item) {
  const tasks = submissionTasks(item, library);
  const before = structuredClone(tasks);
  for (const task of [tasks.primary, ...tasks.remaining]) {
    const { key, evidence, owner } = task;
    assert.ok(evidence.length && owner && task.next && task.missing);
    for (const state of ['missing', 'interpret', 'confirmed']) {
      const input = {
        current: true,
        authorized: true,
        inspected: false,
        pending: false,
        facts: evidence.map((_, i) => (i === 0 ? state : 'confirmed')),
      };
      const manual = guide(key, { ...input, enabled: false });
      const assisted = { ...input, enabled: true };
      const route = guide(key, assisted);
      assert.equal(manual.owner, owner);
      assert.equal(route.owner, owner);
      assert.deepEqual(route.manual ?? route, manual);
      assert.equal(guide(key, { ...assisted, authorized: false }).kind, 'WAIT_FOR_OWNER');
      assert.equal(guide(key, { ...assisted, current: false }).kind, 'REFRESH');
      if (state === 'missing') {
        assert.deepEqual(route.gaps, [evidence[0]]);
        assert.equal(route.action, task.missing);
      }
      if (state === 'confirmed') assert.equal(route.action, task.next);
      if (route.kind === 'COMPARE') {
        assert.deepEqual(evaluate(key, assisted, { action: 'pay' }), manual);
        const response = {
          finding: 'SUPPORTS',
          citations: evidence.map((_, i) => i + 1),
          gaps: [],
        };
        assert.equal(evaluate(key, assisted, response).kind, 'HUMAN_REVIEW');
      }
    }
  }
  assert.deepEqual(tasks, before);
  assert.equal(tasks.paymentAllowed, false);
  return tasks;
}

for (const row of cases) {
  const id = row.scenario + '/' + row.name;
  test(id, () => {
    const bytes = specimen(row);
    const items = parse(bytes);
    assert.equal(items.length, 1);
    const [item] = items;
    assert.equal(item.reference, row.reference);
    assert.deepEqual(item.issues, []);
    assert.equal(item.form, row.base === 'office' ? '837P' : '837I');
    assert.equal(item.cents, row.name === 'stop-loss' ? 9999999 : 10025);
    assert.ok(bytes.includes('*MI*' + row.subscriber + '~'));
    assert.equal(item.group, 'SYN-GROUP');
    const [line] = item.lines;
    assert.equal(line.revenue || [line.code, ...line.modifiers].join(':'), row.service);
    const patient = item.dependent ? 'SYN-NEWBORN' : row.subscriber;
    const holds = coverage(item, patient);
    assert.deepEqual(
      holds,
      {
        absent: ['NOT_ELIGIBLE_ON_DOS'],
        tpa: ['PROVIDER_NOT_ON_LIST'],
        enrollment: ['MEMBER_NOT_FOUND'],
      }[row.route] ?? [],
    );
    const tasks = verifyPilotRoutes(item);
    assert.equal(submissionGate(item, tasks, null, null).paymentAllowed, false);
    const gate = submissionGate(item, tasks, { ...policy, organization: employer }, schedule);
    assert.equal(gate.paymentAllowed, false);
    if (allowList.includes(id)) {
      assert.equal(row.route, 'review');
      assert.equal(gate.reason, 'VERIFY_SCHEDULE');
      assert.deepEqual(
        gate.matches.map((m) => m.allowedCents),
        [row.expectedCents],
      );
      assert.equal(item.cents - row.expectedCents, 9025);
    } else {
      assert.equal(row.expectedCents, null);
      if (['contract', 'provisional', 'enrollment'].includes(row.route))
        assert.ok(['PROCESSING_DISABLED', 'RATE_MISSING', 'SPECIAL_REVIEW'].includes(gate.reason));
    }
  });
}
test('Routing expectations preserve separate episodes, absent inputs and bundled charges', () => {
  const find = (id, name) => cases.find((r) => r.scenario === 'SCN-' + id && r.name === name);
  const manifest = cases.filter((r) => !['absent', 'tpa'].includes(r.route));
  assert.deepEqual(
    manifest.filter((r) => r.scenario === 'SCN-01'),
    [],
  );
  assert.deepEqual(
    cases.filter((r) => r.route === 'tpa').map((r) => r.reference),
    ['SYN-02-EXCLUDED', 'SYN-04-EXCLUDED', 'SYN-06-WEPPA', 'SYN-07-WEPPA'],
  );
  assert.equal(new Set(cases.map((r) => String(specimen(r)).split('*')[13])).size, cases.length);
  const office = find('03A', 'office'),
    pb = find('03B', 'ct-pb'),
    hb = find('03B', 'ct-hb');
  assert.equal(office.subscriber, pb.subscriber);
  assert.notEqual(office.encounter, pb.encounter);
  assert.notDeepEqual(read(office).lines[0].dates, read(pb).lines[0].dates);
  assert.equal(pb.encounter, hb.encounter);
  assert.notEqual(read(pb).reference, read(hb).reference);
  const mother = find('05', 'delivery'),
    baby = find('05', 'nicu');
  assert.equal(mother.subscriber, baby.subscriber);
  assert.equal(read(baby).dependent, true);
  assert.deepEqual(coverage(read(baby), mother.subscriber), []);
  assert.deepEqual(coverage(read(baby), 'SYN-NEWBORN'), ['MEMBER_NOT_FOUND']);
  assert.equal(find('07', 'ed').encounter, find('07', 'admit').encounter);
  assert.equal(find('07', 'ed').route, 'bundled');
  assert.equal(read(find('08', 'per-diem')).lines[0].units, '2');
  assert.ok(specimen(find('08', 'drg')).includes('HI*DR:999~'));
});

const review = {
  stage: 'pending',
  role: 'benefits',
  confirmed: true,
  eligibility: 'outside-all-groups',
  feedCurrent: true,
  dependentChecked: true,
  routingVerified: true,
  datedMembershipChecked: true,
  decisionTime: 100,
  responseDeadline: 110,
  agreement: {
    revision: 'SYN-1',
    codes: ['TEST'],
    ownership: true,
    timing: true,
    correction: true,
    rerouting: true,
    acceptedClaimPolicy: true,
  },
};
function expectReview(changes, next) {
  assert.deepEqual(reviewMisroute({ ...review, ...changes }), {
    next,
    paymentAllowed: false,
    release835: false,
    sendResponse: false,
  });
}
for (const form of ['office', 'outpatient'])
  test('WP-01 mixed ' + form, () => {
    const data = mixed(form);
    const claims = parse(data);
    assert.deepEqual(
      claims.map((c) => c.reference),
      ['SYN-WP-GOOD', 'SYN-WP-OUT'],
    );
    const members = Array.from(String(data).matchAll(/\*MI\*([^~]+)~/g), (m) => m[1]);
    assert.deepEqual(
      claims.map((item, i) => coverage(item, members[i])),
      [[], ['MEMBER_NOT_FOUND']],
    );
    assert.ok(claims.every((i) => !i.issues.length && i.form === (form === 'office' ? '837P' : '837I')));
    for (const item of claims) verifyPilotRoutes(item);
    const decide = (confirmedOutside) =>
      claims.map((item, index) => {
        const holds = coverage(item, members[index]);
        const eligibility = !holds.length
          ? 'active'
          : confirmedOutside.has(item.reference)
            ? 'outside-all-groups'
            : 'unverified';
        return reviewMisroute({ ...review, eligibility }).next;
      });
    assert.deepEqual(decide(new Set()), ['RESUME_INTAKE', 'REVIEW_COVERAGE']);
    assert.deepEqual(decide(new Set(['SYN-WP-OUT'])), ['RESUME_INTAKE', 'PROPOSE_277CA']);
    expectReview({ agreement: undefined }, 'CONFIRM_POLICY');
    expectReview({}, 'PROPOSE_277CA');
    const [good] = claims;
    for (const options of [
      { through: '2026-12-07' },
      { employer: 'SYN-OTHER' },
      { record: { end: '2026-12-07' } },
    ])
      assert.deepEqual(coverage(good, members[0], options), ['NOT_ELIGIBLE_ON_DOS']);
    assert.deepEqual(coverage(good, 'SYN-DEPENDENT'), []);
  });
test('WP-01 holds, agreement boundaries and final responses', () => {
  for (const field of [
    'confirmed',
    'feedCurrent',
    'dependentChecked',
    'routingVerified',
    'datedMembershipChecked',
  ])
    expectReview({ [field]: false }, 'VERIFY_ROUTE');
  for (const field of Object.keys(review.agreement))
    expectReview(
      {
        agreement: {
          ...review.agreement,
          [field]: field === 'revision' ? ' ' : field === 'codes' ? [] : false,
        },
      },
      'CONFIRM_POLICY',
    );
  for (const codes of [null, [' '], [null], new Array(1)])
    expectReview({ agreement: { ...review.agreement, codes } }, 'CONFIRM_POLICY');
  expectReview({ role: 'other' }, 'VERIFY_ROUTE');
  expectReview({ role: 'reviewer' }, 'PROPOSE_277CA');
  expectReview({ decisionTime: 110 }, 'ESCALATE_DEADLINE');
  expectReview({ stage: 'accepted' }, 'POST_ACCEPTANCE_REVIEW');
  expectReview({ stage: 'rejected' }, 'PRESERVE_REJECTION');
  expectReview({ eligibility: 'inactive' }, 'REVIEW_COVERAGE');
});
