import { ServicePeriod, type EmployerChange, type Operator } from '@rez-claims/contracts';
import { syntheticSetupGaps } from './syntheticRouting.js';

export function employerReadiness(
  history: EmployerChange[],
  group: string,
  date: string,
  reportingGroup: string | undefined,
  role: Operator,
) {
  if (role !== 'admin' && role !== 'sandbox')
    return { error: 'Administrator access required' } as const;
  if (!ServicePeriod.safeParse({ from: date, through: date }).success)
    return { error: 'Choose a valid service date' } as const;
  const entries = history.filter((e) => e.group === group);
  const registration = entries.find((e) => e.action === 'register_employer');
  if (!registration) return { error: 'Register the employer first' } as const;
  const active = (e: { start: string; end: string }) => e.start <= date && date <= e.end;
  const routes = entries.filter((e) => e.action === 'add_route').filter(active);
  const terms = history.filter((e) => e.action === 'add_coverage').filter(active);
  const people = new Map<string, number>();
  for (const t of terms) people.set(t.personId, (people.get(t.personId) ?? 0) + 1);
  const local = terms.filter((e) => e.group === group);
  const gaps = new Set<string>();
  const records = routes.map((route) => {
    const { plan, system, location, schedule, funding, contract } = route;
    const missing = syntheticSetupGaps(
      { group, plan, roster: registration.roster, schedule, funding, reportingGroup },
      role,
    );
    if (
      routes.some(
        (other) =>
          other !== route &&
          other.plan === plan &&
          other.system === system &&
          other.location === location,
      )
    )
      missing.push('duplicateRoute');
    const members = local.filter((t) => t.plan === plan);
    if (!members.length) missing.push('coverage');
    if (members.some((t) => people.get(t.personId)! > 1)) missing.push('overlap');
    for (const issue of missing) gaps.add(issue);
    return {
      plan,
      system,
      location,
      schedule,
      funding,
      contract,
      comparison: route.comparison,
      members: members.length,
      missing,
    };
  });
  if (!records.length) {
    gaps.add('route');
    if (!local.length) gaps.add('coverage');
    if (reportingGroup !== group) gaps.add('reportingGroup');
  }
  const unrouted = [
    ...new Set(local.filter((t) => !routes.some((r) => r.plan === t.plan)).map((t) => t.plan)),
  ];
  if (unrouted.length) gaps.add('unrouted');
  if (local.some((t) => people.get(t.personId)! > 1)) gaps.add('overlap');
  return {
    group,
    date,
    roster: registration.roster,
    issuer: registration.issuer,
    records,
    unrouted,
    gaps: [...gaps],
  };
}

type Site = { plan: string; system: string; location: string };
const shiftDay = (date: string, direction: 1 | -1) =>
  new Date(Date.parse(date + 'T00:00:00Z') + direction * 86400000).toISOString().slice(0, 10);

// Enrollment and route ranges are inclusive. Only a start or the day following
// an end can change the result. Include outside groups for the same people.
export function employerPeriod(
  history: EmployerChange[],
  group: string,
  from: string,
  through: string,
  reportingGroup: string | undefined,
  role: Operator,
  required?: Site,
  request?: { form: 'PB' | 'HB_OUTPATIENT'; network?: string },
) {
  if (role !== 'admin' && role !== 'sandbox')
    return { error: 'Administrator access required' } as const;
  if (!ServicePeriod.safeParse({ from, through }).success)
    return { error: 'Choose valid dates with the end on or after the start.' } as const;
  if (request && !required) return { error: 'Choose a plan and site for this claim type.' } as const;
  const people = new Set(
    history.flatMap((e) => (e.group === group && e.action === 'add_coverage' ? [e.personId] : [])),
  );
  const relevant = history.filter(
    (e) => e.group === group || (e.action === 'add_coverage' && people.has(e.personId)),
  );
  const boundaries = new Set([from]);
  for (const e of relevant) {
    if (e.action === 'register_employer' || e.end < from || e.start > through) continue;
    if (e.start > from) boundaries.add(e.start);
    if (e.end < through) boundaries.add(shiftDay(e.end, 1));
  }
  const starts = [...boundaries].sort();
  const windows = [];
  // A continuous membership can outlast the assignment used by a single claim.
  let initialNetwork: string | undefined;
  let initial: { contract: string; schedule: string; funding: string } | undefined;
  for (const [i, start] of starts.entries()) {
    const result = employerReadiness(relevant, group, start, reportingGroup, role);
    if (result.error) return { error: result.error } as const;
    const changes: Record<string, { initial: string; current: string }> = {};
    if (required) {
      const routes = result.records.filter(
        (r) => r.plan === required.plan && r.system === required.system && r.location === required.location,
      );
      if (!routes.length) result.gaps.push('site');
      if (request && routes.length === 1) {
        const { comparison, contract, schedule, funding } = routes[0]!;
        if (!comparison?.confirmed) result.gaps.push('comparisonOff');
        else {
          if (comparison.forms !== 'BOTH' && comparison.forms !== request.form)
            result.gaps.push('claimType');
          if (request.network && comparison.network !== request.network)
            result.gaps.push('network');
          if (start === from) initialNetwork = comparison.network;
          if (!request.network && initialNetwork && initialNetwork !== comparison.network) {
            result.gaps.push('networkChanged');
            changes.networkChanged = { initial: initialNetwork, current: comparison.network };
          }
        }
        // The dated financial assignments exist even when comparison is off.
        const current = { contract, schedule, funding };
        initial ??= current;
        for (const field of ['schedule', 'contract', 'funding'] as const) {
          if (current[field] === initial[field]) continue;
          const reason = field + 'Changed';
          result.gaps.push(reason);
          changes[reason] = { initial: initial[field], current: current[field] };
        }
      }
    }
    const next = starts[i + 1];
    windows.push({ ...result, changes, through: next ? shiftDay(next, -1) : through });
  }
  return { windows, clear: windows.every((w) => !w.gaps.length) };
}
