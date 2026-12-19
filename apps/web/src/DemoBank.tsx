import { paymentHold } from './paymentHold.js';
import { paymentRoute } from './demoModel.js';
import { type Claim } from '@rez-claims/contracts';
import {
  settlementReference,
  returnReference,
  documents,
  money,
  paymentStatus,
  totals,
  trace,
} from './demoModel.js';
import './flow.css';

export function DemoBank({ claim: c }: { claim: Claim }) {
  const route = paymentRoute(c);
  if (!route)
    return (
      <p role="alert">
        Payment route unavailable. Verify the employer and payee before proceeding.
      </p>
    );
  const hold = paymentHold(c);
  const amount = route.amount;
  const billed = totals(c).billed;
  const remit = documents(c).find((d) => d.kind === '835' && d.run === c.run);
  const returned = ['returned', 'returnReviewed', 'returnResolved'].includes(c.stage);
  const receipt = returned && remit;
  const settled = [
    'reconciliation',
    'complete',
    'settledRejected835',
    'awaitingCorrection',
  ].includes(c.stage);
  const reserved = [
    'initiation',
    'remittance',
    'acknowledgment',
    'replyMismatch',
    'rejected835',
    'reviewed835',
    'settlement',
    'bankMismatch',
    'bankCorrection',
  ].includes(c.stage);
  const available = c.stage === 'shortfall' ? amount - 5000 : 500000;
  return (
    <div className="bank">
      <div className="row">
        <strong>Demo Bank</strong>
        <span>{paymentStatus(c) ?? 'Awaiting preparation'}</span>
      </div>
      <section className="demo-transfer" aria-label="Payment route">
        <div>
          <span>Funded by · Employer</span>
          <strong>{route.employer}</strong>
          <span>Claims account</span>
        </div>
        <span className="transfer-arrow" aria-hidden="true">
          →
        </span>
        <div>
          <span>
            {returned ? 'Original payee' : 'Payee'} ·{' '}
            {c.type === 'Professional' ? 'Provider group' : 'Facility'}
          </span>
          <strong>{route.payee}</strong>
          <span>{c.facility} · Demo</span>
        </div>
      </section>
      <p>Rezilient administers this payment on behalf of {route.employer}.</p>
      <div className="row schedule-total">
        <span>Sample fee schedule · {money(billed)} billed</span>
        <strong>{money(amount)} payable</strong>
      </div>
      <div className="bank-balances">
        <div>
          Available<b>{money(available - (settled || reserved ? amount : 0))}</b>
        </div>
        <div>
          Reserved<b>{money(reserved ? amount : 0)}</b>
        </div>
        <div>
          {returned ? 'Net paid' : 'Paid to provider'}
          <b>{money(settled ? amount : 0)}</b>
        </div>
      </div>
      <div className="row">
        <span>
          {returned ? 'Original settlement' : settled ? 'Settled payment' : 'Scheduled payment'}
        </span>
        <strong>{money(amount)}</strong>
      </div>
      <div className="row">
        <span>Trace</span>
        <code>{trace(c)}</code>
      </div>
      {(c.stage === 'bankMismatch' || c.stage === 'bankCorrection') && (
        <section aria-label="Settlement comparison">
          <div className="row">
            <span>Acknowledged 835</span>
            <strong>{money(amount)}</strong>
          </div>
          <div className="row">
            <span>Original bank notice</span>
            <strong>{money(amount - 1000)}</strong>
          </div>
          <p>Original difference · $10.00 short</p>
          {c.stage === 'bankCorrection' && (
            <div className="row">
              <span>Corrected notice</span>
              <strong>{money(amount)}</strong>
            </div>
          )}
          <div className="row">
            <span>Bank trace</span>
            <code>{trace(c)}</code>
          </div>
          <div className="row">
            <span>835 trace</span>
            <code>{trace(c)}</code>
          </div>
        </section>
      )}
      {receipt && (
        <section aria-label="Bank return history">
          <div className="row">
            <span>Returned to account</span>
            <strong>{money(amount)}</strong>
          </div>
          <div className="row">
            <span>Return reference</span>
            <code>{returnReference(c)}</code>
          </div>
          {(
            [
              ['Settled', receipt.settledAt],
              ['Previously reconciled', receipt.reconciledAt],
              ['Returned', receipt.returnedAt],
              ['Review recorded', receipt.reviewedAt],
              ['Return resolved', receipt.resolvedAt],
            ] as const
          ).map(
            ([label, at]) =>
              at && (
                <div className="row" key={label}>
                  <span>{label}</span>
                  <time dateTime={at}>{new Date(at).toLocaleString()}</time>
                </div>
              ),
          )}
        </section>
      )}
      {(settled || returned) && (
        <div className="row">
          <span>Bank reference</span>
          <code>{settlementReference(c)}</code>
        </div>
      )}
      {c.stage === 'shortfall' && (
        <strong>Short by {money(amount - available)} · Payment blocked</strong>
      )}
      {hold && (
        <section aria-label="Payment hold details">
          <strong>
            {hold.area} · {hold.team}
          </strong>
          <p>{hold.impact}</p>
          {hold.parallel && <p>{hold.parallel}</p>}
        </section>
      )}
      <section className="demo-exchange" aria-label="Clearinghouse file exchange">
        <div>
          <b>837 · Received</b>
          <span>FinThrive → S3 → Rezilient</span>
        </div>
        <div>
          <b>835 · {remit?.status ?? 'Pending'}</b>
          <span>Rezilient → S3 → FinThrive</span>
        </div>
      </section>
      <small>Simulated account and file exchange. No money moves.</small>
    </div>
  );
}
