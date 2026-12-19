import { rejectionReview } from '@rez-claims/contracts';
import { useState } from 'react';
import type { LocalRuns, OpsCommand } from '@rez-claims/contracts';
import { money } from './demoModel.js';

type Claim = LocalRuns[number]['claims'][number];
type Decision = Extract<OpsCommand, { action: 'review_rejection' }>;

export function RejectionReview({
  claim,
  blocked,
  authorized,
  busy,
  submit,
}: {
  claim: Claim;
  blocked: boolean;
  authorized: boolean;
  busy: boolean;
  submit: (command: Decision) => void;
}) {
  const [checked, confirm] = useState(false);
  const file = claim.documents.find((d) => d.kind === '835');
  const response = file?.response;
  const settled = claim.events.find((e) => e.action === 'SETTLE');
  const returned = claim.events.find((e) => e.action === 'PAYMENT_RETURNED');
  const reviewed = rejectionReview(claim);
  if (
    blocked ||
    claim.responseIssue ||
    claim.bankIssue ||
    (returned && (!settled?.amount || settled.amount !== returned.amount ||
      settled.amount !== claim.review?.total || !returned.evidence_ref)) ||
    !file?.sha256 ||
    !file.sentAt ||
    !file.respondedAt ||
    !file.summary ||
    file.summary.trace !== claim.id ||
    file.summary.amount !== claim.review?.total ||
    (response !== '999_REJECTED' && response !== 'TA1_REJECTED')
  )
    return (
      <p role="alert">
        Review paused. Verify the original 835, response and bank history before recording a
        decision.
      </p>
    );
  const digest = file.sha256;
  const kind = response.split('_')[0];
  return (
    <section className="rejection-review" aria-label="835 rejection investigation">
      <strong>Operations · {reviewed ? 'Review recorded' : kind + ' rejected the 835'}</strong>
      <p>
        {kind === 'TA1'
          ? 'Compare the interchange envelope and control number with the TA1.'
          : 'Compare the transaction set and group controls with the 999.'}{' '}
        The simulated reply gives no specific error code.
      </p>
      <div className="resolution-records">
        <div>
          <strong>Original 835</strong>
          <span>{money(file.summary.amount)} · Published</span>
          <span>{new Date(file.sentAt).toLocaleString()}</span>
        </div>
        <div>
          <strong>Gateway reply</strong>
          <span>{kind} · Rejected</span>
          <span>{new Date(file.respondedAt).toLocaleString()}</span>
        </div>
        <div>
          <strong>Bank payment</strong>
          {returned ? (
            <>
              <span>Returned · Unpaid</span>
              <span>Original settlement · {money(file.summary.amount)}</span>
              <span>Net paid · $0.00</span>
            </>
          ) : (
            <>
              <span>{settled ? 'Settled' : 'Awaiting settlement'}</span>
              <span>{settled?.amount != null ? money(settled.amount) : 'Check with Finance'}</span>
            </>
          )}
        </div>
      </div>
      <details>
        <summary>Delivery and payment references</summary>
        <p>835 document · {file.id}</p>
        <p>SHA-256 · {digest}</p>
        <p>Claim and trace · {file.summary.trace}</p>
        {settled?.bank_reference && <p>Settlement reference · {settled.bank_reference}</p>}
        {returned && <p>Return reference · {returned.evidence_ref}</p>}
      </details>
      <p>
        Reconciliation stays blocked. Preserve this delivery and obtain correction instructions from
        the clearinghouse. Do not repeat the payment.
      </p>
      {reviewed ? (
        <strong>
          Reviewed {new Date(reviewed.at).toLocaleString()} · Awaiting correction instructions
        </strong>
      ) : authorized ? (
        <>
          <label>
            <input
              type="checkbox"
              checked={checked}
              disabled={busy}
              onChange={(e) => confirm(e.target.checked)}
            />{' '}
            I compared this {kind} rejection with the delivery and payment history.
          </label>
          <button
            className="run-button"
            disabled={!checked || busy}
            onClick={() =>
              submit({
                action: 'review_rejection',
                id: claim.id,
                version: claim.version,
                documentId: file.id,
                digest,
                response,
              })
            }
          >
            Record rejection review
          </button>
        </>
      ) : (
        <strong>Only Operations can record this review.</strong>
      )}
    </section>
  );
}
