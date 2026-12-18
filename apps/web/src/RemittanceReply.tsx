import { rejectionReview } from '@rez-claims/contracts';
import type { LocalRuns } from '@rez-claims/contracts';
type Claim = LocalRuns[number]['claims'][number];
export function RemittanceReply({ claim }: { claim: Claim }) {
  const file = claim.documents.find((d) => d.kind === '835');
  if (!file && !claim.responseIssue) return null;
  const pending = claim.pendingReply;
  if (!claim.responseIssue && pending && file?.id === pending.documentId) {
    const accepted = pending.response === '999_ACCEPTED';
    const outcome = accepted ? '999 accepted' :
      pending.response === '999_REJECTED' ? '999 rejected' : 'TA1 rejected';
    return (
      <section className={'remit-reply' + (accepted ? '' : ' attention')} aria-label="Archived 835 reply">
        <strong>Archived reply · {outcome}</strong>
        <p>An administrator must confirm the reply against the sent 835.{' '}
          {accepted ? 'Finance verifies settlement separately.' :
            'Operations will review the rejection. Reconciliation stays on hold.'}</p>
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
  const state = claim.responseIssue
    ? 'Verification required'
    : file?.responseFailed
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
  const warning =
    claim.responseIssue || file?.responseFailed || file?.failed || claim.remit === 'REJECTED';
  const message = claim.responseIssue
    ? 'The file, delivery or response history is inconsistent. Preserve the original records.'
    : file?.responseFailed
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
