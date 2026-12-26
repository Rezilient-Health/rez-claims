import { z } from 'zod';
import type { Operator } from './operations.js';
const group = z.enum(['SYN-A', 'SYN-B']);
const audience = z.enum(['employer', 'carrier', 'stop-loss']);
export const ReportRequest = z
  .strictObject({
    group,
    audience,
    from: z.iso.date(),
    through: z.iso.date(),
    basis: z.enum(['service', 'payment']),
    site: z.enum(['all', 'north', 'south']),
  })
  .refine((q) => q.from <= q.through);
export type ReportRequest = z.infer<typeof ReportRequest>;

// These fictional recipients describe internal previews only. The caller cannot
// supply a recipient, change the purpose or grant a role access to another group.
type Scope = Pick<ReportRequest, 'audience' | 'group'>;
const previewGrants: ReadonlyArray<Scope & {
  recipient: string;
  purpose: string;
  roles: readonly Operator[];
}> = [
  { group: 'SYN-A', audience: 'employer', recipient: 'SYN-EMPLOYER-A',
    purpose: 'Utilization and funding', roles: ['sandbox', 'admin', 'observer'] },
  { group: 'SYN-B', audience: 'employer', recipient: 'SYN-EMPLOYER-B',
    purpose: 'Utilization and funding', roles: ['sandbox', 'admin'] },
  { group: 'SYN-A', audience: 'carrier', recipient: 'SYN-CARRIER-A',
    purpose: 'Claim reconciliation', roles: ['sandbox', 'admin', 'finance'] },
  { group: 'SYN-B', audience: 'carrier', recipient: 'SYN-CARRIER-B',
    purpose: 'Claim reconciliation', roles: ['sandbox', 'admin'] },
  { group: 'SYN-A', audience: 'stop-loss', recipient: 'SYN-STOP-LOSS-A',
    purpose: 'Member liability review', roles: ['sandbox', 'admin', 'finance'] },
];
function previewGrant(q: Scope) {
  return previewGrants.find((g) => g.group === q.group && g.audience === q.audience);
}
export function mayPreviewReport(role: Operator, q: Scope) {
  return previewGrant(q)?.roles.includes(role) ?? false;
}
export function sampleDisclosure(q: Scope) {
  const grant = previewGrant(q);
  if (!grant) throw Error('UNSUPPORTED_REPORT_SCOPE');
  return { recipient: grant.recipient, purpose: grant.purpose };
}
const value = z.int().nonnegative();
const key = z.string().regex(/^SYN-[A-Z0-9-]+$/);
const amounts = {
  lines: value,
  billed: value,
  allowed: value,
  member: value,
  liability: value,
  gross: value,
  returned: value,
  net: z.int(),
};
const totals = z
  .strictObject({
    ...amounts,
    people: value,
    encounters: value,
    claims: value,
    discount: value,
    benchmarkClaims: value,
    benchmarkCents: value.nullable(),
    savings: z.int().nullable(),
  })
  .refine((t) => {
    if (
      t.allowed !== t.member + t.liability ||
      t.gross > t.liability ||
      t.returned > t.gross ||
      t.net !== t.gross - t.returned ||
      t.people > t.encounters ||
      t.encounters > t.claims ||
      t.lines < t.claims ||
      !!t.claims !== !!t.people ||
      !!t.claims !== !!t.encounters
    )
      return false;
    if (t.benchmarkClaims > t.claims || t.discount !== t.billed - t.allowed) return false;
    if (!t.claims || t.benchmarkClaims !== t.claims)
      return t.benchmarkCents === null && t.savings === null;
    return t.benchmarkCents !== null && t.savings === t.benchmarkCents - t.allowed;
  });
export const ReportLine = z.strictObject({
  ...amounts,
  lines: value.positive(),
  person: key,
  claim: key,
  encounter: key,
  service: z.iso.date(),
  payment: z.iso.date().nullable(),
  returnDate: z.iso.date().nullable(),
  site: key,
  system: key,
});
export type ReportLine = z.infer<typeof ReportLine>;
// Input to the synthetic audience preview only. Parse before date and site
// selection so an invalid date cannot make a posting silently disappear.
export const ReportClaimSource = ReportLine.omit({
  gross: true, returned: true, net: true, payment: true, returnDate: true,
}).extend({ group, benchmark: value.nullable() });

export const ReportJournalEntry = z.strictObject({
  group, id: key, claim: key, kind: z.enum(['paid', 'returned']),
  date: z.iso.date(), cents: value.positive(),
});

export function consistentEncounterOwners(rows: readonly Pick<ReportLine, 'encounter' | 'person'>[]) {
  const owners = new Map<string, string>();
  for (const row of rows) {
    const owner = owners.get(row.encounter);
    if (owner !== undefined && owner !== row.person) return false;
    owners.set(row.encounter, row.person);
  }
  return true;
}

const summary = {
  disclosure: z.strictObject({ recipient: key, purpose: z.string() }),
  benchmarkSource: z.literal('SYN-REFERENCE-2026'),
  basis: ReportRequest.shape.basis,
  site: ReportRequest.shape.site,
  from: ReportRequest.shape.from,
  through: ReportRequest.shape.through,
  group,
  totals,
  bySite: z.array(z.strictObject({ site: key, system: key, totals })),
  ledgerNet: z.int(),
};
export const ReportResult = z
  .discriminatedUnion('audience', [
    z.strictObject({ ...summary, audience: z.literal('employer') }),
    z
      .strictObject({
        ...summary,
        group: z.literal('SYN-A'),
        audience: z.literal('stop-loss'),
        participants: z.array(
          z.strictObject({ person: key, claims: value.positive(), liability: value, net: value }),
        ),
      })
      .refine(
        (r) =>
          new Set(r.participants.map((p) => p.person)).size === r.participants.length &&
          r.participants.length === r.totals.people &&
          r.participants.every((p) => p.net <= p.liability) &&
          (['claims', 'liability', 'net'] as const).every(
            (k) => r.participants.reduce((sum, p) => sum + p[k], 0) === r.totals[k],
          ) &&
          r.ledgerNet === r.totals.net,
      ),
    z.strictObject({ ...summary, audience: z.literal('carrier'), detail: z.array(ReportLine) }),
  ])
  .refine((r) => {
    const grant = previewGrant(r);
    if (!grant || r.disclosure.recipient !== grant.recipient || r.disclosure.purpose !== grant.purpose)
      return false;
    const { bySite, totals: all } = r;
    const amounts = [
      'lines',
      'billed',
      'allowed',
      'member',
      'liability',
      'gross',
      'returned',
      'net',
    ] as const;
    if (
      r.from > r.through ||
      r.ledgerNet !== all.net ||
      // People and encounters can recur at multiple sites. Neither overall
      // count can be smaller than one site or greater than their sum.
      (['people', 'encounters'] as const).some(k =>
        bySite.some(s => s.totals[k] > all[k]) ||
        bySite.reduce((n, s) => n + s.totals[k], 0) < all[k]
      ) ||
      new Set(bySite.map((s) => s.system + '/' + s.site)).size !== bySite.length ||
      bySite.some(
        (s) => !s.totals.claims || (r.site !== 'all' && s.site !== 'SYN-' + r.site.toUpperCase()),
      ) ||
      ([...amounts, 'claims', 'benchmarkClaims'] as const).some(
        (k) => bySite.reduce((n, s) => n + s.totals[k], 0) !== all[k],
      ) ||
      (all.benchmarkCents !== null &&
        bySite.reduce((n, s) => n + (s.totals.benchmarkCents ?? 0), 0) !== all.benchmarkCents)
    )
      return false;
    if (r.audience !== 'carrier') return true;
    const reconciles = (items: ReportLine[], expected: typeof all) =>
      items.length === expected.claims &&
      new Set(items.map((x) => x.person)).size === expected.people &&
      new Set(items.map((x) => x.encounter)).size === expected.encounters &&
      amounts.every((k) => items.reduce((n, x) => n + x[k], 0) === expected[k]);
    return (
      consistentEncounterOwners(r.detail) &&
      new Set(r.detail.map((x) => x.claim)).size === r.detail.length &&
      r.detail.every((x) => {
        const date = r.basis === 'service' ? x.service : x.payment;
        return (
          !!date &&
          date >= r.from &&
          date <= r.through &&
          x.lines > 0 &&
          x.billed >= x.allowed &&
          x.allowed === x.member + x.liability &&
          (x.payment
            ? x.payment >= x.service &&
              x.payment <= r.through &&
              x.gross > 0 &&
              x.gross === x.liability
            : !x.gross) &&
          (x.returnDate
            ? !!x.payment &&
              x.returnDate >= x.payment &&
              x.returnDate <= r.through &&
              x.returned === x.gross
            : !x.returned) &&
          x.net === x.gross - x.returned
        );
      }) &&
      reconciles(r.detail, all) &&
      bySite.every((s) =>
        reconciles(
          r.detail.filter((x) => x.site === s.site && x.system === s.system),
          s.totals,
        ),
      )
    );
  }, 'Report rows do not reconcile to the selected scope');
export type ReportResult = z.infer<typeof ReportResult>;

export function reportCsv(input: ReportResult) {
  const report = ReportResult.parse(input);
  const header = ['group', 'basis', 'from', 'through', 'siteFilter', 'site', 'system'];
  const identity = ['person', 'encounter', 'claim', 'service', 'payment', 'returnDate'] as const;
  const financial = [
    'lines',
    'billed',
    'allowed',
    'member',
    'liability',
    'gross',
    'returned',
    'net',
  ] as const;
  const counts = ['people', 'encounters', 'claims', 'discount', 'savings'] as const;
  const prefix = [report.group, report.basis, report.from, report.through, report.site];
  if (report.audience === 'stop-loss') {
    return (
      [
        [...header.slice(0, 5), 'person', 'claims', 'liability', 'net'],
        ...report.participants.map((p) => [...prefix, p.person, p.claims, p.liability, p.net]),
      ]
        .map((row) => row.join(','))
        .join('\r\n') + '\r\n'
    );
  }
  const rows =
    report.audience === 'carrier'
      ? [
          [...header, ...identity, ...financial],
          ...report.detail.map((r) => [
            ...prefix,
            r.site,
            r.system,
            ...identity.map((k) => r[k]),
            ...financial.map((k) => r[k]),
          ]),
        ]
      : [
          [
            ...header,
            ...counts,
            ...financial,
            'withoutPaymentCents',
            'liabilityLessNetCents',
            'missingBenchmarkClaims',
            'benchmarkSource',
            'benchmarkClaims',
            'benchmarkCents',
          ],
          ...report.bySite.map((r) => [
            ...prefix,
            r.site,
            r.system,
            ...counts.map((k) => r.totals[k]),
            ...financial.map((k) => r.totals[k]),
            r.totals.liability - r.totals.gross,
            r.totals.liability - r.totals.net,
            r.totals.claims - r.totals.benchmarkClaims,
            report.benchmarkSource,
            r.totals.benchmarkClaims,
            r.totals.benchmarkCents,
          ]),
        ];
  // Keys, dates, enums and integer cents have been checked by the strict schemas.
  return rows.map((r) => r.join(',')).join('\r\n') + '\r\n';
}

// Increment the definition revision when aggregation or cutoff semantics change.
// Keep the review scope separate from the changing rows and totals of a preview.
export function reportAgreement(input: ReportResult) {
  const report = ReportResult.parse(input);
  const { group, audience, site, basis, from, through } = report;
  const grain = {
    employer: 'Site and system totals',
    carrier: 'One row per claim',
    'stop-loss': 'One row per person',
  };
  return {
    revision: 1,
    group, audience, site, basis, from, through,
    ...sampleDisclosure(report),
    fields: reportCsv(report).split('\r\n', 1)[0]!.split(','),
    grain: grain[audience],
    units: 'USD cents',
    cutoff: 'Returns through the end date',
    liability: 'Allowed less member share',
    net: 'Gross less returns',
    ...(audience === 'employer' && {
      savings: 'Complete benchmark less allowed charges',
    }),
  };
}
