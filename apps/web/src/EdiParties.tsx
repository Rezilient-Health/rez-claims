import type { EdiProfile } from '@rez-claims/contracts';
import type { compareGeneratedPair } from '@rez-claims/x12/examples';
import { EdiEvidence } from './EdiEvidence.js';

const labels = {
  provider: 'Billing provider and payee',
  subscriber: 'Subscriber',
  patient: 'Patient',
};
const followUp = {
  provider: 'Confirm who is authorized to receive payment for this provider.',
  subscriber: 'Verify the subscriber against enrollment for the service date.',
  patient: 'Verify the individual patient on the original claim. Shared coverage alone cannot identify a dependent.',
};

export function EdiParties({ parties, ...sources }: {
  parties: NonNullable<ReturnType<typeof compareGeneratedPair>['parties']>;
  profile: EdiProfile;
  claims: string[];
  remit: string;
}) {
  const { checks, claim, self } = parties;
  const conflicts = checks.filter(check => !check.matches);
  const fields = [...conflicts, ...checks.filter(check => check.matches)]
    .flatMap(({ role, submitted, reported }) => [
      { ...submitted, label: role === 'provider' ? 'Billing provider' : role === 'patient' && self ? 'Patient (self)' : labels[role] },
      { ...reported, label: role === 'provider' ? 'Payee' : labels[role] },
    ]);
  return <section className="edi-result edi-parties" aria-label={'Identity comparison · ' + claim}>
    <div className="edi-summary">
      <strong>{self ? 'Patient is the subscriber' : 'Dependent patient'}</strong>
      <EdiEvidence {...sources} fields={fields} title={'Inspect identities · ' + claim} />
    </div>
    <div className="edi-fields">
      {checks.map(({ role, matches, submitted, reported }) => <div key={role}>
        <strong>{labels[role]}</strong>
        {matches ? <p data-result="Match">Match · {submitted.value}</p> : <>
          <p data-result="Mismatch">837 · {submitted.value}<br />835 · {reported.value}</p>
          <p>{followUp[role]}</p>
        </>}
      </div>)}
    </div>
  </section>;
}
