import { useState } from 'react';
import { allowed, type LocalRuns, type Operator, type OpsCommand } from '@rez-claims/contracts';
import { ClaimAudit } from './ClaimAudit.js';

type Batch = LocalRuns[number];

export function ServiceReview({ claim, batch, role, submit, disabled }: {
  claim: Batch['claims'][number];
  batch: Batch;
  role: Operator;
  submit: (input: OpsCommand) => void;
  disabled: boolean;
}) {
  const [confirmed, confirm] = useState(false);
  const key = claim.serviceReviewKey;
  if (claim.serviceReviewIssue) return (
    <section className="remit-reply" aria-label="Operations service review">
      <strong>Operations · Verify 835 review history</strong>
      <p role="alert">Recording another review is paused. Match the original review to its audit event before resuming.</p>
      <ClaimAudit local={claim} batch={batch} role={role} />
    </section>
  );
  if (!key || !claim.serviceFindings?.length) return null;
  const review = claim.serviceReviews?.find(r => r.current);
  return (
    <section className="remit-reply" aria-label="Operations service review">
      <strong>Operations · {review ? 'Correction pending' : 'Review service discrepancies'}</strong>
      {review ? (
        <p>Reviewed {new Date(review.at).toLocaleString()}. Obtain a verified correction before reconciliation.
          This review did not resend the 835 or change the payment.</p>
      ) : !allowed(role, 'review_services') ? (
        <p>An Operations administrator must review the source and record the discrepancy.</p>
      ) : disabled ? (
        <p>Review paused. Refresh and verify the payment and source evidence.</p>
      ) : (
        <>
          <p>Record the need for a correction in the claim audit trail. The hold stays in place.
            No file or payment will be sent.</p>
          <label className="service-confirm">
            <input type="checkbox" checked={confirmed} onChange={e => confirm(e.target.checked)} />
            I compared the listed services with the original 837 and approved pricing.
          </label>
          <button className="run-button" disabled={!confirmed} onClick={() => {
            confirm(false);
            submit({ action: 'review_services', id: claim.id, version: claim.version,
              evidenceKey: key, confirmed: true });
          }}>Record correction needed</button>
        </>
      )}
      <ClaimAudit local={claim} batch={batch} role={role} />
    </section>
  );
}
