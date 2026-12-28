import {
  TestBenchmark,
  RegisteredReport,
  ServicePeriod,
  type EmployerChange,
} from '@rez-claims/contracts';

type Claim = {
  id?: string;
  source?: { digest: string; lines: number[] };
  personId: string | null;
  site?: { system: string; location: string } | null;
  dates: string[];
  billed: number;
  approved: number;
  payment: string;
  events: { action: string; amount: number | null }[];
};
// Synthetic cohort only. Retain all lines and later returns for a claim.
function firstService(dates: string[]) {
  if (!dates.length) throw Error('MISSING_SERVICE_DATE');
  for (const date of dates)
    if (!ServicePeriod.safeParse({from: date, through: date}).success) throw Error('INVALID_SERVICE_DATE');
  return dates.reduce((a, b) => (a < b ? a : b));
}
export function firstServiceInPeriod(dates: string[], period: ServicePeriod) {
  const first = firstService(dates);
  ServicePeriod.parse(period);
  return period.from <= first && first <= period.through;
}
type Coverage = Extract<EmployerChange, { action: 'add_coverage' }>;
type Reason = RegisteredReport['unresolved'][number]['reason'];
type Attribution = { reason: Reason } | { group: string; plan: string };
// Coverage labels are derived from registered service periods. Never infer ownership.
export function coverageLookup(history: EmployerChange[]) {
  const byPerson = new Map<string, Coverage[]>();
  for (const entry of history) {
    if (entry.action !== 'add_coverage') continue;
    const group = byPerson.get(entry.personId);
    if (group) group.push(entry);
    else byPerson.set(entry.personId, [entry]);
  }
  return (c: Pick<Claim, 'personId' | 'dates'>): Attribution => {
    if (!c.personId) return { reason: 'Missing identity' };
    const terms = byPerson.get(c.personId) ?? [];
    const matches = c.dates.map((date) =>
      terms.filter((term) => term.start <= date && date <= term.end),
    );
    if (matches.some((rows) => rows.length > 1)) return { reason: 'Overlapping coverage' };
    const first = matches[0]?.[0];
    if (!first || matches.some((rows) => !rows.length)) return { reason: 'No coverage' };
    if (matches.some((rows) => rows[0]!.group !== first.group || rows[0]!.plan !== first.plan))
      return { reason: 'Group or plan changed' };
    return { group: first.group, plan: first.plan };
  };
}
type Entry = Claim & { settled: number; returned: number };
function sum(rows: Entry[]) {
  const add = (k: 'billed' | 'approved' | 'settled' | 'returned') =>
    rows.reduce((n, row) => n + row[k], 0);
  const settled = add('settled'),
    returned = add('returned'),
    net = settled - returned;
  return {
    people: new Set(rows.flatMap((c) => (c.personId ? [c.personId] : []))).size,
    claims: rows.length,
    lines: rows.reduce((n, c) => n + c.dates.length, 0),
    billed: add('billed'),
    approved: add('approved'),
    billedDifference: add('billed') - add('approved'),
    settled,
    returned,
    net,
    outstanding: add('approved') - net,
  };
}
export function registeredReport(
  batch: string,
  claims: Claim[],
  history: EmployerChange[],
  ledger: { settled: number; returned: number },
  reference?: TestBenchmark,
) {
  const benchmark = reference === undefined ? undefined : TestBenchmark.parse(reference);
  const index = new Map<string, TestBenchmark['entries']>();
  const seen = new Set<string>();
  for (const item of benchmark?.entries ?? []) {
    if (item.batch !== batch) continue;
    const id = JSON.stringify([item.claim, item.line]);
    const matches = index.get(id) ?? [];
    matches.push(item);
    index.set(id, matches);
  }
  const assign = coverageLookup(history);
  const routes = history.filter((r) => r.action === 'add_route');
  const buckets = new Map<string, { key: Attribution; rows: Entry[] }>();
  const all: Entry[] = [];
  const claimIds = new Set<string>();
  for (const c of claims) {
    firstService(c.dates);
    if (c.id !== undefined) {
      const key = c.id.toLowerCase();
      if (!key || claimIds.has(key)) throw Error('INVALID_REPORT_CLAIM_ID');
      claimIds.add(key);
    }
    if (c.source && (c.source.lines.length !== c.dates.length ||
      new Set(c.source.lines).size !== c.dates.length ||
      c.source.lines.some(line => !Number.isSafeInteger(line) || line < 1)))
      throw Error('INVALID_REPORT_LINES');
    const approval = c.events.filter((e) => e.action === 'APPROVE');
    if (
      approval.length !== 1 ||
      approval[0]!.amount !== c.approved ||
      !Number.isSafeInteger(c.billed) ||
      c.billed < c.approved
    )
      throw Error('UNVERIFIED_APPROVAL');
    const pay = c.events.filter((e) => e.action === 'SETTLE');
    const back = c.events.filter((e) => e.action === 'PAYMENT_RETURNED');
    const paid = ['SETTLED', 'RECONCILED'].includes(c.payment);
    if (
      !Number.isSafeInteger(c.approved) ||
      c.approved <= 0 ||
      pay.length !== Number(paid) ||
      back.length > 1 ||
      (paid && pay[0]!.amount !== c.approved) ||
      (back.length && (!paid || back[0]!.amount !== c.approved))
    )
      throw Error('INVALID_SETTLEMENT');
    const entry = { ...c, settled: pay[0]?.amount ?? 0, returned: back[0]?.amount ?? 0 };
    all.push(entry);
    const key = assign(c),
      id = JSON.stringify(key);
    if (!buckets.has(id)) buckets.set(id, { key, rows: [] });
    buckets.get(id)!.rows.push(entry);
  }
  const employers = new Map<string, Entry[]>();
  const groups: RegisteredReport['groups'] = [],
    unresolved: RegisteredReport['unresolved'] = [];
  for (const { key, rows } of buckets.values()) {
    const totals = sum(rows);
    if ('reason' in key) unresolved.push({ ...key, totals });
    else {
      // A site is reportable only if every line has exactly one matching route.
      const sites = new Map<string, { site: NonNullable<Claim['site']> | null; rows: Entry[] }>();
      const counts = { matched: 0, missing: 0, conflicting: 0, unverifiedSite: 0 };
      let amount = 0;
      for (const row of rows) {
        const candidate = row.site;
        const site =
          candidate &&
          row.dates.every(
            (date) =>
              routes.filter(
                (r) =>
                  r.group === key.group &&
                  r.plan === key.plan &&
                  r.system === candidate.system &&
                  r.location === candidate.location &&
                  r.start <= date &&
                  date <= r.end,
              ).length === 1,
          )
            ? candidate
            : null;
        if (benchmark) {
          for (const [i, date] of row.dates.entries()) {
            const line = row.source?.lines[i];
            const service = JSON.stringify([row.id, line]);
            if (!site) {
              counts.unverifiedSite++;
              continue;
            }
            if (!row.id || !line || !row.source) {
              counts.missing++;
              continue;
            }
            if (seen.has(service)) throw Error('DUPLICATE_BENCHMARK_SERVICE');
            seen.add(service);
            const matches = index.get(service) ?? [];
            const entry = matches[0];
            if (!entry) counts.missing++;
            else if (
              matches.length !== 1 ||
              entry.digest !== row.source.digest ||
              entry.date !== date ||
              entry.group !== key.group ||
              entry.plan !== key.plan ||
              entry.system !== site.system ||
              entry.location !== site.location
            )
              counts.conflicting++;
            else {
              counts.matched++;
              amount += entry.amount;
            }
          }
        }
        const id = JSON.stringify(site ? [site.system, site.location] : null);
        if (!sites.has(id)) sites.set(id, { site, rows: [] });
        sites.get(id)!.rows.push(row);
      }
      groups.push({
        ...key,
        totals,
        ...(benchmark && {
          benchmark: {
            source: benchmark.source,
            revision: benchmark.revision,
            ...counts,
            amount: counts.matched === totals.lines ? amount : null,
          },
        }),
        sites: [...sites.values()].map((bucket) => ({
          site: bucket.site,
          totals: sum(bucket.rows),
        })),
      });
      const entries = employers.get(key.group) ?? [];
      entries.push(...rows);
      employers.set(key.group, entries);
    }
  }
  const totals = sum(all);
  if (ledger.settled !== totals.settled || ledger.returned !== totals.returned)
    throw Error('REPORT_MISMATCH');
  return RegisteredReport.parse({
    batch,
    totals,
    employers: [...employers].map(([group, entries]) => ({ group, totals: sum(entries) })),
    groups,
    unresolved,
    excluded: unresolved.reduce((n, r) => n + r.totals.claims, 0),
    ledgerNet: ledger.settled - ledger.returned,
  });
}
