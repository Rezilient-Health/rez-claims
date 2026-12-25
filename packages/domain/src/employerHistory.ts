import { ServicePeriod, type EmployerChange } from '@rez-claims/contracts';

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

// Compare a trusted site assignment against the complete, audited group history.
// A match is evidence only. It never authorizes adjudication or a transfer.
export function verifyEmployerRoute(
  history: EmployerChange[],
  scope: import('@rez-claims/contracts').RouteComparison,
  item: {
    group: string;
    form: string;
    facility?: string;
    lines: readonly { dates: readonly string[] }[];
  },
) {
  const form =
    item.form === '837P'
      ? 'PB'
      : item.form === '837I' && item.facility === '13'
        ? 'HB_OUTPATIENT'
        : null;
  const events = history.filter((e) => e.group === scope.group);
  if (
    !form ||
    !item.lines.length ||
    item.group !== scope.group ||
    events.length !== scope.revision ||
    events[0]?.action !== 'register_employer' ||
    events[0].roster !== scope.roster ||
    events.some((e, i) => e.revision !== i)
  )
    return 'Verify dated setup';
  let from = '', through = '';
  for (const line of item.lines) {
    const date = line.dates[0]?.replace(/^(....)(..)(..)$/, '$1-$2-$3');
    if (!date || line.dates.length !== 1 || !ServicePeriod.safeParse({ from: date, through: date }).success)
      return 'Verify service date';
    if (!from || date < from) from = date;
    if (date > through) through = date;
  }
  // Match Admin's inclusive comparison window, including renewals between
  // nonconsecutive service dates. A gap calls for review, never a denial.
  const routes = events.filter((e) => e.action === 'add_route')
    .filter((r) => r.plan === scope.plan && r.system === scope.system &&
      r.location === scope.location && r.start <= through && r.end >= from)
    .sort((a, b) => a.start.localeCompare(b.start));
  let previous: string | undefined;
  for (const route of routes) {
    if (
      (previous === undefined ? route.start > from :
        Date.parse(route.start) - Date.parse(previous) !== 86400000) ||
      !route.comparison?.confirmed ||
      ![form, 'BOTH'].includes(route.comparison.forms) ||
      route.comparison.network !== scope.network ||
      route.schedule !== scope.schedule ||
      route.funding !== scope.funding ||
      route.contract !== scope.contract
    )
      return 'Verify dated setup';
    previous = route.end;
  }
  return previous && previous >= through ? null : 'Verify dated setup';
}
