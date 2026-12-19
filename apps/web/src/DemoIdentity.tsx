import { Link, useLocation } from 'react-router-dom';
import { stageLabel } from './demoModel.js';
import type { Claim } from '@rez-claims/contracts';

export function DemoIdentity({
  claim,
  claims,
  onNavigate,
}: {
  claim: Claim;
  claims: Claim[];
  onNavigate?: () => void;
}) {
  const { state } = useLocation();
  const visits = claims.filter(
    (other) => other.patient.id === claim.patient.id && other.id !== claim.id,
  );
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
      <details>
        <summary>How to check a patient link</summary>
        Compare the original 837 with the individual patient record and payer on the service date.
        If they disagree, pause approval and payment and ask Operations to verify the source. A
        shared subscriber ID can cover several people.
      </details>
      {visits.length > 0 && (
        <details key={claim.id}>
          <summary>Other claims for this patient · {visits.length}</summary>
          {visits.map((visit) => (
            <div key={visit.id}>
              <Link
                className="patient-history-link"
                state={state}
                onClick={onNavigate}
                to={'/demo/flow?claim=' + visit.id}
              >
                {visit.id} · {visit.serviceDate}
              </Link>
              <div>
                {visit.facility} · {stageLabel(visit.stage)}
              </div>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
