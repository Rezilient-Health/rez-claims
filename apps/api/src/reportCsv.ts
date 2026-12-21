import type { RegisteredReport, ReportResult } from '@rez-claims/contracts';
export function reportCsv(report: ReportResult) {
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
            report.benchmarkSource,
            r.totals.benchmarkClaims,
            r.totals.benchmarkCents,
          ]),
        ];
  // Keys, dates, enums and integer cents have been checked by the strict schemas.
  return rows.map((r) => r.join(',')).join('\r\n') + '\r\n';
}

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
