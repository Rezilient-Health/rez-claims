import type { MixedEligibility } from '@rez-claims/contracts';

const next: Record<MixedEligibility['outcome'], string> = {
  'History unavailable': 'Check the employer history and audit records before using enrollment.',
  'Missing identity': 'Verify the patient link before checking enrollment.',
  'Overlapping coverage': 'Confirm which enrollment applied on the service date.',
  'No coverage': 'Obtain dated enrollment for this patient and confirm it in Employers.',
  'Group or plan changed': 'Review the plan change across service dates before routing the claim.',
  'Group conflict': 'Compare the submitted group with the registered enrollment.',
  'Roster unavailable': 'Verify the registered roster version in Reference data.',
  'Eligibility check failed': 'Verify the flagged roster checks against the service date.',
  'No dated route': 'Check the plan route and its effective dates with Admin.',
  'Site required': 'Confirm the health system and location before selecting a fee schedule.',
};

export function ReceiptEligibility({ review }: { review: MixedEligibility }) {
  return (
    <section className="receipt-eligibility" aria-label="Dated eligibility">
      <small>Current comparison · Next team · {review.owner}</small>
      <strong>{review.outcome}</strong>
      <span>{next[review.outcome]}</span>
      {review.lines.map(({lineNo, date, group, plan, roster, evidence, issue, routes}) => (
        <div key={lineNo}>
          <b>Line {lineNo} · {date}</b>
          {group && <span>{group} · {plan}</span>}
          {roster && <span>Roster · {roster}</span>}
          {issue && issue !== review.outcome && <strong>{issue}</strong>}
          {evidence && <>
            <ul>
              {([
                ['Coverage', evidence.covered],
                ['Employer', evidence.employerActive],
                ['Engagement', evidence.engaged],
                ['Raleigh', evidence.raleigh],
                ['Provider', evidence.providerListed],
              ] as const).map(([label, passed]) => (
                <li key={label} className={passed ? 'pass' : 'check'}>
                  {label} · {passed ? 'Passed' : 'Check'}
                </li>
              ))}
            </ul>
            <small>Dated routes · {routes} · No schedule selected</small>
          </>}
        </div>
      ))}
    </section>
  );
}
