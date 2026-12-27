import type { CanonicalClaim, EmployerChange, MixedEligibility } from '@rez-claims/contracts';
import { checkEligibility } from './eligibility.js';
import { coverageLookup } from './registeredReport.js';

type Snapshot = Parameters<typeof checkEligibility>[0];
type Line = MixedEligibility['lines'][number];

// The intake ID is bound to a verified person before this comparison. Dates may
// cross terms, so a successful first line cannot establish the whole claim.
export function mixedEligibility(
  history: EmployerChange[] | null,
  snapshots: ReadonlyMap<string, Snapshot>,
) {
  const resolve = coverageLookup(history ?? []);
  const groups = history?.filter(r => r.action === 'register_employer');
  const routes = history?.filter(r => r.action === 'add_route') ?? [];
  return (claim: Pick<CanonicalClaim, 'memberId' | 'billingNpi' | 'lines' | 'syntheticParties'>,
    personId: string): MixedEligibility => {
    const dates = claim.lines.map(l => l.serviceDate);
    const combined = resolve({ personId, dates });
    // Only the affected patient's adjacent boundaries belong in a gap finding.
    // Do not disclose another enrollment's plan, group, member or subscriber IDs.
    const terms = history?.filter(r => r.action === 'add_coverage' && r.personId === personId);
    const lines = claim.lines.map(({ lineNo, serviceDate: date }): Line => {
      const line = { lineNo, date };
      if (!history) return { ...line, issue: 'History unavailable' };
      const coverage = resolve({ personId, dates: [date] });
      if ('reason' in coverage) {
        const issue = coverage.reason;
        if (issue !== 'No coverage' && issue !== 'Overlapping coverage') return { ...line, issue };
        let matches = 0;
        let previousEnd: string | undefined;
        let nextStart: string | undefined;
        for (const term of terms ?? []) {
          if (term.action !== 'add_coverage') continue;
          if (term.end < date) {
            if (!previousEnd || term.end > previousEnd) previousEnd = term.end;
          } else if (term.start > date) {
            if (!nextStart || term.start < nextStart) nextStart = term.start;
          } else matches++;
        }
        return { ...line, issue, enrollmentGap: matches ? { matches } : {
          matches, ...(previousEnd && { previousEnd }), ...(nextStart && { nextStart }),
        } };
      }
      const { group, plan } = coverage;
      if (claim.syntheticParties && claim.syntheticParties.groupNumber !== group)
        return { ...line, group, plan, issue: 'Group conflict' };
      const roster = groups?.find(g => g.group === group)?.roster;
      const snapshot = roster ? snapshots.get(roster) : undefined;
      if (!roster || !snapshot) return { ...line, group, plan, ...(roster && { roster }), issue: 'Roster unavailable' };
      const checked = checkEligibility(snapshot, {
        memberId: claim.memberId, employerId: group, billingNpi: claim.billingNpi, serviceDates: [date],
      });
      if (snapshot.records.verifiedThrough && date > snapshot.records.verifiedThrough)
        return { ...line, group, plan, roster, issue: 'Roster update required',
          verifiedThrough: snapshot.records.verifiedThrough,
          ...(!checked.evidence[0]!.providerListed && { providerReview: true as const }) };
      const count = routes.filter(r => r.group === group && r.plan === plan && r.start <= date && date <= r.end).length;
      return { ...line, group, plan, roster, evidence: checked.evidence[0]!, routes: count,
        ...(checked.holds.length && { issue: 'Eligibility check failed' }) };
    });
    const result = (outcome: MixedEligibility['outcome'], owner: MixedEligibility['owner']): MixedEligibility =>
      ({ outcome, owner, lines });
    if (!history) return result('History unavailable', 'Admin');
    if ('reason' in combined) return result(combined.reason, 'Benefits');
    if (lines.some(l => l.issue === 'Group conflict')) return result('Group conflict', 'Benefits');
    if (lines.some(l => l.issue === 'Roster unavailable')) return result('Roster unavailable', 'Admin');
    if (lines.some(l => l.issue === 'Roster update required')) return result('Roster update required', 'Benefits');
    if (lines.some(l => !l.evidence)) return result('Roster unavailable', 'Admin');
    if (lines.some(l => l.issue)) return result('Eligibility check failed', 'Benefits');
    if (lines.some(l => !l.routes)) return result('No dated route', 'Pricing');
    // These archived examples carry no trusted system/location assignment.
    // Even one configured route is not evidence of where care occurred.
    return result('Site required', 'Claims Review');
  };
}
