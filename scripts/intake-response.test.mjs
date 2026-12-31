import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeTestReply, verifyTestReply } from '@rez-claims/x12';

const address = {
  sender: 'SYN-PARTNER',
  receiver: 'SYN-REZ',
  senderGs: 'SYN-INBOX',
  receiverGs: 'SYN-CLAIMS',
  original: '000042001',
  date: '261218',
  time: '1200',
  control: '000080010',
  generated: '202612181201',
};
function exercise(r, pairs) {
  const bytes = encodeTestReply(address, r);
  assert.equal(verifyTestReply(bytes, address, r).releaseAllowed, false);
  const text = Buffer.from(bytes).toString('ascii');
  for (const [old, next] of [
    ...pairs,
    ['*T*:~', '*P*:~'],
    ['000080010', '000080011'],
    ['SYN-REZ', 'SYN-XYZ'],
    ['*1201*', '*1101*'],
  ]) {
    const altered = text.replace(old, next);
    assert.notEqual(altered, text);
    assert.throws(() => verifyTestReply(Buffer.from(altered), address, r));
  }
  assert.throws(() => verifyTestReply(Buffer.from(text + 'TA1*1~'), address, r));
  return text;
}
test('Interchange reply echoes source time and control without a functional group', () => {
  for (const reason of ['000', '001', '025']) {
    const status = reason === '000' ? 'A' : 'R';
    const text = exercise({ kind: 'TA1', reason }, [
      ['*261218*1200*', '*261217*1200*'],
      ['IEA*0', 'IEA*1'],
    ]);
    assert.ok(text.endsWith('TA1*000042001*261218*1200*' + status + '*' + reason + '~IEA*0*000080010~'));
  }
});
for (const guide of ['005010X222A1', '005010X223A2'])
  test('Functional acceptance, partial and rejection for ' + guide, () => {
    for (const [status, transactions, accepted] of [
      ['A', [{ control: '0001' }], 1],
      ['P', [{ control: '0001' }, { control: '0002', missingChargeAt: 17 }], 1],
      ['R', [{ control: '0001', missingChargeAt: 17 }], 0],
    ]) {
      const errors =
        status === 'A'
          ? []
          : [
              ['IK4*2', 'IK4*3'],
              ['CLM*17', 'CLM*18'],
            ];
      const text = exercise({ kind: '999', source: { group: '12', guide, transactions } }, [
        ['AK1*HC*12', 'AK1*HC*13'],
        ['AK2*837*0001', 'AK2*837*0003'],
        ['AK9*' + status, 'AK9*E'],
        ...errors,
      ]);
      const count = transactions.length;
      assert.ok(text.includes(['AK9', status, count, count, accepted].join('*') + '~'));
    }
  });
const item = {
  reference: 'SYN-A',
  member: 'SYN-M',
  provider: '0000000006',
  status: 'accepted',
  start: '20261208',
  end: '20261208',
  cents: 10025,
};
test('Claim acknowledgment preserves individual controls, provider hierarchy, dollars and stage', () => {
  const claims = [
    item,
    { ...item, reference: 'SYN-B', status: 'wrong-payer', cents: 700 },
    {
      ...item,
      reference: 'SYN-C',
      provider: '0000000007',
      status: 'identifier',
      member: '',
      cents: 103,
    },
  ];
  const text = exercise({ kind: '277CA', batch: 'SYN-BATCH', claims }, [
    ['A3:116', 'A3:28'],
    ['A6:755:IL', 'A6:755'],
    ['HL*4*3', 'HL*4*2'],
    ['TRN*2*SYN-B', 'TRN*2*SYN-A'],
    ['QTY*AA*2', 'QTY*AA*1'],
    ['AMT*YY*8.03', 'AMT*YY*8.04'],
    ['*U*7.00', '*WQ*7.00'],
    ['*0000000007', '*0000000006'],
    ['*100.25', '*100.24'],
    ['SE*', 'SE*1'],
  ]);
  assert.match(text, /TRN\*2\*SYN-A~STC\*A2:20:PR\*20261218\*WQ\*100.25~/);
  assert.match(text, /TRN\*2\*SYN-B~STC\*A3:116\*20261218\*U\*7.00~/);
});
test('Hold untrusted controls, reused references and invalid decisions', () => {
  for (const patch of [
    { receiver: 'LIVE' },
    { generated: '202612181199' },
    { date: '260229' },
    { sender: 'SYN-IN*BAD' },
    { control: address.original },
  ])
    assert.throws(() => encodeTestReply({ ...address, ...patch }, { kind: 'TA1', reason: '000' }));
  for (const claims of [
    [],
    [item, item],
    ...[{ status: 'denied' }, { reference: 'SYN-X~SE' }, { cents: 1.1 }, { end: '20261207' }].map(
      (p) => [{ ...item, ...p }],
    ),
  ])
    assert.throws(() => encodeTestReply(address, { kind: '277CA', batch: 'SYN-BATCH', claims }));
});

import { createHash, randomUUID } from 'node:crypto';
import { blankEdiProfile, responseCatalog } from '@rez-claims/contracts';
import { draftIntakeResponse, intakeReviewDigest, intakePolicyDigest } from '@rez-claims/worker';
import { mixed } from './wakemed-acceptance.mjs';
const hash = (b) => createHash('sha256').update(b).digest('hex');
function fixture(form = '837P') {
  const received = Date.parse('2026-12-18T12:00:00Z');
  const revision = 'SYN-POLICY';
  const profile = {
    ...blankEdiProfile(),
    partner: 'SYN-PARTNER',
    employer: 'SYN-ORG',
    payerId: 'SYN-PLAN',
    partnerQualifier: 'ZZ',
    partnerIsa: address.sender,
    partnerGs: address.senderGs,
    rezQualifier: 'ZZ',
    rezIsa: address.receiver,
    rezGs: address.receiverGs,
    ta1: 'Required',
    syntax: 'Required',
    claim: 'Required',
    ta1Issuer: 'Rezilient',
    syntaxIssuer: 'Rezilient',
    claimIssuer: 'Rezilient',
    ta1Minutes: '5',
    syntaxMinutes: '15',
    claimMinutes: '30',
  };
  const policy = {
    edi: { profile, version: 1, at: '2026-12-17T12:00:00Z', author: 'sandbox' },
    catalog: responseCatalog.revision,
    revision,
    organization: 'SYN-ORG',
    group: 'SYN-GROUP',
    form,
    validFrom: received,
    through: received + 3600000,
    author: 'SYN-A',
    reviewer: 'SYN-B',
    decision: 'test-only',
    missingIdentifier: true,
    wrongPayer: {
      revision,
      issuer: 'Rezilient',
      ownership: true,
      timing: true,
      correction: true,
      rerouting: true,
      acceptedClaimPolicy: true,
      code: 'A3:116',
    },
  };
  const bytes = mixed(form === '837P' ? 'office' : 'outpatient');
  const receipt = randomUUID(),
    archive = hash(bytes);
  const review = {
    receipt,
    archive,
    policy: revision,
    profile: 1,
    reviewer: 'SYN-R',
    role: 'benefits',
    confirmed: true,
    at: received + 1000,
    stage: 'pending',
    source: 'SYN-ELIG',
    feedCurrent: true,
    dependentChecked: true,
    routingVerified: true,
    datedMembershipChecked: true,
  };
  const reviews = [
    { ...review, ordinal: 1, reference: 'SYN-WP-GOOD', reason: 'accepted', eligibility: 'active' },
    {
      ...review,
      ordinal: 2,
      reference: 'SYN-WP-OUT',
      reason: 'wrong-payer',
      eligibility: 'outside-all-groups',
    },
  ];
  function attest(items = reviews) {
    return {
      policyDigest: intakePolicyDigest(policy),
      decisions: items.map((r) => ({
        reviewer: r.reviewer,
        role: r.role,
        organization: policy.organization,
        source: r.source,
        current: true,
        event: randomUUID(),
        digest: intakeReviewDigest(r),
      })),
    };
  }
  const input = {
    policy,
    authority: attest(),
    revision,
    profile: 1,
    organization: policy.organization,
    receipt,
    archive,
    received,
    now: received + 60000,
    control: '000080010',
    stage: 'claim',
    reviews,
    previous: 'distinct',
  };
  function run(patch = {}, data = bytes) {
    const r = draftIntakeResponse(data, { ...input, ...patch });
    assert.equal(r.releaseAllowed, false);
    return r;
  }
  return { run, policy, profile, input, reviews, bytes, attest };
}
for (const form of ['837P', '837I']) {
  test('WP-01 ' + form + ' binds each response to reviewed original, form and dated decision', () => {
    const { run, bytes } = fixture(form);
    const r = run();
    assert.equal(r.status, 'draft', r.reason);
    assert.equal(r.evidence.archive, hash(bytes));
    assert.equal(r.evidence.sha256, hash(r.bytes));
    assert.deepEqual(
      r.evidence.reviews.map((c) => c.reason),
      ['accepted', 'wrong-payer'],
    );
    assert.match(
      Buffer.from(r.bytes).toString(),
      /TRN\*2\*SYN-WP-GOOD~STC\*A2:20:PR.*TRN\*2\*SYN-WP-OUT~STC\*A3:116/,
    );
    assert.equal(run({ stage: 'syntax' }).kind, '999');
    assert.equal(run({ stage: 'ta1' }).kind, 'TA1');
  });
}
test('No implicit wrong payer rejection or retroactive rejection after acceptance', () => {
  for (const mutate of [
    (f) => delete f.policy.wrongPayer,
    (f) => (f.policy.wrongPayer.code = 'A3:28'),
    (f) => (f.policy.form = '837I'),
    (f) => (f.policy.reviewer = f.policy.author),
    (f) => (f.policy.catalog = 'SYN-OBSOLETE'),
    (f) => (f.profile.environment = 'Production'),
    (f) => (f.profile.claimIssuer = 'Trading partner'),
    (f) => (f.profile.claim = 'Not requested'),
    (f) => (f.input.previous = 'duplicate'),
    (f) => (f.input.previous = 'reused'),
    (f) => (f.input.organization = 'SYN-WRONG'),
    (f) => (f.input.profile = 2),
    (f) => (f.input.now = f.input.received + 1800000),
    (f) => f.reviews.pop(),
    (f) => f.reviews.reverse(),
    ...Object.entries({
      role: 'assistant',
      confirmed: false,
      source: '',
      stage: 'accepted',
      eligibility: 'inactive',
      feedCurrent: false,
      dependentChecked: false,
      datedMembershipChecked: false,
      routingVerified: false,
      policy: 'SYN-OLD',
      archive: 'a'.repeat(64),
    }).map(
      ([k, v]) =>
        (f) =>
          (f.reviews[1][k] = v),
    ),
  ]) {
    const f = fixture();
    mutate(f);
    const r = f.run();
    assert.equal(r.status, 'held', String(mutate));
    assert.equal(r.bytes, undefined);
  }
});
test('Envelope, segment and member failures produce different replies', () => {
  const f = fixture();
  const altered = (old, next) => Buffer.from(String(f.bytes).replace(old, next));
  const control = altered('IEA*1*000042001', 'IEA*1*000042002');
  const noCharge = altered('CLM*SYN-WP-GOOD*100.25', 'CLM*SYN-WP-GOOD*');
  const noMember = altered('****MI*SYN-OUT~', '~');
  const draft = (data, stage) => {
    const reviews = f.reviews.map((r) => ({ ...r, archive: hash(data) }));
    return f.run({ archive: hash(data), stage, reviews, authority: f.attest(reviews) }, data);
  };
  assert.equal(draft(control, 'syntax').status, 'held');
  assert.match(Buffer.from(draft(control, 'ta1').bytes).toString(), /\*R\*001~/);
  assert.equal(draft(noCharge, 'claim').status, 'held');
  assert.match(
    Buffer.from(draft(noCharge, 'syntax').bytes).toString(),
    /IK3\*CLM.*IK4\*2\*782\*1~IK5\*R\*5/,
  );
  assert.equal(draft(noMember, 'claim').status, 'held');
  f.reviews[1].reason = 'identifier';
  assert.match(Buffer.from(draft(noMember, 'claim').bytes).toString(), /A6:755:IL/);
  f.profile.ta1 = 'On error';
  assert.equal(f.run({ stage: 'ta1', authority: f.attest() }).status, 'held');
  f.profile.reused = 'TA1 rejection';
  assert.match(
    Buffer.from(f.run({ stage: 'ta1', previous: 'reused', authority: f.attest() }).bytes).toString(),
    /\*R\*025~/,
  );
});
test('Do not acknowledge malformed amounts or a changed control as clean', () => {
  const f = fixture();
  for (const [old, next] of [
    ['100.25', '1.007'],
    ['100.25', 'BAD'],
    ['*T*:~', '*P*:~'],
    ['SYN-INBOX', 'SYN-OTHER'],
    ['BHT*0019', 'BHT*0000'],
  ]) {
    const bytes = Buffer.from(String(f.bytes).replace(old, next));
    assert.equal(f.run({ archive: hash(bytes), stage: 'syntax' }, bytes).status, 'held', old);
  }
});
test('Intake requires current scoped evidence, independent reviewer records and unique events', () => {
  for (const patch of [
    (g) => (g.role = 'reviewer'),
    (g) => (g.reviewer = 'SYN-OTHER'),
    (g) => (g.current = false),
    (g) => (g.source = 'SYN-OTHER'),
    (g) => (g.organization = 'SYN-OTHER'),
    (g) => (g.digest = '0'.repeat(64)),
    (g, first) => (g.event = first.event),
  ]) {
    const f = fixture();
    const [first, last] = f.input.authority.decisions;
    patch(last, first);
    assert.equal(f.run().status, 'held');
  }
  const f = fixture();
  f.profile.claimMinutes = '31';
  assert.equal(f.run().status, 'held');
  const r = f.run({ authority: f.attest() });
  assert.equal(r.status, 'draft');
  assert.equal(new Set(r.evidence.decisionEvents).size, 2);
});
test('Even independently recorded decisions cannot reject late, accepted or unverified cases', () => {
  for (const patch of [
    { stage: 'accepted' },
    { stage: 'rejected' },
    { eligibility: 'unverified' },
    { eligibility: 'inactive' },
    { feedCurrent: false },
    { dependentChecked: false },
    { routingVerified: false },
    { datedMembershipChecked: false },
  ]) {
    const f = fixture();
    Object.assign(f.reviews[1], patch);
    assert.equal(f.run({ authority: f.attest() }).status, 'held');
  }
  const f = fixture();
  delete f.policy.wrongPayer;
  assert.equal(f.run({ authority: f.attest() }).status, 'held');
});
