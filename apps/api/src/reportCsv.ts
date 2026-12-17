import type { RegisteredReport, ReportResult, ReportRequest } from '@rez-claims/contracts';
export function reportCsv(report: ReportResult, q: ReportRequest) {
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
  const prefix = [report.group, q.basis, q.from, q.through, q.site];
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
          [...header, ...counts, ...financial],
          ...report.bySite.map((r) => [
            ...prefix,
            r.site,
            r.system,
            ...counts.map((k) => r.totals[k]),
            ...financial.map((k) => r.totals[k]),
          ]),
        ];
  // Keys, dates, enums and integer cents have been checked by the strict schemas.
  return rows.map((r) => r.join(',')).join('\r\n') + '\r\n';
}

export function registeredCsv(rows: RegisteredReport['groups']) {
  return (
    [
      'group,plan,people,approvedClaims,lines,billedCents,approvedCents,billedLessApprovedCents,settledCents,returnedCents,netCents,outstandingCents',
      ...rows.map(({ group, plan, totals: t }) =>
        [
          group,
          plan,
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
        ].join(','),
      ),
    ].join('\r\n') + '\r\n'
  );
}
