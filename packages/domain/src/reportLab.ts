import {
  sampleDisclosure, consistentEncounterOwners, ReportClaimSource, ReportJournalEntry,
  ReportResult, ReportRequest, ReportLine,
} from '@rez-claims/contracts';
type Source = Omit<ReportLine, 'gross' | 'returned' | 'net' | 'payment' | 'returnDate'> & {
  group: string;
  benchmark: number | null;
};
type Posting = {
  id: string;
  group: string;
  claim: string;
  kind: 'paid' | 'returned';
  date: string;
  cents: number;
};
function unique<T>(rows: T[], key: (r: T) => string) {
  const map = new Map<string, T>();
  for (const r of rows) {
    const old = map.get(key(r));
    if (old && JSON.stringify(old) !== JSON.stringify(r)) throw Error('CONFLICTING_REPORT_SOURCE');
    map.set(key(r), r);
  }
  return [...map.values()];
}
// Compare the final recipient rows with the selected source records before they
// leave the service. Balanced totals alone cannot identify a substituted person.
export function verifyReportOwners(
  report: ReportResult,
  selected: readonly (ReportLine & { group: string })[],
) {
  if (report.audience === 'employer') return;
  const fail = () => { throw Error('REPORT_OWNER_MISMATCH'); };
  const claims = new Map(selected.map(r => [r.claim, r]));
  if (selected.some(r => r.group !== report.group)) fail();
  if (claims.size !== selected.length || claims.size !== report.totals.claims) fail();
  if (report.audience === 'carrier') {
    for (const row of report.detail) {
      const source = claims.get(row.claim);
      if (!source || source.person !== row.person || source.encounter !== row.encounter ||
          source.service !== row.service || source.site !== row.site || source.system !== row.system ||
          source.lines !== row.lines || source.billed !== row.billed || source.allowed !== row.allowed ||
          source.member !== row.member || source.liability !== row.liability ||
          source.payment !== row.payment || source.returnDate !== row.returnDate ||
          source.gross !== row.gross || source.returned !== row.returned || source.net !== row.net) fail();
      claims.delete(row.claim);
    }
    if (claims.size) fail();
    return;
  }
  const people = new Map(report.participants.map(row => [row.person, { ...row }]));
  for (const source of selected) {
    const row = people.get(source.person);
    if (!row) return fail();
    row.claims--;
    row.liability -= source.liability;
    row.net -= source.net;
  }
  for (const row of people.values()) if (row.claims || row.liability || row.net) fail();
}

export function projectReport(request: ReportRequest, claims: Source[], journal: Posting[]) {
  const q = ReportRequest.parse(request);
  const within = (date: string) => date >= q.from && date <= q.through;
  const scoped = unique(
    claims.filter((c) => c.group === q.group).map((c) => {
      // Validate before duplicate comparison, which serializes NaN as null.
      if (c.benchmark !== null && (!Number.isSafeInteger(c.benchmark) || c.benchmark < 0))
        throw Error('INVALID_BENCHMARK');
      return ReportClaimSource.parse(c);
    }),
    (c) => c.claim,
  );
  if (!consistentEncounterOwners(scoped)) throw Error('CONFLICTING_ENCOUNTER_OWNER');
  // A replay cannot move a payment across the cutoff by reusing its ID.
  const postings = unique(
    journal.filter(e => e.group === q.group).map(e => ReportJournalEntry.parse(e)),
    e => e.id,
  ).filter(e => e.date <= q.through);
  const benchmarks = new Map<string, number | null>();
  const detail: ReportLine[] = [];
  const selected = new Set<string>();
  const byClaim = new Map(scoped.map(c => [c.claim, [] as Posting[]]));
  for (const e of postings) {
    const entries = byClaim.get(e.claim);
    if (!entries) throw Error('INVALID_POSTING');
    entries.push(e);
  }
  for (const c of scoped) {
    if (q.site !== 'all' && c.site !== 'SYN-' + q.site.toUpperCase()) continue;
    const entries = byClaim.get(c.claim)!;
    const pay = entries.filter((e) => e.kind === 'paid');
    const back = entries.filter((e) => e.kind === 'returned');
    if (
      pay.length > 1 ||
      back.length > 1 ||
      c.billed < c.allowed ||
      c.allowed !== c.member + c.liability ||
      (pay[0] && (pay[0].date < c.service || pay[0].cents !== c.liability)) ||
      (back[0] && (!pay[0] || back[0].date < pay[0].date || back[0].cents !== pay[0].cents))
    )
      throw Error('UNBALANCED_REPORT');
    const included = q.basis === 'service' ? within(c.service) : !!pay[0] && within(pay[0].date);
    if (!included) continue;
    const { group, benchmark, ...fields } = c;
    benchmarks.set(c.claim, benchmark);
    selected.add(c.claim);
    const gross = pay[0]?.cents ?? 0,
      returned = back[0]?.cents ?? 0;
    detail.push(
      ReportLine.parse({
        ...fields,
        payment: pay[0]?.date ?? null,
        returnDate: back[0]?.date ?? null,
        gross,
        returned,
        net: gross - returned,
      }),
    );
  }
  function summarize(rows: ReportLine[]) {
    const sum = (
      k: 'lines' | 'billed' | 'allowed' | 'member' | 'liability' | 'gross' | 'returned' | 'net',
    ) => rows.reduce((n, r) => n + r[k], 0);
    const billed = sum('billed'),
      allowed = sum('allowed');
    const covered = rows.filter((r) => benchmarks.get(r.claim) != null);
    const benchmarkCents =
      covered.length && covered.length === rows.length
        ? covered.reduce((n, r) => n + benchmarks.get(r.claim)!, 0)
        : null;
    return {
      people: new Set(rows.map((r) => r.person)).size,
      encounters: new Set(rows.map((r) => r.encounter)).size,
      claims: rows.length,
      lines: sum('lines'),
      billed,
      allowed,
      member: sum('member'),
      liability: sum('liability'),
      gross: sum('gross'),
      returned: sum('returned'),
      net: sum('net'),
      discount: billed - allowed,
      benchmarkClaims: covered.length,
      benchmarkCents,
      savings: benchmarkCents === null ? null : benchmarkCents - allowed,
    };
  }
  const totals = summarize(detail);
  const ledgerNet = postings
    .filter((e) => selected.has(e.claim))
    .reduce((n, e) => n + (e.kind === 'paid' ? e.cents : -e.cents), 0);
  if (totals.net !== ledgerNet) throw Error('LEDGER_MISMATCH');
  const bySite = unique(
    detail.map(({ site, system }) => ({ site, system })),
    (r) => JSON.stringify(r),
  ).map((pair) => ({
    ...pair,
    totals: summarize(detail.filter((d) => d.site === pair.site && d.system === pair.system)),
  }));
  const common = { ...q, disclosure: sampleDisclosure(q), benchmarkSource: 'SYN-REFERENCE-2026', totals, bySite, ledgerNet };
  function checked(output: unknown) {
    const report = ReportResult.parse(output);
    if (report.audience === 'employer') return report;
    const evidence = scoped.filter(c => selected.has(c.claim)).map(c => {
      const entries = byClaim.get(c.claim)!;
      const payment = entries.find(item => item.kind === 'paid');
      const reversal = entries.find(item => item.kind === 'returned');
      return {
        ...c,
        payment: payment?.date ?? null, returnDate: reversal?.date ?? null,
        gross: payment?.cents ?? 0, returned: reversal?.cents ?? 0,
        net: entries.reduce((sum, e) => sum + (e.kind === 'paid' ? e.cents : -e.cents), 0),
      };
    });
    verifyReportOwners(report, evidence);
    return report;
  }
  if (q.audience === 'stop-loss') {
    const people = new Map<
      string,
      { person: string; claims: number; liability: number; net: number }
    >();
    for (const line of detail) {
      const item = people.get(line.person) ?? {
        person: line.person,
        claims: 0,
        liability: 0,
        net: 0,
      };
      item.claims++;
      item.liability += line.liability;
      item.net += line.net;
      people.set(line.person, item);
    }
    return checked({ ...common, participants: [...people.values()] });
  }
  return checked(
    q.audience === 'carrier'
      ? { ...common, audience: 'carrier', detail }
      : { ...common, audience: 'employer' },
  );
}

export function sampleReport(q: ReportRequest) {
  const first: Source = {
    group: 'SYN-A',
    claim: 'SYN-C1',
    encounter: 'SYN-E1',
    person: 'SYN-P1',
    service: '2026-01-02',
    site: 'SYN-NORTH',
    system: 'SYN-X',
    lines: 2,
    billed: 20000,
    allowed: 12000,
    member: 2000,
    liability: 10000,
    benchmark: 15000,
  };
  const second = {
    ...first,
    claim: 'SYN-C2',
    lines: 1,
    billed: 5000,
    allowed: 3000,
    member: 0,
    liability: 3000,
    benchmark: 4500,
  };
  const third = {
    ...first,
    claim: 'SYN-C3',
    encounter: 'SYN-E2',
    person: 'SYN-P2',
    site: 'SYN-SOUTH',
    system: 'SYN-Y',
    service: '2026-02-01',
    benchmark: null,
  };
  const other = {
    ...first,
    group: 'SYN-B',
    claim: 'SYN-C4',
    person: 'SYN-P3',
    encounter: 'SYN-E3',
  };
  const post: Posting = {
    group: 'SYN-A',
    id: 'SYN-T1',
    claim: first.claim,
    date: '2026-01-21',
    kind: 'paid',
    cents: 10000,
  };
  return projectReport(
    q,
    [first, first, second, third, other],
    [
      post,
      post,
      { ...post, id: 'SYN-T2', claim: second.claim, date: '2026-02-10', cents: 3000 },
      { ...post, id: 'SYN-T3', date: '2026-02-15', kind: 'returned' },
      { ...post, group: 'SYN-B', id: 'SYN-T4', claim: other.claim },
    ],
  );
}
