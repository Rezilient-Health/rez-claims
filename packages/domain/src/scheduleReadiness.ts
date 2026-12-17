import type { Schedule } from '@rez-claims/contracts';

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
