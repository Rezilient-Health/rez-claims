import { type LocalRuns, scenarios } from '@rez-claims/contracts';
import { syntheticRouter } from './syntheticRouting.js';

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
type Row = Pick<LocalRuns[number]['claims'][number], 'scenario' | 'id' | 'personId' | 'claim'> & {
  submission: { lines: { serviceDate: string }[] } | null;
  review: { schedule: string } | null;
};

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
    if (
      row.claim === 'REJECTED' ||
      !row.submission?.lines.length ||
      !row.personId ||
      row.claim === 'QUEUED'
    )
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
    const owner = result.reason.startsWith('ROUTE_')
      ? 'Pricing'
      : result.reason === 'FUNDING_CHANGED'
        ? 'Finance'
        : 'Benefits';
    return { ...source, ...result, owner };
  });
}
