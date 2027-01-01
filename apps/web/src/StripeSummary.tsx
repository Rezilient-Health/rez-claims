import { useState } from 'react';
import type { CaseRow, PaymentSetupBoard, Transaction } from '@rez-claims/contracts';
import { ClaimEvent } from './ClaimEvent.js';
import { money } from './demoModel.js';
import { Icon } from './Icon.js';
import { paymentLabels, stripeStages, journalLabels, journalStages } from './stripeStages.js';

type Stage = keyof typeof paymentLabels | keyof typeof journalLabels;
export function StripeSummary({
  rows,
  board,
  entries,
  unavailable,
  finance,
  connected,
}: {
  finance: boolean;
  connected: boolean;
  rows: CaseRow[];
  board: PaymentSetupBoard;
  entries: Transaction[] | undefined;
  unavailable: boolean;
}) {
  const [all, setAll] = useState(false);
  const journal = finance && (all || !connected);
  const [active, select] = useState<Stage>();
  const [limit, more] = useState(10);
  if (unavailable || !entries)
    return <p role="status">Claim totals unavailable. Refresh to check payment evidence.</p>;
  const items = journal ? journalStages(rows, entries) : stripeStages(rows, board, entries);
  const labels: Partial<Record<Stage, string>> = journal ? journalLabels : paymentLabels;
  const stages = Object.keys(labels) as Stage[];

  const reviewAfterSettlement = items.filter(
    ({ stage, row }) =>
      stage === 'review' && !row.returned && ['SETTLED', 'RECONCILED'].includes(row.payment),
  );
  const selected = active ? items.filter((x) => x.stage === active) : [];
  function choose(stage?: Stage) {
    select(stage);
    more(10);
  }
  return (
    <section
      aria-label={journal ? 'Claim ledger payments' : 'Stripe sandbox claim payments'}
      className="stripe-stages"
    >
      <div className="stage-heading">
        <h3>
          {journal ? 'Claim ledger · Includes local test runs' : 'Stripe sandbox · Claim payments'}
        </h3>
        {finance && connected && (
          <select
            aria-label="Payment summary source"
            value={journal ? 'journal' : 'stripe'}
            onChange={(e) => {
              setAll(e.target.value === 'journal');
              choose();
            }}
          >
            <option value="stripe">Stripe sandbox</option>
            <option value="journal">All claim records</option>
          </select>
        )}
      </div>
      {!items.length ? (
        <p>
          {journal
            ? 'No approved claims in this selection.'
            : 'No linked Stripe sandbox claims in this selection.'}
        </p>
      ) : (
        <>
          <div className="cards">
            {stages.map((stage, i) => {
              const records = items.filter((x) => x.stage === stage);
              const total = records.reduce((n, x) => n + (x.row.amount ?? 0), 0);
              return (
                <button
                  type="button"
                  key={stage}
                  className={'card tone' + [0, 1, 1, 3, 2][i]}
                  aria-pressed={active === stage}
                  onClick={() => choose(active === stage ? undefined : stage)}
                >
                  <span className="tile">
                    <Icon name={stage === 'settled' ? 'Reviewed' : 'history'} />
                  </span>
                  <span>
                    {labels[stage]}
                    <b>{records.some((x) => x.row.amount === null) ? 'Unavailable' : money(total)}</b>
                    <small>
                      {records.length} {records.length === 1 ? 'claim' : 'claims'}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
          {journal && reviewAfterSettlement.length > 0 && (
            <p>
              {reviewAfterSettlement.length} recorded settlements
              {reviewAfterSettlement.every((x) => x.row.amount !== null) &&
                ' totaling ' +
                  money(reviewAfterSettlement.reduce((n, x) => n + (x.row.amount ?? 0), 0))}{' '}
              are included in Needs review.
            </p>
          )}
          {active && (
            <section className="panel metric-results" aria-label={labels[active]}>
              <div className="tools">
                <h3>{labels[active]}</h3>
                <button className="claim-button" onClick={() => choose()}>
                  Close
                </button>
              </div>
              {!selected.length && <p>No claims at this stage.</p>}
              {selected.slice(0, limit).map(({ row, reason }) => (
                <ClaimEvent key={row.id} row={row} at={row.at} dateLabel="Received ">
                  <span className="claim-event-title">{reason}</span>
                  <span className="metric-amount">
                    {row.amount === null ? 'Verify amount' : money(row.amount)}
                  </span>
                </ClaimEvent>
              ))}
              {selected.length > limit && (
                <button className="claim-button" onClick={() => more(limit + 10)}>
                  Show more
                </button>
              )}
            </section>
          )}
        </>
      )}
    </section>
  );
}
