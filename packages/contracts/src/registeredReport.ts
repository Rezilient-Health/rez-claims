import { z } from 'zod';
const cents = z.int().nonnegative();
const totals = z
  .strictObject({
    claims: cents,
    people: cents,
    lines: cents,
    billed: cents,
    approved: cents,
    billedDifference: cents,
    settled: cents,
    returned: cents,
    net: cents,
    outstanding: cents,
  })
  .refine(
    (t) =>
      t.lines >= t.claims &&
      t.people <= t.claims &&
      (t.claims ? t.approved >= t.claims : !t.lines && !t.billed) &&
      t.billed - t.approved === t.billedDifference &&
      t.settled <= t.approved &&
      t.settled - t.returned === t.net &&
      t.approved - t.net === t.outstanding,
    'Unbalanced payment totals',
  );
const key = z.string().regex(/^SYN-[A-Z0-9][A-Z0-9-]{0,30}$/);

// Isolated internal comparisons only. Never accept benchmark values in a report request.
export const TestBenchmark = z.strictObject({
  mode: z.literal('synthetic-reference'),
  source: key,
  revision: z.int().positive(),
  confirmed: z.literal(true),
  entries: z
    .array(
      z.strictObject({
        group: key,
        plan: key,
        system: key,
        location: key,
        batch: z.uuid(),
        claim: z.uuid(),
        digest: z.string().regex(/^[a-f0-9]{64}$/),
        line: z.int().positive(),
        date: z.iso.date(),
        amount: cents,
      }),
    )
    .min(1),
});
export type TestBenchmark = z.infer<typeof TestBenchmark>;

export const ServicePeriod = z
  .strictObject({ from: z.iso.date(), through: z.iso.date() })
  .refine((p) => p.from <= p.through);
export type ServicePeriod = z.infer<typeof ServicePeriod>;
export const RegisteredQuery = z
  .strictObject({
    batch: z.uuid(),
    baseline: z.uuid().optional(),
    from: z.iso.date().optional(),
    through: z.iso.date().optional(),
  })
  .refine((q) =>
    q.from === undefined ? q.through === undefined : !!q.through && q.from <= q.through,
  )
  .refine((q) => q.batch.toLowerCase() !== q.baseline?.toLowerCase());
export const RegisteredDownload = RegisteredQuery.safeExtend({
  group: key.optional(),
  detail: z.literal('sites').optional(),
  version: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
}).refine((q) => (!q.baseline && !q.detail && !q.from) || !!q.version);
const siteRow = z.strictObject({
  site: z.strictObject({ system: key, location: key }).nullable(),
  totals,
});
const planRow = z
  .strictObject({
    group: key,
    plan: key,
    totals,
    sites: z.array(siteRow).min(1),
    benchmark: z
      .strictObject({
        source: key,
        revision: z.int().positive(),
        matched: cents,
        missing: cents,
        conflicting: cents,
        unverifiedSite: cents,
        amount: cents.nullable(),
      })
      .optional(),
  })
  .refine(
    ({ benchmark: b, totals: t, sites }) =>
      !b ||
      (b.matched + b.missing + b.conflicting + b.unverifiedSite === t.lines &&
        b.unverifiedSite === (sites.find((x) => !x.site)?.totals.lines ?? 0) &&
        (b.matched === t.lines) === (b.amount !== null)),
    'Incomplete benchmark coverage',
  );
export const RegisteredReport = z
  .strictObject({
    batch: z.uuid(),
    period: ServicePeriod.optional(),
    totals,
    excluded: cents,
    ledgerNet: cents,
    employers: z.array(z.strictObject({ group: key, totals })),
    groups: z.array(planRow),
    unresolved: z.array(
      z.strictObject({
        reason: z.enum([
          'Missing identity',
          'No coverage',
          'Overlapping coverage',
          'Group or plan changed',
        ]),
        totals,
      }),
    ),
  })
  .refine((r) => {
    const additive = ['claims', 'lines', 'billed', 'approved', 'settled', 'returned'] as const;
    for (const plan of r.groups) {
      const { sites, totals: parent } = plan;
      if (
        new Set(sites.map((row) => JSON.stringify(row.site))).size !== sites.length ||
        sites.some((row) => !row.totals.people || row.totals.people > parent.people) ||
        sites.reduce((n, row) => n + row.totals.people, 0) < parent.people ||
        additive.some((k) => sites.reduce((n, row) => n + row.totals[k], 0) !== parent[k])
      )
        return false;
    }
    const employers = new Map(r.employers.map((row) => [row.group, row.totals]));
    if (
      employers.size !== r.employers.length ||
      employers.size !== new Set(r.groups.map((row) => row.group)).size
    )
      return false;
    for (const [code, total] of employers) {
      const plans = r.groups.filter((row) => row.group === code);
      if (
        !plans.length ||
        plans.some((row) => row.totals.people > total.people) ||
        plans.reduce((n, row) => n + row.totals.people, 0) < total.people ||
        additive.some((k) => plans.reduce((n, row) => n + row.totals[k], 0) !== total[k])
      )
        return false;
    }
    const rows = [...r.employers, ...r.unresolved];
    if (
      r.ledgerNet !== r.totals.net ||
      new Set(r.groups.map((g) => g.group + ' ' + g.plan)).size !== r.groups.length ||
      new Set(r.unresolved.map((u) => u.reason)).size !== r.unresolved.length ||
      r.unresolved.reduce((n, u) => n + u.totals.claims, 0) !== r.excluded ||
      rows.some((row) => !row.totals.claims || row.totals.people > r.totals.people) ||
      r.groups.some((row) => !row.totals.people) ||
      r.unresolved.some((row) =>
        row.reason === 'Missing identity' ? row.totals.people !== 0 : !row.totals.people,
      )
    )
      return false;
    // A person can appear in several plans. Only claim and financial metrics are additive.
    return (
      rows.reduce((n, row) => n + row.totals.people, 0) >= r.totals.people &&
      additive.every((k) => rows.reduce((n, row) => n + row.totals[k], 0) === r.totals[k])
    );
  }, 'Unreconciled registered report');
export type RegisteredReport = z.infer<typeof RegisteredReport>;

export const RegisteredComparison = z.strictObject({
  current: RegisteredReport,
  baseline: RegisteredReport,
});
export type RegisteredComparison = z.infer<typeof RegisteredComparison>;

// Render only matched plan or site totals. Benchmark and identity data stay out of the export.
export function registeredCsv(rows: RegisteredReport['groups'], sites = false) {
  const measures = (t: RegisteredReport['totals']) => [
    t.people,
    t.claims,
    t.lines,
    t.billed,
    t.approved,
    t.billedDifference,
    t.settled,
    t.returned,
    t.net,
    t.outstanding,
  ];
  const header = [
    'group',
    'plan',
    ...(sites ? ['siteStatus', 'system', 'location'] : []),
    'people',
    'approvedClaims',
    'lines',
    'billedCents',
    'approvedCents',
    'billedLessApprovedCents',
    'settledCents',
    'returnedCents',
    'netCents',
    'outstandingCents',
  ];
  const body = rows.flatMap((row) => {
    const prefix = [row.group, row.plan];
    if (!sites) return [[...prefix, ...measures(row.totals)]];
    return row.sites.map(({ site, totals }) => [
      ...prefix,
      site ? 'synthetic' : 'unverified',
      site?.system ?? '',
      site?.location ?? '',
      ...measures(totals),
    ]);
  });
  return [header, ...body].map((row) => row.join(',')).join('\r\n') + '\r\n';
}

// Only combine plans within one employer and one reference revision.
// The report already reconciles plan approvals to the employer and the run.
export function employerSavings(report: RegisteredReport, group: string) {
  const employer = report.employers.find((e) => e.group === group);
  if (!employer) return null;
  const plans = report.groups.filter((p) => p.group === group);
  const reference = plans[0]?.benchmark;
  if (!reference) return null;
  let amount = 0;
  for (const { benchmark, totals } of plans) {
    if (
      !benchmark ||
      benchmark.source !== reference.source ||
      benchmark.revision !== reference.revision ||
      benchmark.matched !== totals.lines ||
      benchmark.amount === null
    ) return null;
    amount += benchmark.amount;
    if (!Number.isSafeInteger(amount)) return null;
  }
  return {
    source: reference.source,
    revision: reference.revision,
    amount,
    savings: amount - employer.totals.approved,
  };
}

// A change in aggregate savings can reflect utilization as well as rate differences.
export function compareEmployerSavings({ current, baseline }: RegisteredComparison, group: string) {
  if (baseline.batch.toLowerCase() === current.batch.toLowerCase() ||
      baseline.period?.from !== current.period?.from ||
      baseline.period?.through !== current.period?.through)
    return { reason: 'Choose two different runs for the same service period.' } as const;
  const missing = [baseline, current].map(r => !r.employers.some(e => e.group === group));
  if (missing[0] || missing[1]) {
    const scope = missing[0] && missing[1] ? 'Neither run has' : missing[0] ? 'The baseline has no' : 'The selected run has no';
    return { reason: scope + ' matched approvals for this employer.' } as const;
  }
  const before = employerSavings(baseline, group);
  const after = employerSavings(current, group);
  if (!before || !after) {
    const scope = !before && !after ? 'Both runs need' : !before ? 'The baseline needs' : 'The selected run needs';
    return { reason: scope + ' a complete benchmark for every plan under one reference revision.' } as const;
  }
  if (before.source !== after.source || before.revision !== after.revision)
    return { reason: 'The benchmark source or revision differs between runs.' } as const;
  const change = after.savings - before.savings;
  if (!Number.isSafeInteger(change))
    return { reason: 'The difference exceeds the reporting limit.' } as const;
  return { before, after, change } as const;
}
