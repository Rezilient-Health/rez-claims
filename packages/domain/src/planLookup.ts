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
  const versions = planRequests(events).filter(
    (e) =>
      e.decision?.action === 'publish' &&
      known(e.decision.at) &&
      e.line.group === group &&
      e.line.reference.plan === plan &&
      active(e.line.reference),
  );
  if (!versions.length) return { group, plan, status: 'Missing version' } as const;
  const matches = versions.filter((v) => v.line.service === service);
  if (!matches.length) return { group, plan, status: 'Missing provision' } as const;
  // A correction replaces only the exact service interval it was approved for.
  const periods = new Set(matches.map((m) => m.line.reference.start + '/' + m.line.reference.end));
  if (periods.size > 1) return { group, plan, status: 'Conflicting provisions' } as const;
  const match = matches.sort((a, b) => b.version - a.version)[0]!;
  return {
    group,
    plan,
    status: 'Matched',
    request: match.id,
    version: match.version,
    reference: match.line.reference,
  } as const;
}
