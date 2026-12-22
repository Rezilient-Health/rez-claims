import type { RegisteredReport } from '@rez-claims/contracts';
export { reportCsv } from '@rez-claims/contracts';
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
