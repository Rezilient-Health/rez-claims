import type { LocalRuns, PatientLinkProblem } from '@rez-claims/contracts';

type Claim = Pick<LocalRuns[number]['claims'][number], 'patientLinkProblems' | 'referenceIssues'>;

// A registry disagreement can still have a trustworthy original receipt.
// Older responses without specific findings cannot establish that distinction.
export function receiptOnHold(claim: Claim) {
  const problems = claim.patientLinkProblems;
  return problems?.length
    ? problems.some(problem => ['RECEIPT', 'DUPLICATE_RECEIPT', 'ARCHIVE'].includes(problem))
    : !!claim.referenceIssues?.includes('PATIENT_LINK_MISMATCH');
}

const checks: Record<PatientLinkProblem, [string, string]> = {
  MISSING_LINK: [
    'Patient link missing',
    'Locate the patient record created at intake and verify the individual identifier against the original 837.',
  ],
  REGISTRY: [
    'Registry link differs',
    'Compare the linked registry record with the individual on the original 837. Do not use a shared subscriber ID to relink the claim.',
  ],
  MEMBER: [
    'Member ID differs',
    'Verify the submitted member ID against the original 837 and the enrollment record for the service date.',
  ],
  PAYER: [
    'Payer ID differs',
    'Compare the payer on the original 837 with the recorded payer before checking eligibility.',
  ],
  RECEIPT: [
    'Receipt link differs',
    'Trace the claim to its original intake receipt before using the linked file.',
  ],
  DUPLICATE_RECEIPT: [
    'Duplicate receipt linked',
    'Locate the first receipt and compare the submissions before reviewing the patient link.',
  ],
  ARCHIVE: [
    'Archive reference differs',
    'Verify the archive reference and file digest against the original intake receipt before using the 837.',
  ],
};

export function patientLinkSummary(claim: Claim) {
  const problems = claim.patientLinkProblems;
  if (!problems?.length) return 'Check patient link';
  return checks[problems[0]!][0] + (problems.length > 1 ? ' +' + (problems.length - 1) : '');
}

export function patientLinkGuidance(claim: Claim) {
  const problems = claim.patientLinkProblems;
  const first = problems?.[0];
  if (!first) return undefined;
  return 'Operations · ' + checks[first][0] + '. ' + checks[first][1] +
    (problems.length > 1 ? ' Review all findings under Patient and coverage.' : '') +
    ' Approval and payment remain on hold.';
}

export function PatientLinkEvidence({ claim, receipt = false }: { claim: Claim; receipt?: boolean }) {
  return <section aria-label="Patient link verification">
    <strong>Operations review</strong>
    <p>{receipt
      ? 'Patient history is hidden until Operations verifies the link. The fields below come from the synthetic input.'
      : 'Patient details are hidden until the original link is verified.'}</p>
    {claim.patientLinkProblems?.map(problem => <div className="patient-link-check" key={problem}>
      <strong>{checks[problem][0]}</strong>
      <span>{checks[problem][1]}</span>
    </div>)}
  </section>;
}
