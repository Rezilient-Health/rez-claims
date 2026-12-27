import { siteContinuity } from './employerHistory.js';
import { coverageLookup } from './registeredReport.js';
import { reservationEvidence } from './reservationEvidence.js';
import { type LocalRuns, remittanceTeam, scenarios } from '@rez-claims/contracts';
import { routingOwner, syntheticRouter } from './syntheticRouting.js';

const period = { start: '2026-01-01', end: '2026-12-31' };
const issuer = 'SYN-ISSUER';
const north = {
  ...period,
  group: 'SYN-A',
  plan: 'SYN-BASIC',
  system: 'SYN-X',
  location: 'SYN-NORTH',
  contract: 'SYN-AX',
  schedule: 'SYN-V1',
  funding: 'SYN-FA',
};
const south = {
  ...north,
  system: 'SYN-Y',
  location: 'SYN-SOUTH',
  contract: 'SYN-AY',
  schedule: 'SYN-V2',
};
const other = {
  ...north,
  group: 'SYN-B',
  plan: 'SYN-PLUS',
  contract: 'SYN-BX',
  schedule: 'SYN-V3',
  funding: 'SYN-FB',
};
const routes = [north, south, other] as const;
const profiles = scenarios.map((scenario, index) => {
  const ordinal = scenario === 'possible-duplicate' || scenario === 'exact-duplicate' ? 0 : index;
  const route = routes[ordinal % routes.length]!;
  const eligibilityId = ordinal < 3 ? 'SYN-FAMILY' : 'SYN-ELIG-' + ordinal;
  return {
    scenario,
    route,
    record: {
      ...period,
      issuer,
      group: route.group,
      plan: route.plan,
      eligibilityId,
      individual: 'SYN-IND-' + ordinal,
      person: 'SYN-PERSON-' + ordinal,
      enrollment: 'SYN-COVER-' + ordinal,
    },
  };
});
// Only synthetic local batches have these scenario profiles. No NPI-to-site inference.
export function fixtureSite(scenario: string) {
  const route = profiles.find((p) => p.scenario === scenario)?.route;
  return route ? { system: route.system, location: route.location } : null;
}
const enrollments = profiles
  .filter((p) => !['possible-duplicate', 'exact-duplicate', 'ineligible'].includes(p.scenario))
  .map((p) => p.record);

export const previewModes = [
  'Mixed employers',
  'Missing individual ID',
  'Conflicting identity',
  'Overlapping contracts',
  'Missing location route',
] as const;
export type PreviewMode = (typeof previewModes)[number];
type LocalClaim = LocalRuns[number]['claims'][number];
type Row = Pick<LocalClaim,
  'scenario' | 'id' | 'personId' | 'claim' | 'referenceIssues' | 'acknowledgmentIssue'
> & {
  submission: { lines: { serviceDate: string }[] } | null;
  review: { schedule: string } | null;
};

// A synthetic directory can model alternate routes, but cannot repair a broken
// link to the original receipt or its supporting evidence.
function sourceHold(row: Row) {
  const reason = row.acknowledgmentIssue ? 'ACKNOWLEDGMENT_MISMATCH' : row.referenceIssues?.[0];
  if (!reason) return;
  return { status: 'held' as const, reason, owner: routingOwner(reason) };
}

// Only dates and receipt-side evidence come from the selected run. The profile
// deliberately supplies the identifiers that the fixture 837 cannot establish.
export function previewRouting(rows: readonly Row[], mode: PreviewMode) {
  const resolve = syntheticRouter({
    enrollments,
    routes:
      mode === 'Overlapping contracts'
        ? [...routes, { ...north, contract: 'SYN-CONFLICT' }]
        : mode === 'Missing location route'
          ? [north, other]
          : routes,
  });
  return rows.map((row) => {
    const current = {
      id: row.id,
      scenario: row.scenario,
      state: row.claim,
      schedule: row.review?.schedule ?? null,
      personId: row.personId,
    };
    if (row.claim === 'REJECTED' || row.claim === 'QUEUED')
      return { ...current, status: 'skipped' as const };
    const problem = sourceHold(row);
    if (problem)
      return { ...current, ...problem, group: null, system: null, location: null, evidence: [] };
    if (!row.submission?.lines.length || !row.personId)
      return { ...current, status: 'skipped' as const };
    const { record, route } = profiles.find((p) => p.scenario === row.scenario)!;
    const { group, system, location } = route;
    const challenged = row.scenario === 'professional' || row.scenario === 'possible-duplicate';
    const result = resolve({
      group,
      system,
      location,
      issuer,
      eligibilityId: record.eligibilityId,
      individual: challenged && mode === 'Missing individual ID' ? undefined : record.individual,
      verifiedPerson: challenged && mode === 'Conflicting identity' ? 'SYN-CONFLICT' : undefined,
      serviceDates: row.submission.lines.map((l) => l.serviceDate),
    });
    const source = { ...current, group, system, location };
    if (result.status === 'matched') return { ...source, ...result };
    const owner = routingOwner(result.reason);
    return { ...source, ...result, owner };
  });
}

// This comparison starts after synthetic identity assignment. Membership must
// be checked separately for every service date, including during renewals.
export function registeredRoute(
  history: import('@rez-claims/contracts').EmployerDirectory['history'],
  group: string,
  site: { system: string; location: string },
  row: Row,
) {
  if (['QUEUED', 'REJECTED'].includes(row.claim)) return { status: 'skipped' as const };
  const problem = sourceHold(row);
  if (problem) return { ...problem, date: undefined };
  if (!row.personId || !row.submission?.lines.length)
    return { status: 'skipped' as const };
  const lookup = coverageLookup(history.map((e) => e.change));
  const dates = row.submission.lines.map((line) => line.serviceDate);
  const attribution = lookup({ personId: row.personId, dates });
  const entries = history.filter((e) => e.change.group === group);
  const registration = entries.find((e) => e.change.action === 'register_employer')?.change;
  if (registration?.action !== 'register_employer')
    return { status: 'held' as const, reason: 'GROUP_MISSING' };
  if ('reason' in attribution && attribution.reason === 'Overlapping coverage') {
    const date = dates.find((d) => {
      const line = lookup({ personId: row.personId, dates: [d] });
      return 'reason' in line && line.reason === 'Overlapping coverage';
    });
    return { status: 'held' as const, reason: 'OVERLAPPING_COVERAGE', date };
  }
  const token = (uuid: string) => 'SYN-' + uuid.toUpperCase();
  const enrollments = entries.flatMap(({ change: e, id }) =>
    e.action === 'add_coverage'
      ? [
          {
            group,
            issuer: registration.issuer,
            plan: e.plan,
            person: token(e.personId),
            eligibilityId: e.eligibilityId,
            individual: e.individual,
            enrollment: token(id),
            start: e.start,
            end: e.end,
          },
        ]
      : [],
  );
  const routes = entries.flatMap(({ change: e }) => {
    if (e.action !== 'add_route') return [];
    // This preview compares enrollment and site only. Processing permission
    // belongs to verifyEmployerRoute and cannot be inferred from a site match.
    const { action, revision, comparison, ...route } = e;
    return [route];
  });
  const resolve = syntheticRouter({ enrollments, routes });
  const person = token(row.personId);
  const lines = [];
  for (const { serviceDate: date } of row.submission.lines) {
    const assignment = lookup({ personId: row.personId, dates: [date] });
    if ('group' in assignment && assignment.group !== group)
      return { status: 'held' as const, reason: 'DIFFERENT_EMPLOYER', date };
    const candidates = enrollments.filter(
      (e) => e.person === person && e.start <= date && date <= e.end,
    );
    if (candidates.length !== 1)
      return {
        status: 'held' as const,
        reason: candidates.length ? 'ENROLLMENT_AMBIGUOUS' : 'NO_ACTIVE_ENROLLMENT',
        date,
      };
    const { eligibilityId, individual } = candidates[0]!;
    const result = resolve({
      group,
      issuer: registration.issuer,
      system: site.system,
      location: site.location,
      eligibilityId,
      individual,
      verifiedPerson: person,
      serviceDates: [date],
    });
    if (result.status === 'held') return { status: 'held' as const, reason: result.reason, date };
    lines.push(result.lines[0]!);
  }
  if (new Set(lines.map((line) => line.funding)).size !== 1)
    return { status: 'held' as const, reason: 'FUNDING_CHANGED' };
  if ('group' in attribution) {
    const ordered = [...dates].sort();
    const issue = siteContinuity(
      entries.map((e) => e.change),
      { ...lines.find((line) => line.date === ordered[0])!, ...site },
      ordered[0]!,
      ordered[ordered.length - 1]!,
    );
    if (issue) return { status: 'held' as const, ...issue };
  }
  return { status: 'matched' as const, lines, attribution };
}

type Candidate = Omit<Row, 'review'> & Pick<LocalClaim,
  'approvalAuditIssue' | 'bankIssue' | 'responseIssue' | 'responseProblem' | 'missingAcceptance'
> & {
  payment: string;
  review: { schedule: string; total: number | null } | null;
  events: Parameters<typeof reservationEvidence>[2];
};
export const fundingModes = [...previewModes, 'Missing payee', 'Conflicting payees'] as const;
export type FundingMode = (typeof fundingModes)[number];
type Item = Pick<Row, 'id' | 'scenario'>;
type ProposedGroup = {
  group: string;
  funding: string;
  payee: string;
  total: number;
  items: (Item & { amount: number })[];
};
// An isolated fixture directory. A system identifier alone is never a payee.
const payees = [
  { group: 'SYN-A', system: 'SYN-X', location: 'SYN-NORTH', payee: 'SYN-P1' },
  { group: 'SYN-A', system: 'SYN-Y', location: 'SYN-SOUTH', payee: 'SYN-P2' },
  { group: 'SYN-B', system: 'SYN-X', location: 'SYN-NORTH', payee: 'SYN-P1' },
];
export function previewFunding(rows: readonly Candidate[], mode: FundingMode) {
  const pending = rows.filter(
    (r) => r.claim === 'APPROVED' && ['NONE', 'AWAITING_FUNDS'].includes(r.payment),
  );
  const groups = new Map<string, ProposedGroup>();
  const exceptions: (Item & { owner: string; reason: string })[] = [];
  const directory =
    mode === 'Missing payee'
      ? payees.slice(1)
      : mode === 'Conflicting payees'
        ? [...payees, { ...payees[0]!, payee: 'SYN-P3' }]
        : payees;
  const routes = previewRouting(
    pending,
    mode === 'Missing payee' || mode === 'Conflicting payees' ? 'Mixed employers' : mode,
  );
  const seen = new Set<string>(),
    duplicates = new Set<string>();
  for (const row of rows) {
    // Match the batch approval check, including claims already paid or reserved.
    const id = row.id.trim().toLowerCase();
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  for (const [i, row] of pending.entries()) {
    const route = routes[i]!;
    const item = { id: row.id, scenario: row.scenario };
    const amount = row.review?.total;
    const hold = (owner: string, reason: string) => exceptions.push({ ...item, owner, reason });
    if (!row.id || row.id.trim() !== row.id) {
      hold('Finance', 'Verify claim reference');
      continue;
    }
    if (duplicates.has(row.id.toLowerCase())) {
      hold('Finance', 'Duplicate claim reference');
      continue;
    }
    if (row.approvalAuditIssue || row.bankIssue) {
      hold('Finance', row.approvalAuditIssue ? 'APPROVAL_AUDIT_CONFLICT' : 'BANK_HISTORY_CONFLICT');
      continue;
    }
    if (row.responseIssue) {
      hold(remittanceTeam(row.responseProblem, row.missingAcceptance), 'REMITTANCE_MISMATCH');
      continue;
    }
    if (
      !amount ||
      !Number.isSafeInteger(amount) ||
      !reservationEvidence(row.payment, amount, row.events).valid ||
      !row.events.some((e) => e.action === 'APPROVE' && e.amount === amount)
    ) {
      hold('Finance', 'Verify approval and reservation history');
      continue;
    }
    if (route.status === 'skipped') {
      hold('Benefits', 'Verify identity and service dates');
      continue;
    }
    if (route.status === 'held') {
      hold(route.owner, route.reason);
      continue;
    }
    const matches = directory.filter(
      (p) => p.group === route.group && p.system === route.system && p.location === route.location,
    );
    if (matches.length !== 1) {
      hold('Finance', matches.length ? 'Conflicting payees' : 'Missing payee');
      continue;
    }
    const payee = matches[0]!.payee;
    const funding = route.lines[0]!.funding;
    const key = JSON.stringify([route.group, funding, payee]);
    const group: ProposedGroup = groups.get(key) ?? {
      group: route.group,
      funding,
      payee,
      total: 0,
      items: [],
    };
    group.total += amount;
    if (!Number.isSafeInteger(group.total)) throw Error('UNSAFE_FUNDING_TOTAL');
    group.items.push({ ...item, amount });
    groups.set(key, group);
  }
  return { groups: [...groups.values()], exceptions, pending: pending.length };
}

export function fundingCheck(
  review: ReturnType<typeof previewFunding>,
  balances: ReadonlyMap<string, string>,
) {
  const demand = new Map<string, { group: string; funding: string; required: number }>();
  for (const { group, funding, total } of review.groups) {
    const key = JSON.stringify([group, funding]);
    const required = (demand.get(key)?.required ?? 0) + total;
    if (!Number.isSafeInteger(required)) throw Error('UNSAFE_FUNDING_TOTAL');
    demand.set(key, { group, funding, required });
  }
  const accounts = Array.from(demand, ([key, row]) => {
    const raw = balances.get(key)?.trim() ?? '';
    const match = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(raw);
    const available = match
      ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
      : null;
    const gap = available === null ? null : Math.max(0, row.required - available);
    return { ...row, key, available, gap, invalid: !!raw && !match };
  });
  const status = review.exceptions.length
    ? 'Resolve claim exceptions'
    : !accounts.length
      ? 'No pending approvals'
      : accounts.some((a) => a.gap === null)
        ? 'Check all account balances'
        : accounts.some((a) => a.gap)
          ? 'Funding shortfall · entire run waits'
          : 'All proposed batches covered';
  return { accounts, status };
}

// Use the same service-date attribution as registered reports in the browser.
export { coverageLookup, routingOwner };
export { employerReadiness, employerPeriod } from './employerReadiness.js';
export { planRouteGap } from './employerHistory.js';
