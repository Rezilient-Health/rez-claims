import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { LocalRuns } from '@rez-claims/contracts';
import { fundingModes, previewFunding, type FundingMode } from '@rez-claims/domain/routing-preview';
import { money } from './demoModel.js';
import { human } from './ReviewReason.js';

export function FundingReview({ batch }: { batch: LocalRuns[number] }) {
  const [mode, select] = useState<FundingMode>('Mixed employers');
  const review = previewFunding(batch.claims, mode);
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
              {review.pending} awaiting reservation · {review.groups.length} proposed batches
            </strong>
            <span>{review.exceptions.length} need review</span>
          </div>
          {review.exceptions.length > 0 && (
            <p>Resolve every exception before considering the whole run. No partial release.</p>
          )}
          {review.exceptions.map((e, i) => (
            <div className="op-line" key={i}>
              {link(e)}
              <strong className="routing-held">
                {e.owner} · {e.reason.includes('_') ? human(e.reason) : e.reason}
              </strong>
            </div>
          ))}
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
