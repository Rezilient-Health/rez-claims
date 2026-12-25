import { planRequests, type PlanEvent } from '@rez-claims/contracts';

export type Enrollment = {
  group: string;
  plan: string;
  start: string;
  end: string;
  personId: string;
  recordedAt: string;
};
// A damaged decision can disagree on either side of the employer boundary.
// Block only affected lines and never return the other party's terms.
export function inconsistentPublications(events: PlanEvent[], asOf: string) {
  const proposals = new Map(events.filter(e => e.action === 'propose').map(e => [e.id, e]));
  const known = (at: string) => Date.parse(at) <= Date.parse(asOf);
  const affected: PlanEvent['line'][] = [];
  const decisions = new Map<string, PlanEvent[]>();
  for (const event of events) {
    if ((event.action !== 'publish' && event.action !== 'reject') || !known(event.at)) continue;
    const list = decisions.get(event.request) ?? [];
    list.push(event);
    decisions.set(event.request, list);
  }
  for (const [id, rows] of decisions) {
    const proposal = proposals.get(id);
    if (proposal && !known(proposal.at)) continue;
    for (const decision of rows) {
      if (decision.action !== 'publish') continue;
      const a = proposal?.line, b = decision.line;
      if (proposal && a && rows.length === 1 && proposal.request === proposal.id &&
          proposal.version === decision.version && Date.parse(proposal.at) <= Date.parse(decision.at) &&
          a.group === b.group && a.service === b.service &&
          a.reference.plan === b.reference.plan && a.reference.kind === b.reference.kind &&
          a.reference.section === b.reference.section && a.reference.version === b.reference.version &&
          a.reference.start === b.reference.start && a.reference.end === b.reference.end) continue;
      if (a) affected.push(a);
      affected.push(b);
    }
  }
  return affected;
}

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
  if (inconsistentPublications(events, asOf).some(line =>
    line.group === group && line.service === service && line.reference.plan === plan && active(line.reference)))
    return { group, plan, status: 'Conflicting provisions', publicationMismatch: true } as const;
  const versions = planRequests(events.filter(e => known(e.at))).filter(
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
