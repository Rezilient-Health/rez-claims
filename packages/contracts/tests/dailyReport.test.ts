import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { dailyReport, paymentFollowUp, paymentTiming, queueTiming, DailyQuery, type CaseRow, type Overview } from '@rez-claims/contracts';

const run = (s3: boolean): Overview['runs'][number] => ({
  id: randomUUID(),
  at: '2026-04-09T00:00:00.000Z',
  s3,
  ready: true,
  problem: null,
  replay: null,
  revoked: [],
});
const local = run(false),
  s3 = run(true);
const row = (batch: string, at: string): CaseRow => ({
  id: randomUUID(),
  batch,
  receipt: randomUUID(),
  version: 1,
  scenario: 'professional',
  at,
  reference: 'SYN-REF',
  billed: 30000,
  type: '837P',
  member: 'SYN-MEMBER',
  owner: null,
  escalated: false,
  claim: 'APPROVED',
  payment: 'SETTLED',
  remit: 'SENT',
  reasons: [],
  amount: 12500,
  bank: [randomUUID()],
  returned: false,
  docs: [],
});
const current = row(local.id, '2026-04-10T23:59:59.999Z');
const disputed = { ...row(s3.id, '2026-04-11T00:00:00.000Z'), bankIssue: true };
const data = { runs: [local, s3], rows: [current, disputed] };

test('daily CSV applies inclusive UTC and source filters before checking bank disputes', () => {
  const all = dailyReport(data, {});
  assert.equal(all.csv, null);
  assert.equal(all.conflicts, 1);
  assert.deepEqual(
    all.daily.map((d) => [d.day, d.disputed]),
    [
      ['2026-04-11', true],
      ['2026-04-10', false],
    ],
  );
  const scoped = dailyReport(data, { from: '2026-04-10', to: '2026-04-10' });
  assert.equal(scoped.csv, dailyReport(data, { source: 'local' }).csv);
  assert.equal(scoped.csv?.split('\r\n')[1], '2026-04-10,1,1,0,0,30000,12500,12500,0,0,17500,,0,0');
  assert.doesNotMatch(scoped.csv!, /SYN-|[a-f0-9]{8}-/);
  assert.equal(dailyReport(data, { from: '2026-04-12' }).csv, null);
  assert.equal(dailyReport(data, { source: 's3' }).csv, null);
});

test('daily CSV subtracts returns and rejects unsupported date and scope parameters', () => {
  const report = dailyReport({ runs: [local], rows: [{ ...current, returned: true }] }, {});
  assert.equal(report.totals.paid, 0);
  assert.equal(report.totals.returned, 12500);
  assert.equal(report.totals.outstanding, 12500);
  for (const bad of [
    { from: '2026-04-11', to: '2026-04-10' },
    { to: '2026-02-29' },
    { source: 'partner' },
    { group: 'SYN-A' },
  ])
    assert.equal(DailyQuery.safeParse(bad).success, false);
});

test('payment disputes count once and only affect reports containing the claim', () => {
  const invalid = {
    ...disputed,
    reservationIssue: true,
    acknowledgmentIssue: true,
    responseIssue: true,
  };
  const input = { ...data, rows: [current, invalid] };
  const report = dailyReport(input, {});
  assert.equal(report.conflicts, 1);
  assert.deepEqual(report.evidence[0]?.reasons, [
    'Approval and reservation',
    '837 acknowledgments',
    '835 history',
  ]);
  assert.equal(report.csv, null);
  assert.ok(dailyReport(input, { source: 'local' }).csv);
  for (const remit of ['SENT', 'REJECTED'] as const) {
    assert.ok(dailyReport({ ...data, rows: [{ ...current, remit }] }, {}).csv);
  }
  const reserved = { ...current, payment: 'RESERVED' as const, reservationIssue: true };
  const blocked = dailyReport({ ...data, rows: [reserved] }, {});
  assert.equal(blocked.reserved, 0);
  assert.equal(blocked.csv, null);
});

test('pending 835 replies are separate from acceptance and do not disclose receipt details', () => {
  const pendingReply = {
    receiptId: randomUUID(), documentId: randomUUID(), response: '999_ACCEPTED' as const,
  };
  const pending = { ...current, pendingReply };
  const report = dailyReport({ runs: [local], rows: [pending] }, {});
  assert.equal(report.totals.repliesToConfirm, 1);
  assert.equal(report.totals.acknowledged, 0);
  assert.equal(report.totals.paid, current.amount);
  assert.match(report.csv!, /,acknowledged,repliesToConfirm\r\n/);
  assert.match(report.csv!, /,0,1$/);
  assert.doesNotMatch(report.csv!, /999_ACCEPTED|[a-f0-9]{8}-/);
  const damaged = dailyReport({ runs: [local], rows: [{ ...pending, responseIssue: true }] }, {});
  assert.equal(damaged.csv, null);
  assert.equal(damaged.totals.repliesToConfirm, 0);
});

test('missing approval records and a shared bank reference count each disputed claim once', () => {
  const rows = [
    { ...current, reservationIssue: true, missingBatchApproval: true as const },
    { ...current, id: randomUUID(), reservationIssue: true, missingPaymentActor: true as const,
      approvalAuditIssue: true, responseIssue: true },
  ];
  const report = dailyReport({ runs: [local], rows }, {});
  assert.equal(report.conflicts, 2);
  assert.equal(report.csv, null);
  assert.deepEqual(report.evidence.map((item) => item.reasons), [
    ['Approval and reservation', 'Batch approval list missing', 'Shared bank reference'],
    ['Approval audit', 'Approval or reservation actor ID missing', '835 history', 'Shared bank reference'],
  ]);
});

test('one reference shared across dates and sources blocks both claims and preserves unrelated days', () => {
  const shared = current.bank[0]!;
  const sameClaim = { ...current, dispatchReference: shared };
  const clean = row(local.id, '2026-04-12T12:00:00.000Z');
  for (const extra of [
    { bank: [shared.toUpperCase()] },
    { dispatchReference: shared },
    { returnReference: shared },
    { unmatchedReference: shared },
  ]) {
    const other = { ...disputed, bankIssue: false, ...extra };
    const input = { runs: [local, s3], rows: [sameClaim, other, clean] };
    const all = dailyReport(input, {});
    assert.equal(all.conflicts, 2);
    assert.equal(all.csv, null);
    assert.deepEqual(all.daily.map((d) => d.disputed), [false, true, true]);
    for (const source of ['local', 's3'] as const) {
      const filtered = dailyReport(input, { source });
      assert.equal(filtered.csv, null);
      assert.equal(filtered.conflicts, 1);
      assert.deepEqual(filtered.evidence.map((e) => e.row.id), [source === 'local' ? current.id : other.id]);
      assert.ok(filtered.evidence[0]?.reasons.includes('Shared bank reference'));
    }
    assert.equal(dailyReport(input, { to: '2026-04-10' }).csv, null);
    assert.ok(dailyReport(input, { from: '2026-04-12' }).csv);
    assert.ok(dailyReport({ ...input, rows: [sameClaim] }, {}).csv);
  }
});

test('a shared reference excludes an otherwise valid pending reserve from verified funds', () => {
  const pending = { ...disputed, payment: 'RESERVED', dispatchOutcome: 'PENDING' as const,
    bankIssue: false, bank: [current.bank[0]!] };
  const report = dailyReport({ runs: [local, s3], rows: [current, pending] }, { source: 's3' });
  assert.equal(report.conflicts, 1);
  assert.equal(report.reserved, 0);
  assert.equal(report.holds[0]?.disputed, true);
  assert.equal(pending.bankIssue, false);
});

test('approved reference disputes pause only the affected daily selection', () => {
  const affected: CaseRow = {
    ...current,
    referenceIssues: [
      'PATIENT_LINK_MISMATCH',
      'DUPLICATE_EVIDENCE_MISMATCH',
      'REFERENCE_MISMATCH',
      'SCHEDULE_MISMATCH',
      'ROSTER_MISMATCH',
    ],
  };
  const other = row(s3.id, disputed.at);
  const selection = { runs: data.runs, rows: [affected, other] };
  const report = dailyReport(selection, {});
  assert.equal(report.conflicts, 1);
  assert.equal(report.csv, null);
  assert.deepEqual(report.evidence[0]?.reasons, [
    'Patient identity',
    'Duplicate review',
    'Reference version',
    'Fee schedule',
    'Eligibility roster',
  ]);
  assert.ok(dailyReport(selection, { source: 's3' }).csv);
  assert.ok(dailyReport(selection, { from: '2026-04-11' }).csv);
  assert.ok(dailyReport({ ...selection, rows: [current, other] }, {}).csv);
});

test('review deadline survives a transfer and missing timing never implies a timely review', () => {
  const start = Date.parse(current.at);
  const held = {
    ...current,
    claim: 'HELD',
    escalated: true,
    reviewStartedAt: current.at,
    teamSince: new Date(start + 59000).toISOString(),
  };
  assert.equal(queueTiming(held, start + 60000, 1).overdue, false);
  assert.deepEqual(queueTiming(held, start + 60001, 1), {
    age: 60001,
    review: 60001,
    team: 1001,
    overdue: true,
  });
  assert.equal(queueTiming(current, start + 60001, 1).overdue, null);
  assert.equal(
    queueTiming({ ...held, reviewStartedAt: 'invalid' }, start + 60001, 1).overdue,
    null,
  );
  assert.equal(queueTiming(held, start, 1).team, null);
});

test('daily timing separates outstanding stages from exceptions without assuming Epic posted',()=>{
 const matched={...current,payment:'RECONCILED',remit:'ACKNOWLEDGED'};
 assert.deepEqual(paymentTiming([current,matched,{...matched,returned:true},{...current,remit:'ACKNOWLEDGED'},
  {...current,remit:'REJECTED'},{...current,claim:'HELD'},{...current,payment:'RESERVED'}]),
 {settlement:1,remittance:1,reconciliation:1,posting:1,exceptions:2});
});

test('blocked payments retain concurrent return and 835 reasons without counting a claim twice', () => {
  const failed = { id: randomUUID(), kind: '835', state: 'Failed' };
  const { counts, reasons } = paymentFollowUp([
    { ...current, returned: true, remit: 'REJECTED' },
    { ...current, docs: [failed, failed] },
    { ...current, payment: 'AWAITING_FUNDS' },
    { ...current, ledgerWait: true },
    { ...current, docs: [{ ...failed, kind: '999' }] },
    { ...current, claim: 'HELD', docs: [failed] },
    { ...current, payment: 'RESERVED', dispatchOutcome: 'PENDING' },
  ]);
  assert.deepEqual(counts, { settlement: 1, remittance: 1, reconciliation: 0, posting: 0, exceptions: 4 });
  assert.deepEqual(Object.fromEntries(reasons), {
    'Funding shortfall': 1, 'Ledger verification': 1, 'Bank return': 1,
    '835 delivery or response failed': 1, '835 rejected': 1,
  });
});

test('daily means require complete approval timing and preserve genuine zero-minute reviews', () => {
  const valid = { ...current, approvedAt: '2026-04-11T00:09:59.999Z' };
  const sample = (approvedAt: string | null) =>
    dailyReport({ runs: [local], rows: [valid, { ...current, id: randomUUID(), bank: [randomUUID()], approvedAt }] }, {});
  for (const stamp of [null, '2026-04-10T23:59:59.998Z', 'bad']) {
    const report = sample(stamp);
    assert.equal(report.totals.averageMinutes, null);
    assert.equal(report.daily[0]?.averageMinutes, null);
    assert.equal(report.csv!.split('\r\n')[1]!.split(',')[11], '');
    assert.equal(report.totals.paid, 25000);
  }
  assert.equal(sample(current.at).totals.averageMinutes, 5);
});

test('a specialist clock cannot predate review or rely on an estimated review start', () => {
  const held = { ...current, claim: 'HELD', escalated: true, reviewStartedAt: current.at };
  const now = Date.parse(current.at) + 120000;
  const earlier = queueTiming({ ...held, teamSince: new Date(now - 121000).toISOString() }, now, 1);
  assert.equal(earlier.team, null);
  assert.equal(earlier.overdue, true);
  assert.equal(queueTiming({ ...held, teamSince: current.at, estimatedReviewStart: true }, now, 1).team, null);
});

test('a pre-receipt review preserves the alert but cannot establish elapsed waits', () => {
  const start = Date.parse(current.at);
  const held = { ...current, claim:'HELD', escalated:true, teamSince:current.at,
    escalatedAt:current.at, reviewStartedAt:new Date(start - 1).toISOString() };
  for (const at of [current.at, 'invalid', new Date(start + 61000).toISOString()]) {
    const timing = queueTiming({ ...held, at }, start + 60000, 1);
    assert.equal(timing.disputed, true);
    assert.equal(timing.overdue, true);
    assert.equal(timing.review, null);
    assert.equal(timing.team, null);
  }
  assert.equal(queueTiming({ ...held, reviewStartedAt: current.at, escalatedAt: null },
    start + 60000, 1).team, null);
  const estimate = queueTiming({ ...held, estimatedReviewStart:true }, start + 60000, 1);
  assert.equal(estimate.disputed, undefined);
  assert.equal(estimate.review, 60001);
  assert.equal(estimate.team, null);
});

test('stage balances reconcile to the filtered daily report without counting returned funds twice', () => {
  const rows = [
    current,
    { ...row(local.id, current.at), payment: 'RECONCILED', remit: 'ACKNOWLEDGED' },
    { ...row(local.id, current.at), remit: 'ACKNOWLEDGED' },
    { ...row(local.id, current.at), returned: true, remit: 'REJECTED' },
    { ...row(local.id, current.at), payment:'RESERVED', dispatchOutcome:'REJECTED' as const },
    { ...row(local.id, current.at), payment:'RESERVED' },
    { ...row(local.id, current.at), claim:'HELD' },
    disputed,
  ];
  const report = dailyReport({ ...data, rows }, {source:'local'});
  const { stages } = paymentFollowUp(report.rows);
  assert.equal(report.conflicts, 0);
  assert.deepEqual(stages.map(s => s.items.length), [1,1,1,1,2]);
  for (const key of ['billed','adjustment','paid','approvedCents','outstanding','returned'] as const) {
    const sum = stages.reduce((total,s) => total + s.totals[key], 0);
    assert.equal(sum, report.totals[key] - (key === 'billed' ? 30000 : 0));
  }
  const exceptions = stages.find(s => s.stage === 'exceptions')!;
  assert.equal(exceptions.unsettled, 12500);
  assert.equal(exceptions.totals.returned, 12500);
  assert.equal(exceptions.totals.outstanding, 25000);
  assert.deepEqual(exceptions.items[0]?.reasons, ['Bank return','835 rejected']);
  assert.equal(stages.find(s => s.stage === 'remittance')?.totals.outstanding, 0);
});

test('missing or negative approved financial evidence blocks totals and daily export', () => {
  for (const change of [{amount:null},{billed:null},{amount:-1},{billed:-1}]) {
    const report = dailyReport({runs:[local], rows:[{...current,...change}]}, {});
    assert.equal(report.conflicts, 1);
    assert.equal(report.csv, null);
    assert.deepEqual(report.evidence[0]?.reasons, ['Billed or approved amount']);
  }
});

test('daily reporting holds an approval above charges even when another claim offsets it', () => {
  const over = { ...current, billed: 12499 };
  const peer = { ...row(local.id, current.at), billed: 12501 };
  const report = dailyReport({ runs: [local], rows: [over, peer] }, {});
  assert.equal(report.csv, null);
  assert.equal(report.conflicts, 1);
  assert.equal(report.daily[0]?.disputed, true);
  assert.deepEqual(report.evidence[0]?.reasons, ['Approved amount exceeds billed charges']);
  assert.ok(dailyReport({ runs: [local], rows: [{ ...over, billed: 12500 }, peer] }, {}).csv);
});

test('daily scope counts a whole claim once and retains hidden reference disputes', () => {
  const a = {...current, coverageLabel: 'SYN-A', groupName:'North',
    approvedAt: '2026-04-12T00:00:00.000Z',
    reportFacts:{provider:'1234567890',services:['ABC','ABC','450'],firstService:'2026-03-15'}};
  const b = {...row(s3.id,current.at),financeGroup:{id:'SYN-B',name:'North'}};
  const scoped = {...data, rows:[a,b]};
  const query = DailyQuery.parse({basis:'service',from:'2026-03-15',to:'2026-03-15',
    employer:'SYN-A',provider:'1234567890',service:'ABC',status:'APPROVED',form:'837P'});
  const report = dailyReport(scoped,query);
  assert.equal(report.totals.billed,30000);
  assert.equal(report.daily[0]?.day,'2026-03-15');
  assert.equal(dailyReport(scoped,{basis:'approved'}).daily[0]?.day,'2026-04-12');
  assert.deepEqual(dailyReport(scoped,{employer:'SYN-B'}).rows,[b]);
  for (const change of [{provider:'1234567891'},{service:'DEF'},{status:'HELD'},{form:'837I' as const},{employer:'SYN-B'}])
    assert.equal(dailyReport(scoped,{...query,...change}).rows.length,0);
  assert.equal(dailyReport({...data,rows:[a,{...b,bank:a.bank}]},query).csv,null);
});

test('amount rules bind group, basis, threshold and recipient without payment authority',async()=>{
  const {AmountRule,amountNotices,canReadAmounts} = await import('@rez-claims/contracts');
  const rule = AmountRule.parse({group:'SYN-A',threshold:12500,basis:'approved',enabled:true,recipient:'finance',revision:1});
  const a = {...current,coverageLabel:'SYN-A'};
  assert.deepEqual(amountNotices([{...a,amount:12499},{...a,claim:'HELD'},{...a,coverageLabel:'SYN-B'},
    {...a,approvalAuditIssue:true},{...a,coverageLabel:'Missing identity'}],[rule]),[]);
  for (const amount of [12500,12501]) assert.equal(amountNotices([{...a,amount}],[rule])[0]?.amount,amount);
  assert.equal(amountNotices([{...a,claim:'HELD'}],[{...rule,basis:'billed'}])[0]?.amount,30000);
  assert.deepEqual(amountNotices([a],[{...rule,enabled:false}]),[]);
  assert.throws(()=>amountNotices([a],[rule,rule]));
  assert.equal(AmountRule.safeParse({...rule,recipient:'employer'}).success,false);
  assert.equal(AmountRule.safeParse({...rule,approve:true}).success,false);
  assert.equal(canReadAmounts('reviewer'),false);
  assert.equal(canReadAmounts('observer'),false);
});
