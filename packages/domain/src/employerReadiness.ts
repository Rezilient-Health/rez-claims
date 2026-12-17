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
