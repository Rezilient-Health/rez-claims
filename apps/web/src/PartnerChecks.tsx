import { partnerChecks } from '@rez-claims/domain/review-readiness';

export function PartnerChecks() {
  return (
    <details className="partner-checks">
      <summary>Partner acceptance pending · View requirements</summary>
      <p>
        The simulated 999 only confirms the sample response. Both claim types still need independent
        testing.
      </p>
      <ul>
        {partnerChecks.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </details>
  );
}
