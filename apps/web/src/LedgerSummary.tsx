import { registerHoldReason, type LocalRuns } from '@rez-claims/contracts';
import { Link } from 'react-router-dom';
import { money } from './demoModel.js';
import { human } from './ReviewReason.js';

const labels = {
  FUNDING_RECEIVED: 'Funding',
  PAYMENT_RESERVED: 'Reservation',
  PAYMENT_INITIATED: 'Transfer',
  PAYMENT_SETTLED: 'Settlement',
  PAYMENT_RETURNED: 'Return',
};

export function LedgerSummary({ batch, stale }: { batch: LocalRuns[number]; stale: boolean }) {
  const { ledger } = batch;
  const hold = registerHoldReason(batch);
  const balances = ledger?.balances;
  const paused = stale || !balances || !!hold;
  return (
    <section className="ledger-summary" aria-label="Run ledger">
      <div className="ledger-heading">
        <h3>Run ledger</h3>
        <strong>{paused ? 'Totals paused' : 'Balances match'}</strong>
      </div>
      {paused ? (
        <>
          <p role="alert">
            {stale ? 'Refresh Operations to check the latest postings.'
              : !ledger ? 'Ledger unavailable. Verify the database migration before continuing.'
              : 'Finance must verify ' + (hold ?? 'the ledger') + ' before relying on this balance.'}
          </p>
          {!stale && ledger?.issues.map((issue, index) => {
            const claim = batch.claims.find((item) => item.id === issue.claim);
            return (
              <div key={index} className="ledger-issue">
                <strong>{labels[issue.kind]} · Source mismatch</strong>
                {claim?.claim === 'APPROVED' ? (
                  <Link className="claim-button" to={'/operations?' + new URLSearchParams({
                    tab: 'Payments', run: batch.id, claim: claim.id,
                  })}>
                    Review {human(claim.scenario.toUpperCase().replaceAll('-', '_'))}
                  </Link>
                ) : <span>Check the run’s funding and posting history.</span>}
              </div>
            );
          })}
        </>
      ) : (
        <>
          <dl>
            <div><dt>Funded</dt><dd>{money(balances.funded)}</dd></div>
            <div><dt>Available</dt><dd>{money(balances.available)}</dd></div>
            <div>
              <dt>Reserved</dt><dd>{money(balances.reserved)}</dd>
              {balances.inFlight > 0 && <dd>Includes {money(balances.inFlight)} in flight</dd>}
            </div>
            <div><dt>Net paid</dt><dd>{money(balances.netPaid)}</dd></div>
            <div><dt>Returned</dt><dd>{money(balances.returned)}</dd></div>
          </dl>
          <p>
            Simulated account · {ledger.entries} {ledger.entries === 1 ? 'posting' : 'postings'}
            {ledger.reconstructed > 0 && ' · ' + ledger.reconstructed + ' reconstructed from earlier records'}
            {balances.returned > 0 && ' · Returned funds remain unavailable for new payments.'}
          </p>
        </>
      )}
    </section>
  );
}
