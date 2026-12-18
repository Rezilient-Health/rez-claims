// Keep these references aligned with docs/DECISIONS.md and docs/READINESS.md.
// Local run results never grant external acceptance.
export const pilotReviews = [
  {
    area: 'Partner exchange',
    references: ['5', '9'],
    reviewers: 'FinThrive and Infrastructure. Coordination and infrastructure owners unassigned.',
    evidence:
      'Confirm licensed guides, identifiers, controls and approved 837P and 837I examples. Verify inbound, archive and outbound paths, retention, Object Lock and pickup.',
  },
  {
    area: 'Eligibility and routing',
    references: ['7'],
    reviewers: 'Roster and identity owners unassigned.',
    evidence:
      'Confirm the roster source, individual and dependent matching, group identifiers and service-date routing. Clarify identity ownership and future MPI authority.',
  },
  {
    area: 'Pricing and benefits',
    references: ['2', '3', '4'],
    reviewers: 'Contract and benefits owners unassigned. Jamie to review pricing.',
    evidence:
      'Obtain signed schedules, effective dates, lesser-of and inpatient rules, benefit responsibility and independent line totals. Confirm balancing and denial rules with the designated reviewers.',
  },
  {
    area: 'Remittance and funding',
    references: ['1', '6', '11'],
    reviewers: 'Alex, Finance, Sam, WakeMed and FinThrive. Richard coordinates test delivery.',
    evidence:
      'Confirm funding, payee, payment method, grouping and 835 timing. Check traces, returns and reconciliation. Record feedback for both 835 examples and the zero-pay decision.',
  },
  {
    area: 'Employee pilot',
    references: ['8', '10', '11'],
    reviewers: 'Compliance, Richard and Jordyn. Authentication owner unassigned.',
    evidence:
      'Confirm BAA, retention, employee authentication, roles and staffing. Exercise the runbook on approved devices and record defects and retests.',
  },
  {
    area: 'Launch',
    references: ['H2.3'],
    reviewers: 'WakeMed, Alex and Sam',
    evidence:
      'Record WakeMed acceptance, Alex’s funding and reconciliation review and Sam’s go-live decision.',
  },
].map((review) => ({ ...review, status: 'Pending' as const }));

export function PilotReviews() {
  return (
    <details className="partner-checks">
      <summary>Pilot decisions · {pilotReviews.length} reviews pending</summary>
      <p>
        These reviews apply across runs. Numbers refer to the decision register. Record approvals
        separately in the controlled system.
      </p>
      <ul>
        {pilotReviews.map(({ area, references, reviewers, evidence }) => (
          <li key={area}>
            <strong>
              {area} · {references.join(', ')}
            </strong>
            <div>{reviewers}</div>
            <div>{evidence}</div>
          </li>
        ))}
      </ul>
    </details>
  );
}
