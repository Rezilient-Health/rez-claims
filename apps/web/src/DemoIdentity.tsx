import type { Claim } from '@rez-claims/contracts';

export function DemoIdentity({ claim }: { claim: Claim }) {
  return (
    <section className="demo-identity" aria-label="Synthetic patient and coverage">
      <strong>{claim.patient.name}</strong>
      <dl>
        <div>
          <dt>Claims patient ID</dt>
          <dd>{claim.patient.id}</dd>
        </div>
        <div>
          <dt>Claim ID</dt>
          <dd>{claim.id}</dd>
        </div>
        <div>
          <dt>Member ID</dt>
          <dd>{claim.member}</dd>
        </div>
        <div>
          <dt>Submitted payer (837)</dt>
          <dd>{claim.submittedPayerId}</dd>
        </div>
      </dl>
      <small>Demo registry · MPI not linked · Payer unverified</small>
    </section>
  );
}
