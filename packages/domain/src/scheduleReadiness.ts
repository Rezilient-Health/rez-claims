import { ScheduleCoverage, type Schedule } from '@rez-claims/contracts';

type Candidate = Pick<Schedule, 'status' | 'signedBy' | 'effectiveFrom' | 'effectiveThrough'>;

// Read-only check. A matching date and signature alone never authorize pricing.
export function scheduleHold(candidate: Candidate | null, dates: readonly string[]) {
  if (candidate?.status !== 'SIGNED' || !candidate.signedBy?.trim()) return 'SCHEDULE_NOT_SIGNED';
  if (
    !dates.length ||
    dates.some(
      (day) =>
        !/^\d{4}-\d\d-\d\d$/.test(day) ||
        !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0, 10) !== day ||
        day < candidate.effectiveFrom ||
        day > candidate.effectiveThrough,
    )
  )
    return 'SCHEDULE_NOT_EFFECTIVE';
  return null;
}

// The local catalog has no trusted employer/system contract key. Show all
// candidates and never infer priority from import order or choose a rate.
export function scheduleCoverage(
  batch: string,
  rejected: number,
  claims: readonly { id: string; scenario: string; dates: readonly string[] }[],
  versions: readonly (Candidate & { id: string })[],
) {
  return ScheduleCoverage.parse({
    batch,
    rejected,
    claims: claims.map(({ id, scenario, dates }) => {
      const counts = new Map<string, number>();
      for (const date of dates) counts.set(date, (counts.get(date) ?? 0) + 1);
      return {
        id,
        scenario,
        days: [...counts.keys()].sort().map((date) => {
          const signed: string[] = [];
          let unsigned = 0,
            invalid = 0;
          for (const v of versions) {
            if (v.status === 'SUPERSEDED' || v.effectiveFrom > date || v.effectiveThrough < date)
              continue;
            if (v.status === 'PROPOSED') unsigned++;
            else if (scheduleHold(v, [date])) invalid++;
            else signed.push(v.id);
          }
          return { date, lines: counts.get(date), signed: signed.sort(), unsigned, invalid };
        }),
      };
    }),
  });
}
