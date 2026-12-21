import type { Roster } from '@rez-claims/contracts';

type Snapshot = { id: string; sourceHash: string; records: Roster };
type Intake = {
  memberId: string;
  employerId: string;
  billingNpi: string;
  serviceDates: readonly string[];
};
type Hold = 'MEMBER_NOT_FOUND' | 'NOT_ELIGIBLE_ON_DOS' | 'PROVIDER_NOT_ON_LIST';

// Input is a validated roster snapshot and the identifiers from an intake-accepted claim.
export function checkEligibility(snapshot: Snapshot, claim: Intake) {
  const { members, employers, providers } = snapshot.records;
  const candidates = members.filter((m) => m.member === claim.memberId);
  const holds = new Set<Hold>();
  if (!claim.serviceDates.length) throw new Error('MISSING_SERVICE_DATE');
  const evidence = claim.serviceDates.map((date) => {
    if (
      !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      throw new Error('INVALID_SERVICE_DATE');
    const active = (row: { start: string; end: string }) => row.start <= date && date <= row.end;
    const { verifiedThrough } = snapshot.records;
    const stale = verifiedThrough !== undefined && date > verifiedThrough;
    const matches = candidates.filter(active);
    const member = matches.length === 1 ? matches[0] : undefined;
    const engaged = member?.engaged === 'Y';
    const raleigh = member?.raleigh === 'Y';
    const employerActive =
      member?.employer === claim.employerId &&
      employers.filter((e) => e.employer === claim.employerId && active(e)).length === 1;
    const providerListed = providers.filter((p) => p.npi === claim.billingNpi && active(p)).length === 1;
    if (!candidates.length) holds.add('MEMBER_NOT_FOUND');
    else if (stale || !engaged || !raleigh || !employerActive) holds.add('NOT_ELIGIBLE_ON_DOS');
    if (!providerListed) holds.add('PROVIDER_NOT_ON_LIST');
    return { date, ...(verifiedThrough && { verifiedThrough }), covered: !!member, engaged, raleigh, employerActive, providerListed };
  });
  return { snapshotId: snapshot.id, sourceHash: snapshot.sourceHash, evidence, holds: [...holds] };
}
