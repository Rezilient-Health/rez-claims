import { planRequests, type PlanEvent } from '@rez-claims/contracts';

export type Enrollment = {
  group: string;
  plan: string;
  start: string;
  end: string;
  personId: string;
  recordedAt: string;
};
export function resolvePlan(
  events: PlanEvent[],
  coverage: Enrollment[],
  line: {
    personId: string | null;
    submittedGroup?: string | undefined;
    service: string;
    date: string;
    asOf: string;
  },
) {
  const { personId, service, date, asOf } = line;
  const active = (p: { start: string; end: string }) => p.start <= date && date <= p.end;
  const known = (at: string) => Date.parse(at) <= Date.parse(asOf);
  const eligible = coverage.filter(
    (c) => personId && c.personId === personId && known(c.recordedAt) && active(c),
  );
  if (eligible.length !== 1)
    return { status: eligible.length ? 'Ambiguous enrollment' : 'Missing enrollment' } as const;
  const { group, plan } = eligible[0]!;
  if (line.submittedGroup !== undefined && line.submittedGroup !== group)
    return { status: 'Group conflict' } as const;
  const versions = planRequests(events).filter(
    (e) =>
      e.decision?.action === 'publish' &&
      known(e.at) &&
      known(e.decision.at) &&
      e.line.group === group &&
      e.line.reference.plan === plan &&
      active(e.line.reference),
  );
  if (!versions.length) return { group, plan, status: 'Missing version' } as const;
  const matches = versions.filter((v) => v.line.service === service);
  if (!matches.length) return { group, plan, status: 'Missing provision' } as const;
  // A correction replaces only the exact service interval it was approved for.
  const periods = new Map<string, typeof matches>();
  for (const row of matches) {
    const { start, end } = row.line.reference;
    const key = start + '/' + end;
    const current = periods.get(key);
    if (!current || row.version > current[0]!.version) periods.set(key, [row]);
    else if (row.version === current[0]!.version) current.push(row);
  }
  const candidates = [...periods.values()].flat();
  if (candidates.length !== 1) {
    // Never surface unrelated enrollments, superseded revisions, request IDs or correspondence.
    const conflicts = candidates.map(({ version, line: { reference } }) => ({
      revision: version, kind: reference.kind, section: reference.section,
      document: reference.version, start: reference.start, end: reference.end,
    })).sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) ||
      a.revision - b.revision || a.section.localeCompare(b.section) ||
      a.document.localeCompare(b.document) || a.kind.localeCompare(b.kind));
    return { group, plan, status: 'Conflicting provisions', conflicts } as const;
  }
  const match = candidates[0]!;
  return {
    group,
    plan,
    status: 'Matched',
    request: match.id,
    version: match.version,
    reference: match.line.reference,
  } as const;
}

type DatedRoute = Extract<
  import('@rez-claims/contracts').EmployerChange,
  { action: 'add_route' }
> & { recordedAt: string };

// Enrollment determines the group. Never pick a facility by array order or
// assume that a published benefit also makes the dated fee schedule usable.
export function planRoute(
  routes: DatedRoute[],
  input: {
    group: string;
    plan: string;
    date: string;
    asOf: string;
    form?: ReturnType<typeof import('./localPricing.js').claimForm>;
    submittedGroup?: string;
    site?: { system: string; location: string };
  },
) {
  const { group, plan, date, asOf, site } = input;
  if (input.submittedGroup !== undefined && input.submittedGroup !== group)
    return { status: 'Group conflict' } as const;
  const active = routes.filter(
    (r) =>
      r.group === group &&
      r.plan === plan &&
      r.start <= date &&
      date <= r.end &&
      Date.parse(r.recordedAt) <= Date.parse(asOf) &&
      (!site || (site.system === r.system && site.location === r.location)),
  );
  if (!active.length) return { status: 'Missing route' } as const;
  if (active.length !== 1) {
    // Show the dated routing evidence only. No funding account or comparison terms.
    const candidates = active.map(({ system, location, schedule, start, end }) => ({
      system, location, schedule, start, end,
    }));
    return { status: 'Competing routes', candidates } as const;
  }
  const { system, location, contract, schedule, comparison } = active[0]!;
  if (comparison && (!input.form || (comparison.forms !== 'BOTH' && comparison.forms !== input.form)))
    return { status: 'Claim type conflict' } as const;
  return { status: 'Routed', system, location, contract, schedule } as const;
}
