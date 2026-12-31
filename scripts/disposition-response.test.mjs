import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { testFiles } from './submission-fixtures.mjs';
import { draftReviewed835, reviewDigest } from '@rez-claims/worker';
import { blankEdiProfile, responseCatalog, ReplyPolicy } from '@rez-claims/contracts';
import { reconcileDisposition } from '@rez-claims/domain';
import { readDisposition835 } from '../apps/worker/dist/dispositionWire.js';

const sha = (value) => createHash('sha256').update(value).digest('hex');
const now = Date.parse('2026-12-20T18:00:00Z');
const authority = { claims: 'SYN-C', benefits: 'SYN-B', policy: 'SYN-P', legal: 'SYN-L' };
function fixture(outcome = 'adjusted', form = '837P', n = 1) {
  const store = new Map();
  const profile = {
    ...blankEdiProfile(),
    partner: 'SYN-PARTNER',
    employer: 'SYN-ORG',
    payerId: 'SYN-PLAN',
    partnerQualifier: 'ZZ',
    partnerIsa: 'SYN-PARTNER',
    partnerGs: 'SYN-INBOX',
    rezQualifier: 'ZZ',
    rezIsa: 'SYN-REZ',
    rezGs: 'SYN-CLAIMS',
    release: 'Settlement',
    batching: 'By payment',
  };
  const policy = ReplyPolicy.parse({
    edi: { profile, version: 1, at: '2026-12-17T00:00:00Z', author: 'sandbox' },
    catalog: responseCatalog.revision,
    revision: 'SYN-POLICY',
    organization: 'SYN-ORG',
    group: 'SYN-GROUP',
    form,
    validFrom: now - 86400000,
    through: now + 86400000,
    author: 'SYN-A',
    reviewer: 'SYN-R',
    decision: 'test-only',
    missingIdentifier: false,
  });
  const a = {
    policy,
    profileDigest: sha(JSON.stringify(policy)),
    revision: policy.revision,
    organization: policy.organization,
    now,
    payer: 'SYN-PLAN',
    payee: '0000000006',
    control: '000005321',
    trace: 'SYN-TRACE',
    enabled: 'offline-comparison',
    date: '2026-12-20',
    authority: { ...authority },
    allocations: [],
    amount: 0,
    permit: [outcome],
  };
  const reviews = [];
  for (let i = 0; i < n; i++) {
    const hb = form === '837I',
      multi = outcome === 'partial';
    const raw = testFiles.find(
      (f) => f.name === (hb ? 'outpatient' : multi ? 'multiple' : 'office'),
    ).text;
    const reference = 'SYN-REF-' + i;
    const receipt = randomUUID();
    const original =
      hb && multi
        ? raw
            .replace('*100.25***', '*150.25***')
            .replace('UN*1~', 'UN*2~')
            .replace(
              'SE*26*',
              'LX*2~SV2*0450*HC:71046*50*UN*1~DTP*472*D8*20261208~REF*6R*SYN-000000920-B~SE*30*',
            )
        : raw;
    const bytes = Buffer.from(
      original.replace('SYN-PROVIDER', a.payee).replaceAll(/SYN-\d{9}/g, reference),
    );
    store.set(receipt, bytes);
    const excluded = { kind: 'excluded', provision: 'SYN-EX', reason: 'CO:96', remark: 'N130', paid: 0 };
    const priced = {
      kind: 'priced',
      schedule: 'SYN-S',
      entry: 'SYN-E',
      allowed: 8000,
      deductible: 1000,
      coinsurance: 300,
      copay: 200,
      paid: 6500,
      accumulator: 'SYN-ACC',
    };
    if (outcome === 'paid')
      Object.assign(priced, { allowed: 10025, deductible: 0, coinsurance: 0, copay: 0, paid: 10025 });
    if (outcome === 'zero')
      Object.assign(priced, { deductible: 8000, coinsurance: 0, copay: 0, paid: 0 });
    const result = outcome === 'denied' ? excluded : priced;
    const lines = [
      {
        line: 1,
        reference: reference + '-A',
        procedure: hb ? '99283' : '99213',
        modifiers: [],
        revenue: hb ? '0450' : '',
        units: multi ? 2 : 1,
        date: '2026-12-08',
        billed: 10025,
        result,
      },
    ];
    if (multi)
      lines.push({
        ...lines[0],
        line: 2,
        units: 1,
        reference: reference + '-B',
        procedure: '71046',
        billed: 5000,
        result: excluded,
      });
    const claim = {
      receipt,
      archive: sha(bytes),
      ordinal: 1,
      revision: 'SYN-V1',
      reference,
      control: 'SYN-CC-' + i,
      organization: a.organization,
      group: 'SYN-GROUP',
      form,
      provider: a.payee,
      payee: a.payee,
      plan: 'SYN-P',
      schedule: 'SYN-S',
      eligibility: 'SYN-ELIG',
      policy: a.revision,
      profile: 1,
      catalog: policy.catalog,
      start: '2026-01-01',
      end: '2026-12-31',
      billed: multi ? 15025 : 10025,
      paid: result.paid,
      member: outcome === 'denied' ? 0 : priced.allowed - priced.paid,
      outcome,
      lines,
    };
    const digest = reviewDigest(claim, policy);
    const roles = ['claims'];
    if (outcome !== 'paid') roles.push('benefits');
    if (multi || outcome === 'denied') roles.push('policy', 'legal');
    reviews.push({
      claim,
      stage: 'accepted',
      holds: [],
      priorResponse: 'none',
      approvals: roles.map((role) => ({
        actor: authority[role],
        role,
        confirmed: true,
        decision: 'approved',
        digest,
        at: now - 1000,
        event: randomUUID(),
      })),
    });
    a.allocations.push({
      reference,
      control: claim.control,
      revision: claim.revision,
      digest,
      paid: result.paid,
      trace: a.trace,
      date: a.date,
      method: result.paid ? 'synthetic-check' : 'none',
      recordedAt: now,
      provider: a.payee,
      payee: a.payee,
      stage: result.paid ? 'settled' : 'no-payment',
      event: randomUUID(),
    });
    a.amount += result.paid;
  }
  const read = async (receipt) => store.get(receipt);
  async function run() {
    const result = await draftReviewed835(a, reviews, read);
    assert.equal(result.paymentAllowed, false);
    assert.equal(result.releaseAllowed, false);
    if (result.status === 'held') assert.equal(result.bytes, undefined);
    return result;
  }
  return { run, a, reviews, r: reviews[0], c: reviews[0].claim, store };
}
for (const form of ['837P', '837I']) {
  for (const [outcome, amount] of [
    ['paid', 10025],
    ['adjusted', 6500],
    ['denied', 0],
    ['zero', 0],
  ]) {
    test(form + ' ' + outcome + ' reviewed and balanced in cents', async () => {
      const f = fixture(outcome, form, 2);
      const r = await f.run();
      assert.equal(r.status, 'draft', r.reason);
      assert.equal(r.evidence.amount, 2 * amount);
      assert.equal(r.evidence.locations.length, 2);
      assert.equal(r.evidence.sha256, sha(r.bytes));
      const text = Buffer.from(r.bytes).toString();
      assert.ok(text.includes(amount ? 'BPR*I*' : 'BPR*H*0.00*C*NON'));
      assert.ok(text.includes('CLP*SYN-REF-0*1*100.25*'));
      assert.equal(text.includes('CAS*CO*96*100.25'), outcome === 'denied');
      assert.equal(text.includes('LQ*HE*N130'), outcome === 'denied');
      assert.equal(text.includes('CAS*PR*1*80.00'), outcome === 'zero');
      assert.equal(text.includes('CAS*PR*2*3.00'), outcome === 'adjusted');
      assert.equal(text.includes('CAS*PR*3*2.00'), outcome === 'adjusted');
      assert.equal(text.includes('CAS*CO*45*20.25'), ['adjusted', 'zero'].includes(outcome));
    });
  }
}
test('One excluded service and one payable service require both exclusion approvals', async () => {
  const f = fixture('partial');
  const r = await f.run();
  assert.equal(r.status, 'draft', r.reason);
  assert.equal(r.evidence.amount, 6500);
  assert.equal(r.evidence.locations.length, 2);
  assert.match(Buffer.from(r.bytes).toString(), /CAS\*CO\*96\*50.00~REF\*6R\*SYN-REF-0-B~LQ\*HE\*N130/);
  f.r.approvals.pop();
  assert.equal((await f.run()).status, 'held');
});
test('Correct total cannot compensate for swapped services, adjustments or identifiers', async () => {
  const f = fixture('partial');
  const r = await f.run();
  const text = Buffer.from(r.bytes).toString();
  for (const [original, next] of [
    ['SYN-TRACE', 'SYN-OTHER'],
    ['*100.25*65.00', '*100.25*66.00'],
    ['PR*2*3.00', 'PR*1*3.00'],
    ['CO*96', 'CO*45'],
    ['N130', 'N131'],
    ['SYN-REF-0-B', 'SYN-REF-0-A'],
    ['*T*:', '*P*:'],
  ]) {
    const bad = text.replace(original, next);
    assert.notEqual(bad, text);
    assert.throws(() => readDisposition835(Buffer.from(bad), f.a, [f.c]));
  }
});
test('No bytes after stale decision, unverified payment, wrong scope, replay, incomplete review or tampering', async () => {
  for (const change of [
    (f) => (f.a.enabled = 'live'),
    (f) => (f.a.policy.edi.profile.environment = 'Production'),
    (f) => f.a.amount++,
    (f) => (f.a.profileDigest = '0'.repeat(64)),
    (f) => (f.a.revision = 'SYN-OLD'),
    (f) => (f.a.organization = 'SYN-OTHER'),
    (f) => (f.a.allocations[0].stage = 'initiated'),
    (f) => (f.a.allocations[0].payee = '0000000007'),
    (f) => (f.a.allocations[0].revision = 'SYN-OLD'),
    (f) => f.a.allocations.pop(),
    (f) => (f.a.permit = ['paid']),
    (f) => (f.r.priorResponse = 'uncertain'),
    (f) => (f.r.priorResponse = 'sent'),
    (f) => (f.r.stage = 'pending'),
    (f) => (f.r.stage = 'rejected'),
    (f) => f.r.holds.push('SYN-MISSING-RATE'),
    (f) => (f.c.lines[0].result.allowed = 0),
    (f) => (f.r.approvals[0].actor = 'SYN-AI'),
    (f) => (f.r.approvals[0].confirmed = false),
    (f) => (f.r.approvals[0].at = f.a.now + 1),
    (f) => (f.r.approvals[0].decision = 'declined'),
    (f) => (f.c.lines[0].result.entry = 'SYN-OTHER'),
    (f) => (f.c.lines[0].reference = 'SYN-CHANGED'),
    (f) => f.c.member++,
    (f) => f.store.clear(),
    (f) => f.store.get(f.c.receipt).fill(65),
  ]) {
    const f = fixture();
    change(f);
    assert.equal((await f.run()).status, 'held', String(change));
  }
});
test('Same person cannot sign both exception gates, even with matching role grants', async () => {
  const f = fixture('denied');
  f.a.authority.policy = f.a.authority.legal;
  f.r.approvals[2].actor = f.a.authority.legal;
  assert.equal((await f.run()).status, 'held');
});
test('Zero and denial are never interchangeable and missing rate does not become a zero', () => {
  for (const [actual, wrong] of [
    ['zero', 'denied'],
    ['denied', 'zero'],
    ['adjusted', 'partial'],
    ['partial', 'adjusted'],
  ]) {
    const { c } = fixture(actual);
    c.outcome = wrong;
    assert.throws(() => reconcileDisposition(c));
  }
  const { c } = fixture('zero');
  delete c.lines[0].result.entry;
  assert.throws(() => reconcileDisposition(c));
});
test('Institutional partial decision preserves both revenue lines', async () => {
  const f = fixture('partial', '837I');
  const r = await f.run();
  assert.equal(r.status, 'draft', r.reason);
  assert.equal(r.evidence.locations.length, 2);
});
test('Finance evidence is independent of the claim total', async () => {
  for (const change of [
    (f) => (f.a.trace = 'SYN-OTHER'),
    (f) => (f.a.date = '2026-12-19'),
    (f) => (f.a.allocations[0].recordedAt = now - 2000),
    (f) => (f.a.allocations[0].method = 'none'),
    (f) => (f.a.allocations[0].method = 'stripe'),
    (f) => (f.a.allocations[0].recordedAt = now + 1),
  ]) {
    const f = fixture();
    change(f);
    assert.equal((await f.run()).status, 'held');
  }
});
function confirmAgain(f, i) {
  const r = f.reviews[i],
    pin = reviewDigest(r.claim, f.a.policy);
  for (const approval of r.approvals) approval.digest = pin;
  f.a.allocations[i].digest = pin;
}
test('New signatures do not excuse a changed original or duplicate submission', async () => {
  for (const change of [
    (c) => (c.lines[0].procedure = '71046'),
    (c) => (c.lines[0].units = 2),
    (c) => (c.group = 'SYN-OTHER'),
    (c) => (c.organization = 'SYN-OTHER'),
    (c) => (c.lines[0].date = '2026-12-09'),
  ]) {
    const f = fixture();
    change(f.c);
    confirmAgain(f, 0);
    assert.equal((await f.run()).status, 'held');
  }
  const f = fixture('paid', '837P', 2);
  f.reviews[1].claim.archive = f.c.archive;
  confirmAgain(f, 1);
  f.store.set(f.reviews[1].claim.receipt, f.store.get(f.c.receipt));
  assert.equal((await f.run()).owner, 'Operations');
});
test('Mixed remittance reconciles each allocation including the valid zero', async () => {
  const f = fixture('adjusted', '837P', 2);
  const zero = fixture('zero', '837P', 2);
  f.reviews[1] = zero.reviews[1];
  f.a.allocations[1] = zero.a.allocations[1];
  f.store.set(zero.reviews[1].claim.receipt, zero.store.get(zero.reviews[1].claim.receipt));
  f.a.amount = 6500;
  f.a.permit.push('zero');
  const r = await f.run();
  assert.equal(r.status, 'draft', r.reason);
  assert.equal(r.evidence.amount, 6500);
  assert.match(Buffer.from(r.bytes).toString(), /CLP\*SYN-REF-1\*1\*100.25\*0.00\*80.00/);
  f.a.allocations.reverse();
  assert.equal((await f.run()).status, 'held');
});
