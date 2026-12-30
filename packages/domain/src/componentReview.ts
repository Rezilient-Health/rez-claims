import {
  ComponentAssignment,
  ComponentPolicy,
  DatedEvidence,
  Participation,
  type EmployerChange,
} from '@rez-claims/contracts';
import { providerParticipation } from './participation.js';
import { verifyEmployerRoute } from './employerHistory.js';
import { coverageLookup } from './registeredReport.js';

type Submission = Omit<Parameters<typeof providerParticipation>[0], 'lines'> & {
  ordinal: number;
  reference: string;
  frequency: string;
  dependent: boolean;
  facility: string;
  otherCoverage: boolean;
  order: string;
  drugDetail: boolean;
  lines: readonly {
    number: string;
    dates: readonly string[];
    code: string;
    revenue: string;
    pos: string;
    rendering?: string;
  }[];
};

export function compareComponents(
  item: Submission,
  assignment: unknown,
  history: EmployerChange[],
  evidence: unknown,
  roster: unknown,
  configuration: unknown,
) {
  const scope = ComponentAssignment.safeParse(assignment).data;
  const policy = ComponentPolicy.safeParse(configuration).data;
  const records = DatedEvidence.safeParse(evidence).data;
  const network = Participation.safeParse(roster).data;
  const blocked = (reason: string, owner = 'Benefits') =>
    ({ status: 'held', reason, owner, paymentAllowed: false }) as const;
  if (
    !scope ||
    !policy ||
    policy.organization !== scope.organization ||
    policy.group !== scope.group ||
    policy.plan !== scope.plan ||
    policy.payer !== scope.payer ||
    policy.location !== scope.location ||
    policy.system !== scope.system ||
    policy.funding !== scope.funding ||
    policy.revision !== scope.policyVersion
  )
    return blocked('Verify payer configuration', 'Integration');
  if (
    item.ordinal !== scope.ordinal ||
    item.reference !== scope.reference ||
    item.group !== scope.group ||
    item.dependent !== (scope.relationship !== 'self') ||
    item.issues.length ||
    item.frequency !== '1' ||
    new Set(item.lines.map((l) => l.number)).size !== item.lines.length
  )
    return blocked('Verify original submission', 'Claims Review');
  if (scope.relationship === 'pending-newborn') return blocked('Confirm newborn enrollment');
  if (item.otherCoverage || item.order !== 'P') return blocked('Confirm coverage order');
  const registration = history.find((h) => h.group === scope.group && h.action === 'register_employer');
  if (registration?.action !== 'register_employer' || registration.issuer !== scope.issuer)
    return blocked('Verify issuer', 'Integration');
  const route = verifyEmployerRoute(history, scope, item);
  if (route) return blocked(route, 'Integration');
  if (
    !records ||
    records.organization !== scope.organization ||
    records.group !== scope.group ||
    records.eligibilityVersion !== scope.eligibilityVersion ||
    records.engagementVersion !== scope.engagementVersion ||
    records.rows.some((r) => r.organization !== scope.organization || r.group !== scope.group) ||
    records.engagement.some((r) => r.organization !== scope.organization || r.group !== scope.group)
  )
    return blocked('Verify evidence scope');
  const dates = item.lines.map((l) => l.dates[0]!.replace(/^(....)(..)(..)$/, '$1-$2-$3'));
  const coverage = coverageLookup(history)({ personId: scope.patientId, dates });
  if ('reason' in coverage) return blocked(coverage.reason);
  if (coverage.group !== scope.group || coverage.plan !== scope.plan)
    return blocked('Verify group and plan');
  for (const date of dates) {
    if (date > records.verifiedThrough) return blocked('Request current coverage evidence');
    const active = (r: { start: string; end: string }) => r.start <= date && date <= r.end;
    const term = history.find(
      (h) => h.action === 'add_coverage' && h.personId === scope.patientId && active(h),
    );
    if (
      term?.action !== 'add_coverage' ||
      term.individual !== scope.individual ||
      term.eligibilityId !== scope.eligibilityId
    )
      return blocked('Verify individual assignment');
    const matches = records.rows.filter(
      (r) => active(r) && (r.patientId === scope.patientId || r.individual === scope.individual),
    );
    const row = matches[0];
    if (
      !row ||
      matches.length !== 1 ||
      row.duplicate ||
      row.status !== 'covered' ||
      row.patientId !== scope.patientId ||
      row.individual !== scope.individual ||
      row.member !== scope.member ||
      row.subscriberId !== scope.subscriberId ||
      row.dependent !== item.dependent ||
      row.eligibilityId !== scope.eligibilityId ||
      row.plan !== scope.plan
    )
      return blocked('Verify individual coverage');
    const engagement = records.engagement.filter(
      (r) => active(r) && r.patientId === scope.patientId && r.location === scope.location,
    );
    if (engagement.length !== 1) return blocked('Verify dated engagement');
    if (!engagement[0]?.engaged) return blocked('Request source correction', 'Claims Review');
  }
  if (!network || network.version !== scope.network) return blocked('Verify network version');

  const lines = item.lines.map((l, index) => {
    const date = dates[index]!;
    const clinician =
      l.rendering ?? item.rendering ?? (item.form === '837I' ? item.attending : undefined);
    const rules = policy.rules.filter(
      (r) =>
        r.start <= date &&
        date <= r.end &&
        r.form === item.form &&
        r.facility === (item.form === '837P' ? l.pos : item.facility) &&
        r.service === l.code &&
        r.revenue === l.revenue &&
        r.billing === item.billingNpi &&
        r.clinician === clinician,
    );
    const decision = rules.some((r) => r.decision === 'exclude')
      ? 'exclude'
      : rules.length === 1
        ? rules[0]!.decision
        : 'unconfirmed';
    return { line: l.number, date, decision };
  });
  const providers = providerParticipation(item, scope.organization, network);
  if (!('findings' in providers) || providers.findings.some((f) => f.result !== 'Matched'))
    return { ...blocked(providers.reason), lines };
  const reason = lines.some((l) => l.decision === 'exclude')
    ? 'Request source correction'
    : lines.some((l) => l.decision === 'bundled')
      ? 'Verify bundled services'
      : lines.some((l) => l.decision !== 'include')
        ? 'Confirm component scope'
        : item.drugDetail
          ? 'Verify drug terms'
          : null;
  if (reason)
    return {
      ...blocked(reason, reason === 'Request source correction' ? 'Claims Review' : 'Benefits'),
      lines,
    };
  return {
    status: 'compare',
    owner: 'Claims Review',
    reason: 'Verify contract pricing',
    lines,
    schedule: scope.schedule,
    connector: policy.connector,
    payer: policy.payer,
    paymentAllowed: false,
  } as const;
}
