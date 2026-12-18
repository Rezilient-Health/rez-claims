import type { Claim } from '@rez-claims/contracts';
import { money, paymentStatus, totals, trace } from './demoModel.js';
import './flow.css';

export function DemoBank({ claim: c }: { claim: Claim }) {
  const amount = totals(c).allowed;
  const settled = ['reconciliation', 'complete'].includes(c.stage);
  const reserved = [
    'initiation',
    'remittance',
    'acknowledgment',
    'replyMismatch',
    'settlement',
    'bankMismatch',
    'bankCorrection',
  ].includes(c.stage);
  const available = c.stage === 'shortfall' ? amount - 5000 : 500000;
  return (
    <div className="bank">
      <div className="row">
        <strong>Demo Bank</strong>
        <span>{paymentStatus(c)}</span>
      </div>
      <p>{c.employer} · Employer FBO account</p>
      <div className="bank-balances">
        <div>
          Available<b>{money(available - (settled || reserved ? amount : 0))}</b>
        </div>
        <div>
          Reserved<b>{money(reserved ? amount : 0)}</b>
        </div>
        <div>
          Paid to WakeMed<b>{money(settled ? amount : 0)}</b>
        </div>
      </div>
      <div className="row">
        <span>Payment to WakeMed</span>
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
      {settled && (
        <div className="row">
          <span>Bank reference</span>
          <code>
            SIM-{c.id}-{c.run}
          </code>
        </div>
      )}
      {c.stage === 'shortfall' && (
        <strong>Short by {money(amount - available)} · Payment blocked</strong>
      )}
      <small>Simulated account for this run only. No money moves.</small>
    </div>
  );
}
