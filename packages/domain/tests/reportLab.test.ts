import { test } from 'node:test';
import { ReportResult, reportCsv, reportAgreement } from '@rez-claims/contracts';
import assert from 'node:assert/strict';
import { sampleReport, projectReport, verifyReportOwners } from '@rez-claims/domain';

const q = {
  group: 'SYN-A',
  audience: 'employer',
  basis: 'service',
  site: 'all',
  from: '2026-01-01',
  through: '2026-12-31',
} as const;
test('RP-01 and RP-03 count people, visits, lines and postings once and reconcile both audiences', () => {
  const summary = sampleReport(q);
  assert.deepEqual(summary.totals, {
    people: 2,
    encounters: 2,
    claims: 3,
    lines: 5,
    billed: 45000,
    allowed: 27000,
    member: 4000,
    liability: 23000,
    gross: 13000,
    returned: 10000,
    net: 3000,
    discount: 18000,
    benchmarkClaims: 2,
    benchmarkCents: null,
    savings: null,
  });
  assert.equal(summary.ledgerNet, 3000);
  assert.ok(!('detail' in summary));
  assert.doesNotMatch(JSON.stringify(summary), /SYN-[PEC][0-9]/);
  const carrier = sampleReport({ ...q, audience: 'carrier' });
  assert.equal(carrier.audience, 'carrier');
  assert.deepEqual(carrier.totals, summary.totals);
  assert.equal(
    carrier.detail.reduce((sum, row) => sum + row.net, 0),
    3000,
  );
  assert.ok(!carrier.detail.some((r) => r.person === 'SYN-P3'));
  assert.deepEqual(sampleReport({ ...q, group: 'SYN-B' }).totals.claims, 1);
});
test('RP-02 discounts are distinct from benchmark comparisons and incomplete benchmarks suppress totals', () => {
  const north = sampleReport({ ...q, site: 'north' });
  assert.equal(north.totals.benchmarkCents, 19500);
  assert.equal(north.totals.savings, 4500);
  assert.equal(north.totals.discount, 10000);
  assert.equal(sampleReport({ ...q, site: 'south' }).totals.savings, null);
});
test('service and original payment cohorts use inclusive dates and returns known by period end', () => {
  const jan = { ...q, through: '2026-01-31' };
  assert.equal(sampleReport(jan).totals.claims, 2);
  assert.equal(sampleReport(jan).totals.returned, 0);
  assert.equal(sampleReport({ ...jan, basis: 'payment' }).totals.claims, 1);
  assert.equal(
    sampleReport({ ...q, from: '2026-02-10', through: '2026-02-10', basis: 'payment' }).totals.net,
    3000,
  );
  assert.equal(sampleReport({ ...q, from: '2026-02-10', through: '2026-02-10' }).totals.claims, 0);
});
test('unbalanced claims, orphan payments and duplicate conflicts stop the report', () => {
  const claim = {
    group: q.group,
    person: 'SYN-P1',
    claim: 'SYN-C',
    encounter: 'SYN-E',
    site: 'SYN-NORTH',
    system: 'SYN-X',
    service: q.from,
    lines: 1,
    billed: 500,
    allowed: 300,
    member: 50,
    liability: 250,
    benchmark: null,
  };
  for (const audience of ['carrier', 'employer', 'stop-loss'] as const) {
    assert.throws(() => projectReport({ ...q, audience }, [
      { ...claim, lines: 0 }, { ...claim, claim: 'SYN-OTHER', lines: 2 },
    ], []));
    assert.throws(() => projectReport({ ...q, audience }, [
      { ...claim, benchmark: NaN }, claim,
    ], []), /INVALID_BENCHMARK/);
  }
  const post = {
    id: 'SYN-1',
    group: q.group,
    claim: claim.claim,
    kind: 'paid' as const,
    date: q.from,
    cents: 250,
  };
  for (const benchmark of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN])
    assert.throws(() => projectReport(q, [{ ...claim, benchmark }], []), /INVALID_BENCHMARK/);
  const zero = projectReport(q, [{ ...claim, benchmark: 0 }], []);
  assert.equal(zero.totals.savings, -300);
  assert.equal(zero.totals.benchmarkClaims, 1);
  assert.throws(() => projectReport(q, [{ ...claim, member: 51 }], []));
  assert.throws(() => projectReport(q, [], [post]));
  assert.throws(() => projectReport(q, [claim], [post, { ...post, cents: 200 }]));
  assert.throws(() => projectReport(q, [claim], [{ ...post, kind: 'returned' }]));
});

test('RP-02 rejects partial savings, inaccurate differences and overflowing benchmark totals', () => {
  const all = sampleReport(q);
  const north = sampleReport({ ...q, site: 'north' });
  for (const [report, changes] of [
    [all, { savings: 4500 }],
    [all, { benchmarkCents: 19500 }],
    [north, { savings: 4501 }],
    [north, { benchmarkClaims: 3 }],
    [north, { discount: 4500 }],
  ] as const) {
    assert.equal(
      ReportResult.safeParse({ ...report, totals: { ...report.totals, ...changes } }).success,
      false,
    );
  }
  assert.equal(sampleReport({ ...q, through: q.from }).totals.savings, null);
  const source = {
    group: q.group,
    person: 'SYN-P1',
    encounter: 'SYN-E1',
    site: 'SYN-NORTH',
    system: 'SYN-X',
    service: q.from,
    lines: 1,
    billed: 500,
    allowed: 300,
    member: 50,
    liability: 250,
    benchmark: Number.MAX_SAFE_INTEGER,
  };
  assert.throws(() =>
    projectReport(
      q,
      [
        { ...source, claim: 'SYN-C1' },
        { ...source, claim: 'SYN-C2' },
      ],
      [],
    ),
  );
});

test('stop-loss matches member totals without exposing claim detail or a second employer', () => {
  const report = sampleReport({ ...q, audience: 'stop-loss' });
  assert.equal(report.audience, 'stop-loss');
  assert.equal(report.participants.length, 2);
  assert.equal(
    report.participants.reduce((n, p) => n + p.net, 0),
    3000,
  );
  assert.equal(report.totals.liability - report.ledgerNet, 20000);
  assert.throws(() => sampleReport({ ...q, audience: 'stop-loss', group: 'SYN-B' }));
  assert.throws(() =>
    ReportResult.parse({
      ...report,
      participants: [report.participants[0], report.participants[0]],
    }),
  );
  assert.throws(() => ReportResult.parse({ ...report, detail: [] }));
});

test('audience reports reject inconsistent ledger, site, service and payment evidence', () => {
  const r = sampleReport({ ...q, audience: 'carrier' });
  assert.equal(r.audience, 'carrier');
  for (const patch of [
    { ledgerNet: 1 },
    { site: 'south' },
    { through: '2026-01-31' },
    { bySite: r.bySite.slice(1) },
    { detail: r.detail.slice(1) },
    ...[
      { claim: r.detail[1]!.claim },
      { payment: null },
      { returned: 0 },
      { site: 'SYN-SOUTH' },
      { service: '2025-01-01' },
      { liability: 9999 },
    ].map((change) => ({ detail: [{ ...r.detail[0], ...change }, ...r.detail.slice(1)] })),
  ])
    assert.equal(ReportResult.safeParse({ ...r, ...patch }).success, false);
});

test('aggregate and stop-loss counts must be possible across the selected sites', () => {
  const employer = sampleReport(q);
  const stop = sampleReport({ ...q, audience: 'stop-loss' });
  for (const report of [employer, stop]) {
    assert.equal(ReportResult.safeParse({
      ...report, totals: { ...report.totals, encounters: 3 },
    }).success, false);
  }
  const north = sampleReport({ ...q, site: 'north' });
  assert.equal(ReportResult.safeParse({
    ...north, bySite: north.bySite.map(s => ({ ...s, totals: { ...s.totals, people: 2 } })),
  }).success, false);
  assert.ok(ReportResult.safeParse({
    ...employer, totals: { ...employer.totals, people: 1 },
  }).success, 'A person may have claims at both sites');
});

test('report dates and posting identities are checked before selecting a cohort', () => {
  const source = {
    group: q.group, person: 'SYN-P1', encounter: 'SYN-E1', claim: 'SYN-C1',
    site: 'SYN-NORTH', system: 'SYN-X', service: q.from, lines: 1,
    billed: 500, allowed: 300, member: 50, liability: 250, benchmark: 400,
  };
  const payment = {
    group: q.group, id: 'SYN-T1', claim: source.claim, kind: 'paid' as const,
    date: '2026-01-20', cents: 250,
  };
  for (const audience of ['employer', 'carrier', 'stop-loss'] as const) {
    for (const basis of ['service', 'payment'] as const) {
      const filter = { ...q, audience, basis, through: '2026-01-31' };
      assert.throws(() => projectReport(filter, [{ ...source, service: 'bad' }], []));
      assert.throws(() => projectReport(filter, [source], [{ ...payment, date: '2026-02-30' }]));
      assert.throws(() => projectReport(filter, [source], [{ ...payment, id: '' }]));
      assert.throws(() => projectReport(filter, [source], [payment, { ...payment, date: '2026-02-01' }]));
      const later = { ...payment, id: 'SYN-T2', kind: 'returned' as const, date: '2026-02-01' };
      const valid = projectReport(filter, [source], [payment, payment, later, { ...payment, group: 'SYN-B', date: 'bad' }]);
      assert.equal(valid.totals.net, 250);
      assert.equal(valid.totals.claims, 1);
    }
  }
});

test('a shared encounter needs one patient across sites before any audience is projected', () => {
  const source = {
    group: q.group, person: 'SYN-P1', encounter: 'SYN-E1', claim: 'SYN-C1',
    site: 'SYN-NORTH', system: 'SYN-X', service: q.from, lines: 1,
    billed: 500, allowed: 300, member: 50, liability: 250, benchmark: 400,
  };
  const other = { ...source, claim: 'SYN-C2', site: 'SYN-SOUTH' };
  for (const audience of ['employer', 'carrier', 'stop-loss'] as const) {
    const filter = { ...q, audience };
    const valid = projectReport(filter, [source, other], []);
    assert.equal(valid.totals.claims, 2);
    assert.equal(valid.totals.encounters, 1);
    const fewerClaims = projectReport(filter, [source], []);
    assert.notDeepEqual(fewerClaims.totals, valid.totals);
    assert.deepEqual(reportAgreement(fewerClaims), reportAgreement(valid));
    assert.throws(() => projectReport({ ...filter, site: 'north' }, [source, { ...other, person: 'SYN-P2' }], []));
  }
  const report = projectReport({ ...q, audience: 'carrier' }, [
    source,
    { ...source, claim: 'SYN-C2' },
    { ...source, claim: 'SYN-C3', person: 'SYN-P2', encounter: 'SYN-E2' },
  ], []);
  assert.equal(report.audience, 'carrier');
  // Distinct counts, site totals and ledger still match after this edit.
  const detail = report.detail.map((r, i) => i === 1 ? { ...r, person: 'SYN-P2' } : r);
  assert.equal(ReportResult.safeParse({ ...report, detail }).success, false);
});

test('recipient and purpose follow the selected employer and audience on preview and export', () => {
  const carrier = sampleReport({ ...q, audience: 'carrier' });
  const other = sampleReport({ ...q, audience: 'carrier', group: 'SYN-B' });
  const stop = sampleReport({ ...q, audience: 'stop-loss' });
  for (const disclosure of [
    other.disclosure,
    { ...carrier.disclosure, recipient: 'SYN-YUZU' },
    { ...carrier.disclosure, purpose: stop.disclosure.purpose },
    { ...carrier.disclosure, roles: ['admin'] },
  ]) {
    const changed = { ...carrier, disclosure };
    assert.equal(ReportResult.safeParse(changed).success, false);
    assert.throws(() => reportCsv(changed));
  }
  assert.doesNotMatch(reportCsv(stop), /SYN-STOP-LOSS|SYN-C1|SYN-E1/);
  assert.doesNotMatch(reportCsv(sampleReport(q)), /SYN-P1|SYN-C1/);
});


test('carrier and stop-loss rows must reconcile to each selected person even with balanced totals', () => {
  const carrier = sampleReport({ ...q, audience: 'carrier' });
  const stop = sampleReport({ ...q, audience: 'stop-loss' });
  assert.equal(carrier.audience, 'carrier');
  assert.equal(stop.audience, 'stop-loss');
  const evidence = carrier.detail.map(row => ({ ...row, group: q.group }));
  for (const report of [carrier, stop]) {
    verifyReportOwners(report, [...evidence].reverse());
    assert.throws(() => verifyReportOwners(report, evidence.map(row => ({ ...row, group: 'SYN-B' }))), /OWNER_MISMATCH/);
    assert.throws(() => verifyReportOwners(report, evidence.slice(1)), /OWNER_MISMATCH/);
    assert.throws(() => verifyReportOwners(report, [...evidence, ...evidence]), /OWNER_MISMATCH/);
  }
  for (const field of ['lines','billed','allowed','member','gross','returned'] as const) {
    const shifted = evidence.map((row, i) => ({ ...row, [field]: row[field] + (i === 0 ? 1 : i === 1 ? -1 : 0) }));
    assert.throws(() => verifyReportOwners(carrier, shifted), /OWNER_MISMATCH/);
  }
  for (const field of ['payment','returnDate'] as const) {
    const changed = evidence.map(row => ({ ...row, [field]: '2026-12-31' }));
    assert.throws(() => verifyReportOwners(carrier, changed), /OWNER_MISMATCH/);
  }
  const renamed = ReportResult.parse({ ...carrier, detail: carrier.detail.map(row =>
    row.person === 'SYN-P1' ? { ...row, person: 'SYN-P3' } : row) });
  assert.throws(() => verifyReportOwners(renamed, evidence), /OWNER_MISMATCH/);
  const swapped = ReportResult.parse({ ...stop, participants: stop.participants.map((row, i) =>
    ({ ...row, person: stop.participants[1 - i]!.person })) });
  assert.throws(() => verifyReportOwners(swapped, evidence), /OWNER_MISMATCH/);
  const shifted = ReportResult.parse({ ...stop, participants: stop.participants.map((row, i) =>
    ({ ...row, liability: row.liability + (i ? 1 : -1) })) });
  assert.throws(() => verifyReportOwners(shifted, evidence), /OWNER_MISMATCH/);
});

test('agreement binds disclosure terms and fields without copying report rows', () => {
  const scopes = new Set<string>();
  for (const change of [
    {}, { site: 'north' }, { group: 'SYN-B' }, { audience: 'carrier' },
    { audience: 'stop-loss' }, { basis: 'payment' }, { from: '2026-02-01' }, { through: '2026-01-31' },
  ] as const) {
    const report = sampleReport({ ...q, ...change });
    const agreement = reportAgreement(report);
    assert.deepEqual(agreement.fields, reportCsv(report).split('\r\n')[0]!.split(','));
    assert.equal(agreement.recipient, report.disclosure.recipient);
    assert.equal(agreement.purpose, report.disclosure.purpose);
    assert.doesNotMatch(JSON.stringify(agreement), /SYN-[PEC][0-9]|"totals"|"detail"|"participants"/);
    assert.ok(!scopes.has(JSON.stringify(agreement)));
    scopes.add(JSON.stringify(agreement));
    assert.deepEqual(reportAgreement({ ...report, bySite: [...report.bySite].reverse() }), agreement);
  }
});
