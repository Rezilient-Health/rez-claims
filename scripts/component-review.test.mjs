import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { testEligibilityReader } from '@rez-claims/db';
import { inspectComponents } from '@rez-claims/worker';
import { cases, specimen, mixed } from './wakemed-acceptance.mjs';
import { file } from './schedule-task-fixtures.mjs';
import { route } from './submission-fixtures.mjs';

const patientId = randomUUID(),
  receipt = randomUUID();
const organization = 'SYN-ORG',
  group = 'SYN-GROUP',
  plan = 'SYN-P',
  system = 'SYN-X',
  location = 'SYN-N',
  contract = 'SYN-C',
  funding = 'SYN-F',
  schedule = 'SYN-S',
  network = 'SYN-R1',
  roster = 'SYN-R',
  payer = 'SYN-PLAN',
  eligibilityVersion = 'SYN-E',
  engagementVersion = 'SYN-V',
  individual = 'SYN-A',
  eligibilityId = 'SYN-ROW';
const period = { start: '2026-12-01', end: '2026-12-10' };
const billing = '0000000006',
  rendering = '0000000014',
  attending = '0000000022';
const office = cases.find((c) => c.name === 'office');
function fixture(row = office, source = specimen(row), ordinal = 1) {
  const pb = row.base === 'office';
  const dependent = row.name === 'nicu';
  const subscriberId = dependent ? randomUUID() : patientId;
  const bytes = Buffer.from(
    String(source)
      .replace('XX*0000000007', 'XX*0000000030')
      .replaceAll(
        '~LX*1~',
        '~NM1*' +
          (pb ? '82' : '71') +
          '*1*EXAMPLE*TEST****XX*' +
          (pb ? rendering : attending) +
          '~LX*1~',
      )
      .replace(/SE\*(\d+)\*/, (_, n) => 'SE*' + (+n + (String(source).split('CLM*').length - 1)) + '*'),
  );
  const archive = createHash('sha256').update(bytes).digest('hex');
  const member = row.subscriber;
  const assignment = {
    enabled: true,
    archive,
    receipt,
    ordinal,
    organization,
    group,
    revision: 3,
    plan,
    system,
    location,
    contract,
    funding,
    schedule,
    network,
    roster,
    payer,
    issuer: 'SYN-I',
    reference: row.reference,
    claimId: randomUUID(),
    patientId,
    subscriberId,
    individual,
    eligibilityId,
    member,
    policyVersion: 'SYN-1',
    eligibilityVersion,
    engagementVersion,
    relationship: dependent ? 'pending-newborn' : 'self',
  };
  const history = [
    { action: 'register_employer', revision: 0, group, issuer: 'SYN-I', roster },
    {
      action: 'add_route',
      revision: 1,
      group,
      plan,
      system,
      location,
      contract,
      schedule,
      funding,
      ...period,
      comparison: { network, forms: 'BOTH', confirmed: true },
    },
    {
      action: 'add_coverage',
      revision: 2,
      group,
      plan,
      personId: patientId,
      eligibilityId,
      individual,
      ...period,
    },
  ];
  const evidence = {
    organization,
    group,
    eligibilityVersion,
    engagementVersion,
    verifiedThrough: period.end,
    rows: [
      {
        ...period,
        eligibilityId,
        patientId,
        subscriberId,
        individual,
        organization,
        group,
        plan,
        member,
        duplicate: false,
        dependent,
        status: 'covered',
      },
    ],
    engagement: [
      { ...period, patientId, organization, group, location, engaged: row.scenario !== 'SCN-01' },
    ],
  };
  const policy = {
    organization,
    group,
    plan,
    payer,
    system,
    location,
    revision: 'SYN-1',
    connector: 'SYN-CONNECT',
    funding,
    rules: [
      {
        ...period,
        form: pb ? '837P' : '837I',
        facility: pb ? '11' : '13',
        service: pb ? '99213' : '99283',
        revenue: pb ? '' : '0450',
        billing,
        clinician: pb ? rendering : attending,
        decision: row.name === 'ed' && row.scenario === 'SCN-07' ? 'bundled' : 'include',
      },
    ],
  };
  if (row.route === 'tpa') {
    Object.assign(policy.rules[0], {
      billing: '0000000030',
      decision: 'exclude',
      facility: row.name === 'weppa' ? '23' : pb ? '11' : '13',
      service: row.name === 'weppa' ? '99283' : pb ? '99213' : '',
      revenue: pb ? '' : '0250',
    });
  }
  const host = {
    assignment,
    policy,
    network: {
      organization,
      group,
      version: network,
      verifiedThrough: period.end,
      records: Object.entries({ billing, rendering, attending }).map(([role, npi]) => ({
        role,
        npi,
        ...period,
        participating: true,
      })),
    },
    directory: { employers: async () => ({ history: history.map((change) => ({ change })) }) },
    read: async () => evidence,
  };
  host.network.records.push({ role: 'billing', npi: '0000000030', ...period, participating: true });
  const inspect = () =>
    inspectComponents(
      host,
      {
        archiveMetadata: async (receipt_id) => ({
          receipt_id,
          archive_ref: archive + '.bin',
          sha256: archive,
          size: BigInt(bytes.length),
        }),
      },
      { readVerifiedArchive: async () => bytes },
      receipt,
      route,
    );
  return { host, evidence, assignment, policy, history, inspect };
}
for (const row of cases)
  test('Component decision ' + row.reference, async () => {
    const result = await fixture(row).inspect();
    assert.equal(result.paymentAllowed, false);
    const expected = {
      review: 'Verify contract pricing',
      absent: 'Request source correction',
      bundled: 'Verify bundled services',
      enrollment: 'Confirm newborn enrollment',
      provisional: 'Verify dated setup',
      tpa: 'Request source correction',
      contract: row.base === 'room' ? 'Verify dated setup' : 'Confirm component scope',
    };
    assert.equal(result.reason, expected[row.route]);
    assert.equal(result.status, row.route === 'review' ? 'compare' : 'held');
    assert.doesNotMatch(JSON.stringify(result), /SYN-M\d|EXAMPLE|JORDAN|SYN-ROW/);
  });
test('Independent mixed receipt scope binds payer and subscriber to each ordinal', async () => {
  const bytes = mixed('office');
  for (const [index, who] of ['GOOD', 'OUT'].entries()) {
    const f = fixture(
      { ...office, reference: 'SYN-WP-' + who, subscriber: 'SYN-' + who },
      bytes,
      index + 1,
    );
    if (index) f.evidence.rows = [];
    assert.equal((await f.inspect()).status, index ? 'held' : 'compare');
    f.assignment.member = index ? 'SYN-GOOD' : 'SYN-OUT';
    f.host.read = async () => assert.fail('must not read');
    assert.equal((await f.inspect()).reason, 'Review source assignment');
  }
});
test('Uncertain evidence, wrong scope and partial provider matches never select a connector', async () => {
  for (const mutate of [
    (f) => (f.host.assignment.enabled = false),
    (f) => (f.assignment.payer = 'SYN-OTHER'),
    (f) => (f.assignment.location = 'SYN-OTHER'),
    (f) => (f.assignment.archive = '0'.repeat(64)),
    (f) => (f.assignment.claimId = patientId),
    (f) => f.history.push({ ...f.history[2], group: 'SYN-OTHER' }),
    (f) => (f.history[2].individual = 'SYN-OTHER'),
    (f) => (f.history[1].schedule = 'SYN-DIFFERENT'),
    (f) => (f.history[1].comparison.forms = 'HB_OUTPATIENT'),
    (f) => (f.evidence.rows[0].start = '2026-12-09'),
    (f) => (f.evidence.rows[0].end = '2026-12-07'),
    (f) => f.evidence.rows.push(f.evidence.rows[0]),
    (f) => (f.evidence.rows[0].duplicate = true),
    (f) => (f.evidence.rows[0].subscriberId = randomUUID()),
    (f) => (f.evidence.rows[0].dependent = true),
    (f) => (f.evidence.rows[0].status = 'inactive'),
    (f) => (f.evidence.engagement = []),
    (f) => (f.evidence.rows[0].organization = 'SYN-OTHER'),
    (f) => (f.evidence.engagement[0].location = 'SYN-OTHER'),
    (f) => (f.evidence.verifiedThrough = '2026-12-07'),
    (f) => (f.evidence.eligibilityVersion = 'SYN-OLD'),
    (f) =>
      (f.host.read = async () => {
        throw Error('offline');
      }),
    (f) => (f.host.network.records[1].participating = false),
    (f) => f.policy.rules.push(f.policy.rules[0]),
    (f) => (f.policy.funding = 'SYN-OTHER'),
    (f) => (f.policy.organization = 'SYN-OTHER'),
    (f) => (f.policy.payer = 'SYN-OTHER'),
  ]) {
    const f = fixture();
    mutate(f);
    const result = await f.inspect();
    assert.equal(result.status, 'held', String(mutate));
    assert.equal(result.connector, undefined);
  }
  const f = fixture();
  f.policy.rules.push({ ...f.policy.rules[0], decision: 'exclude' });
  assert.equal((await f.inspect()).reason, 'Request source correction');
});

test('Scoped eligibility reader rolls back, limits fields and preserves history after expiration', async () => {
  const f = fixture();
  const id = randomUUID();
  const config = {
    organization,
    group,
    plan,
    organizationId: randomUUID(),
    healthPlanId: randomUUID(),
    sourceId: randomUUID(),
    tpaId: randomUUID(),
    eligibilityVersion,
    engagementVersion,
    verifiedThrough: period.end,
    engagement: f.evidence.engagement,
    identities: [{ id, eligibilityId, patientId, subscriberId: patientId, individual }],
    self: 'SELF',
    dependent: 'CHILD',
    covered: 'ACTIVE',
    dayBoundary: 'inclusive-midnight',
  };
  const record = {
    id,
    dependency_code: 'SELF',
    insurance_member_id: f.assignment.member,
    status: 'ACTIVE',
    duplicate: false,
    first_day: '2026-01-01',
    last_day: '2026-12-08',
  };
  const queries = [];
  let rows = [record],
    discarded;
  const pool = {
    connect: async () => ({
      query: async (sql, params) => {
        queries.push(sql.trim());
        if (params) {
          assert.deepEqual(params, [
            config.organizationId,
            group,
            config.healthPlanId,
            config.sourceId,
            config.tpaId,
            f.assignment.member,
          ]);
          assert.doesNotMatch(
            sql,
            /name|email|phone|address|claimed_by|mpi_processed|current_date|select\s+\*/i,
          );
        }
        return { rows };
      },
      release: (discard) => {
        discarded = discard;
      },
    }),
  };
  f.host.read = testEligibilityReader(pool, config);
  assert.equal((await f.inspect()).status, 'compare');
  assert.equal(queries.length, 3);
  assert.match(queries[0], /READ ONLY/);
  assert.equal(queries.at(-1), 'ROLLBACK');
  assert.equal(discarded, false);
  for (const patch of [
    { first_day: null },
    { last_day: null },
    { id: randomUUID() },
    { dependency_code: 'UNKNOWN' },
    { duplicate: true },
  ]) {
    rows = [{ ...record, ...patch }];
    assert.equal((await f.inspect()).status, 'held');
    assert.equal(queries.at(-1), 'ROLLBACK');
  }
  const before = queries.length;
  await assert.rejects(f.host.read({ ...f.assignment, group: 'SYN-OTHER' }), /UNVERIFIED_SCOPE/);
  assert.equal(queries.length, before);
});

test('Same employer across two systems requires the assigned route, with no first-match fallback', async () => {
  const f = fixture();
  f.history.push({ ...f.history[1], revision: 3, system: 'SYN-B', schedule: 'SYN-SECOND' });
  f.assignment.revision++;
  assert.equal((await f.inspect()).schedule, 'SYN-S');
  f.assignment.system = 'SYN-B';
  f.policy.system = 'SYN-B';
  assert.equal((await f.inspect()).status, 'held');
  f.assignment.schedule = 'SYN-SECOND';
  assert.equal((await f.inspect()).schedule, 'SYN-SECOND');
});

test('Dependent coverage must bind to the assigned child even with the same member number', async () => {
  const data = Buffer.from(String(file('dependent')).replace('XX*SYN-PROVIDER', 'XX*' + billing));
  const reference = String(data).split('CLM*')[1].split('*')[0];
  const f = fixture({ ...office, reference, subscriber: 'SYN-SUB' }, data);
  const parent = randomUUID();
  f.assignment.relationship = 'dependent';
  f.assignment.subscriberId = parent;
  Object.assign(f.evidence.rows[0], { subscriberId: parent, dependent: true });
  f.evidence.rows.push({
    ...f.evidence.rows[0],
    patientId: parent,
    individual: 'SYN-ADULT',
    dependent: false,
  });
  assert.equal((await f.inspect()).status, 'compare');
  f.evidence.rows.shift();
  assert.equal((await f.inspect()).reason, 'Verify individual coverage');
});

test('Retroactive assignment needs matching new evidence and preserves the original result', async () => {
  const f = fixture();
  f.evidence.rows[0].end = '2026-12-07';
  const original = await f.inspect();
  assert.equal(original.status, 'held');
  f.evidence.rows[0].end = '2026-12-08';
  f.evidence.eligibilityVersion = 'SYN-UPDATED';
  assert.equal((await f.inspect()).status, 'held');
  f.assignment.eligibilityVersion = 'SYN-UPDATED';
  assert.equal((await f.inspect()).status, 'compare');
  assert.equal(original.evidence.eligibility, 'SYN-E');
});
test('An exclusion on a second line holds the complete claim', async () => {
  const data = Buffer.from(String(file('multiple')).replace('XX*SYN-PROVIDER', 'XX*' + billing));
  const reference = String(data).split('CLM*')[1].split('*')[0];
  const f = fixture({ ...office, reference, subscriber: 'SYN-SUB' }, data);
  f.policy.rules.push({ ...f.policy.rules[0], service: '71046', decision: 'exclude' });
  const result = await f.inspect();
  assert.equal(result.reason, 'Request source correction');
  assert.equal(result.connector, undefined);
  assert.deepEqual(
    result.lines.map((l) => l.decision),
    ['include', 'exclude'],
  );
});

import { previewContract } from '@rez-claims/worker';
test('Contract preview binds approved comparison to the archived services and independent review', async () => {
  const row = cases.find((x) => x.route === 'review');
  const components = await fixture(row).inspect();
  const match = { code: '99213', modifiers: [], site: '11', drg: '', revenue: '' };
  const scope = {
    organization,
    group,
    plan,
    schedule,
    setting: 'PB',
    revision: 'SYN-A',
    planRevision: 'SYN-B',
  };
  const period = { start: '2026-01-01', end: '2026-12-31' };
  const sources = ['a'.repeat(64), 'b'.repeat(64)];
  const source = JSON.stringify({
    format: 'schedule-review-v1',
    sources,
    rows: [
      {
        sheet: 'Test',
        section: 'Professional',
        row: 1,
        flags: [],
        fields: ['99213', '', 'Office', '10', '8'],
      },
    ],
  });
  const terms = JSON.stringify({
    ...scope,
    ...period,
    sourceHashes: sources,
    rounding: 'extended-half-up',
    aboveBilled: 'hold',
    stopLoss: 'disabled',
    benefits: { individual: 0, family: 0, memberBps: 0, hsa: false },
    rules: [
      {
        ...match,
        ...period,
        id: 'SYN-1',
        rank: 1,
        fallback: false,
        method: { kind: 'professional', column: 'office', row: 1 },
      },
    ],
  });
  const encounter = JSON.stringify({
    ...scope,
    claim: row.reference,
    member: 'Subscriber',
    opening: [{ year: 2026, Subscriber: 0, Dependent: 0 }],
    lines: [
      {
        ...match,
        line: 1,
        date: '2026-12-08',
        billed: 10025,
        units: 1,
        basis: 'units',
        carveOut: false,
      },
    ],
  });
  const hash = (s) => createHash('sha256').update(s).digest('hex');
  const record = {
    author: 'SYN-A',
    reviewer: 'SYN-R',
    state: 'held',
    decision: 'approved-for-comparison',
    source: hash(source),
    terms: hash(terms),
    encounter: hash(encounter),
    components: hash(JSON.stringify(components)),
  };
  const check = (patch = {}, a = source, b = terms, c = encounter, d = components) =>
    previewContract({ ...record, ...patch }, a, b, c, d);
  assert.equal(check().payable, row.expectedCents, check().reason);
  assert.equal(check().paymentAllowed, false);
  for (const patch of [
    { state: 'paid' },
    { state: 'reserved' },
    { reviewer: record.author },
    { decision: 'proposed' },
  ])
    assert.equal(check(patch).status, 'held');
  assert.equal(check({}, source + ' ').status, 'held');
  assert.equal(check({}, source, terms + ' ').status, 'held');
  assert.equal(
    check({}, source, terms, encounter, { ...components, payer: 'SYN-OTHER' }).status,
    'held',
  );
  const changed = encounter.replace('10025', '10026');
  assert.equal(
    check({ encounter: hash(changed) }, source, terms, changed).reason,
    'Verify original services',
  );
});
