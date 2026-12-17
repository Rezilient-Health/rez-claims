import type { EmployerChange } from '@rez-claims/contracts';

// Called on one group's complete history. A unique revision serializes competing writes.
export function checkEmployerChange(history: EmployerChange[], next: EmployerChange) {
  if (
    history.length !== next.revision ||
    history.some((e, i) => e.group !== next.group || e.revision !== i)
  )
    throw Error('STALE_GROUP');
  if (next.action === 'register_employer') return;
  if (history[0]?.action !== 'register_employer' || next.start > next.end)
    throw Error('INVALID_PERIOD');
  const overlap = (r: { start: string; end: string }) => r.start <= next.end && next.start <= r.end;
  if (next.action === 'add_route') {
    if (
      history.some(
        (e) =>
          e.action === 'add_route' &&
          e.plan === next.plan &&
          e.system === next.system &&
          e.location === next.location &&
          overlap(e),
      )
    )
      throw Error('OVERLAPPING_ROUTE');
    return;
  }
  if (
    !history.some(
      (e) =>
        e.action === 'add_route' &&
        e.plan === next.plan &&
        e.start <= next.start &&
        e.end >= next.end,
    )
  )
    throw Error('MISSING_PLAN_ROUTE');
  if (
    history.some(
      (e) =>
        e.action === 'add_coverage' &&
        overlap(e) &&
        (e.personId === next.personId ||
          (e.eligibilityId === next.eligibilityId && e.individual === next.individual)),
    )
  )
    throw Error('OVERLAPPING_COVERAGE');
}
