import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { LocalRuns } from '@rez-claims/contracts';
import {
  fundingCheck,
  fundingModes,
  previewFunding,
  type FundingMode,
} from '@rez-claims/domain/routing-preview';
import { money } from './demoModel.js';
import { human, label } from './ReviewReason.js';

export function FundingReview({ batch }: { batch: LocalRuns[number] }) {
  const [mode, select] = useState<FundingMode>('Mixed employers');
  const review = previewFunding(batch.claims, mode);
  const [balances, setBalances] = useState(new Map<string, string>());
  const check = fundingCheck(review, balances);
  const link = (item: { id: string; scenario: string }) => (
    <Link to={'/runs?batch=' + batch.id + '&claim=' + item.id}>
      {human(item.scenario.toUpperCase().replaceAll('-', '_'))}
    </Link>
  );
  return (
    <section className="panel" aria-label="Funding simulation">
      <div className="tools">
        <h2>Funding simulation</h2>
        <select
          aria-label="Funding scenario"
          value={mode}
          onChange={(e) => select(e.target.value as FundingMode)}
        >
          {fundingModes.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </div>
      <p>
        Compare approved claims awaiting reservation in this run. Employer, account and payee come
        from test mappings. The batch above still uses the original local bank. This preview cannot
        reserve or release funds.
      </p>
      {!review.pending ? (
        <p>No approvals awaiting reservation.</p>
      ) : (
        <>
          <div className="op-line" role="status">
            <strong>
              {review.pending} awaiting reservation · {review.groups.length} proposed{' '}
              {review.groups.length === 1 ? 'batch' : 'batches'}
            </strong>
            <span>Needs review · {review.exceptions.length}</span>
          </div>
          {review.exceptions.length > 0 && (
            <p>Resolve every exception before considering the whole run. No partial release.</p>
          )}
          {review.exceptions.map((e, i) => (
            <div className="op-line" key={i}>
              {e.reason === 'Duplicate claim reference' || e.reason === 'Verify claim reference'
                ? <span>{human(e.scenario.toUpperCase().replaceAll('-', '_'))}</span>
                : link(e)}
              <strong className="routing-held">
                {e.owner} · {e.reason.includes('_') ? label(e.reason) : e.reason}
              </strong>
            </div>
          ))}
          {check.accounts.length > 0 && (
            <>
              <h3>Account balances</h3>
              <p>
                Enter a test balance in dollars for each account. Payees on the same account share
                its balance. Unresolved claims are excluded from demand.
              </p>
              {check.accounts.map((a) => (
                <div className="op-line" key={a.key}>
                  <label>
                    {a.group} / {a.funding}
                    <br />
                    <input
                      aria-label={'Available dollars for ' + a.group + ' ' + a.funding}
                      inputMode="decimal"
                      placeholder="Available ($)"
                      value={balances.get(a.key) ?? ''}
                      aria-invalid={a.invalid}
                      onChange={(e) => setBalances(new Map(balances).set(a.key, e.target.value))}
                    />
                  </label>
                  <span>Required {money(a.required)}</span>
                  <strong className={a.gap || a.invalid ? 'routing-held' : ''}>
                    {a.invalid
                      ? 'Enter dollars with up to two decimal places'
                      : a.gap === null
                        ? 'Balance needed'
                        : a.gap
                          ? 'Short by ' + money(a.gap)
                          : 'Remaining ' + money(a.available! - a.required)}
                  </strong>
                </div>
              ))}
              <div className="op-line" role="status">
                <strong>{check.status}</strong>
                <button className="claim-button" onClick={() => setBalances(new Map())}>
                  Clear test balances
                </button>
              </div>
              <h3>Proposed batches</h3>
            </>
          )}
          {review.groups.map((g) => (
            <details className="routing-row" key={[g.group, g.funding, g.payee].join('/')}>
              <summary>
                <strong>
                  {g.group} · {g.funding}
                </strong>
                <span>Payee {g.payee}</span>
                <b>{money(g.total)}</b>
              </summary>
              {g.items.map((item) => (
                <div key={item.id} className="op-line">
                  {link(item)}
                  <span>{money(item.amount)}</span>
                </div>
              ))}
            </details>
          ))}
        </>
      )}
    </section>
  );
}
