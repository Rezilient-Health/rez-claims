import { remittanceGuidance } from './remittanceProblem.js';
import { pendingRemittanceReply, rejectionReview } from '@rez-claims/contracts';
import { Link } from 'react-router-dom';
import type { ServiceFinding, LocalRuns } from '@rez-claims/contracts';
type Claim = LocalRuns[number]['claims'][number];
export const checkLabels: Record<ServiceFinding['checks'][number], string> = {
  SERVICE: 'Service code', DATE: 'Service date', UNITS: 'Units', MODIFIERS: 'Modifiers',
  BILLED: 'Billed charge', ADJUSTMENT: 'Adjustment', PAYMENT: 'Payment',
  PRICING: 'Pricing basis', FORMAT: 'Line format',
};

export function RemittanceReply({ claim }: { claim: Claim }) {
  const file = claim.documents.find((d) => d.kind === '835');
  if (!file && !claim.responseIssue) return null;
  const pending = pendingRemittanceReply(claim);
  const returned = claim.events.some((event) => event.action === 'PAYMENT_RETURNED');
  if (!claim.responseIssue && pending && file?.id === pending.documentId) {
    const accepted = pending.response === '999_ACCEPTED';
    const outcome = accepted
      ? '999 accepted'
      : pending.response === '999_REJECTED'
        ? '999 rejected'
        : 'TA1 rejected';
    return (
      <section
        className={'remit-reply' + (accepted ? '' : ' attention')}
        aria-label="Archived 835 reply"
      >
        <strong>Archived reply · {outcome}</strong>
        <p>
          An administrator must confirm the reply against the sent 835.{' '}
          {returned
            ? 'The bank returned this payment. Confirming the reply leaves the claim unpaid.'
            : accepted
            ? 'Finance verifies settlement separately.'
            : 'Operations will review the rejection. Reconciliation stays on hold.'}
        </p>
        <details>
          <summary>Compare reply and sent 835</summary>
          <small>Reply receipt · {pending.receiptId}</small>
          <small>835 document · {file.id}</small>
          <small>Claim trace · {claim.id}</small>
          <small>Matched 835 SHA-256 · {file.sha256}</small>
        </details>
      </section>
    );
  }
  if (claim.responseIssue) {
    const [problem, next] = remittanceGuidance(claim.responseProblem);
    const missing = (action: string) =>
      claim.events.some((event) => event.action === action && !event.actor_id);
    const approval = missing('APPROVE');
    const reservation = missing('RESERVE');
    const expected = claim.remit === 'ACKNOWLEDGED' || claim.payment === 'RECONCILED';
    const accepted = claim.events.some((event) => event.action === '999_ACCEPTED');
    const gap = claim.missingAcceptance;
    return (
      <section className="remit-reply attention" aria-label="835 response">
        <strong>835 response · Verification required</strong>
        <p>{problem}</p>
        <dl className="remit-checks">
          <dt>835 sent</dt>
          <dd>{file?.sentAt ? new Date(file.sentAt).toLocaleString() : 'No publication time'}</dd>
          {(approval || reservation) && (
            <>
              <dt>Missing actor IDs</dt>
              <dd>
                {approval && reservation
                  ? 'Approval and reservation'
                  : approval
                    ? 'Approval'
                    : 'Reservation'}
              </dd>
            </>
          )}
          {expected && (
            <>
              <dt>Expected reply</dt>
              <dd>999 accepted</dd>
              <dt>Recorded reply</dt>
              <dd>
                {file?.response === '999_ACCEPTED'
                  ? '999 accepted'
                  : file?.response === '999_REJECTED'
                    ? '999 rejected'
                    : file?.response === 'TA1_REJECTED'
                      ? 'TA1 rejected'
                      : 'No matching reply'}
              </dd>
              <dt>Reply time</dt>
              <dd>{file?.respondedAt ? new Date(file.respondedAt).toLocaleString() : 'Missing'}</dd>
              <dt>Acceptance event</dt>
              <dd>{accepted ? 'Recorded' : 'Missing'}</dd>
            </>
          )}
        </dl>
        {claim.responseProblem === 'CONTENTS' && !!claim.serviceFindings?.length && (
          <section aria-label="Service discrepancies" className="remit-discrepancies">
            <strong>Services to check</strong>
            {claim.serviceReviews?.some(r => r.current) && (
              <p>Operations recorded the review. Correction pending · Reconciliation on hold.</p>
            )}
            <dl className="remit-checks">
              {claim.serviceFindings.map(({ position, checks }) => (
                <div key={position}>
                  <dt>Line {position}</dt>
                  <dd>{checks.map(check => checkLabels[check]).join(' · ')}</dd>
                </div>
              ))}
            </dl>
            <p>Compare these fields with the original 837 and approved pricing. Disputed 835 values are hidden.</p>
            <Link className="claim-button" to={'/operations/intake?receipt=' + claim.receipt}>
              Review source 837
            </Link>
          </section>
        )}
        <p>{next}</p>
        {gap && (
          <p>Operations should locate the original 999 and compare it with the delivery history.</p>
        )}
        <small>Preserve the original records. Do not resend the 835 or repeat the payout.</small>
      </section>
    );
  }
  const state = file?.responseFailed
    ? 'Reply verification failed'
    : file?.failed
      ? 'Delivery failed'
      : !file?.sent
        ? 'Awaiting publication'
        : file.response === '999_ACCEPTED'
          ? '999 accepted'
          : file.response === '999_REJECTED'
            ? '999 rejected'
            : file.response === 'TA1_REJECTED'
              ? 'TA1 rejected'
              : file.requested
                ? 'Verifying reply'
                : 'Awaiting gateway reply';
  const warning = file?.responseFailed || file?.failed || claim.remit === 'REJECTED';
  const message = file?.responseFailed
    ? 'Check the archived reply before retrying verification.'
    : file?.failed
      ? 'Check the delivery journal before retrying this file.'
      : claim.remit === 'REJECTED'
        ? rejectionReview(claim)
          ? 'Operations reviewed this rejection. Await correction instructions.'
          : 'Review the rejected response with Operations. Do not initiate another payout.'
        : claim.remit === 'ACKNOWLEDGED'
          ? 'The gateway accepted the 835. Bank settlement is tracked separately.'
          : file?.sent
            ? 'Match the reply to this remittance before reconciling.'
            : 'No reply is expected until the 835 is published.';
  return (
    <section className={'remit-reply' + (warning ? ' attention' : '')} aria-label="835 response">
      <strong>835 response · {state}</strong>
      <p>{message}</p>
      {file?.sentAt && <small>Sent {new Date(file.sentAt).toLocaleString()}</small>}
      {file?.respondedAt && (
        <small>Reply recorded {new Date(file.respondedAt).toLocaleString()}</small>
      )}
    </section>
  );
}
