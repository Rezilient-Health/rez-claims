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
  if (planRouteGap(history, next)) throw Error('MISSING_PLAN_ROUTE');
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

// A version change within a plan does not end membership. Follow one site
// continuously, without joining fragments from unrelated locations.
export function planRouteGap(
  history: EmployerChange[],
  term: Extract<EmployerChange, { action: 'add_coverage' }>,
) {
  const routes = history
    .filter((e) => e.action === 'add_route')
    .filter(
      (e) =>
        e.group === term.group &&
        e.plan === term.plan &&
        e.start <= term.end &&
        term.start <= e.end,
    )
    .sort((a, b) => a.start.localeCompare(b.start));
  const cursors = new Map<string, string>();
  let furthest = term.start;
  for (const route of routes) {
    const key = route.system + '/' + route.location;
    const cursor = cursors.get(key) ?? term.start;
    if (route.start > cursor || route.end < cursor) continue;
    if (route.end >= term.end) return null;
    const day = new Date(route.end + 'T00:00:00Z');
    day.setUTCDate(day.getUTCDate() + 1);
    const following = day.toISOString().slice(0, 10);
    cursors.set(key, following);
    if (following > furthest) furthest = following;
  }
  return furthest;
}
