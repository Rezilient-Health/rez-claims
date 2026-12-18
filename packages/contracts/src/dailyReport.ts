import { z } from 'zod';
import { bankHoldSummary, claimTotals, type Overview } from './operations.js';

export const DailyQuery = z
  .strictObject({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    source: z.enum(['local', 's3']).optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to);

export function dailyReport(
  data: Pick<Overview, 'runs' | 'rows'>,
  { from, to, source }: z.infer<typeof DailyQuery>,
) {
  const ids = new Set(
    data.runs.filter((r) => !source || (source === 's3') === r.s3).map((r) => r.id),
  );
  const rows = data.rows.filter(
    (r) =>
      ids.has(r.batch) && (!from || r.at.slice(0, 10) >= from) && (!to || r.at.slice(0, 10) <= to),
  );
  const { holds, conflicts, reserved } = bankHoldSummary(rows);

  const days = new Map<string, typeof rows>();
  for (const r of rows) {
    const d = z.iso.date().parse(r.at.slice(0, 10));
    if (!days.has(d)) days.set(d, []);
    days.get(d)!.push(r);
  }
  const daily = [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, items]) => ({
      day,
      ...claimTotals(items),
      disputed: bankHoldSummary(items).conflicts > 0,
    }));
  const csv = [
    'dateUTC,received,approved,held,escalated,billedCents,approvedCents,netPaidCents,outstandingCents,returnedCents,adjustmentCents,meanApprovalMinutes,acknowledged',
    ...daily.map((d) =>
      [
        d.day,
        d.received,
        d.approved,
        d.held,
        d.escalated,
        d.billed,
        d.approvedCents,
        d.paid,
        d.outstanding,
        d.returned,
        d.adjustment,
        d.averageMinutes,
        d.acknowledged,
      ].join(','),
    ),
  ].join('\r\n');
  return {
    holds,
    conflicts,
    reserved,
    totals: claimTotals(rows),
    daily,
    csv: conflicts || !daily.length ? null : csv,
  };
}
