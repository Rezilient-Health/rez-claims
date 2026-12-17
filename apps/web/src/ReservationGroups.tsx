import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { LocalRuns } from '@rez-claims/contracts';
import { FileDetail } from './Intake.js';
import { money } from './demoModel.js';
import { human } from './ReviewReason.js';

type Batch = LocalRuns[number];
export function traceBlocked(batch: Batch, id: string) {
  return (
    batch.reservationGroups?.some(
      (g) => !g.verified && (g.observed.includes(id) || g.items.some((item) => item.id === id)),
    ) ?? false
  );
}
export function ReservationGroups({ batch }: { batch: Batch }) {
  const [receipt, show] = useState('');
  if (!batch.reservationGroups?.length) return null;
  return (
    <section className="panel" aria-label="Reservation checks">
      <h2>Reservation checks</h2>
      <p>
        Compare the original approval with the funds reserved for each claim. Open a batch to review
        its claims and incoming files.
      </p>
      {batch.reservationGroups.map((g) => {
        const ids = [...new Set([...g.items.map((i) => i.id), ...g.observed])];
        return (
          <details className="routing-row" open={!g.verified} key={g.trace}>
            <summary>
              <strong>Batch {g.trace.slice(0, 8)}</strong>
              <span>
                {g.total === null ? 'Approval list unavailable' : money(g.total) + ' approved'}
              </span>
              <b className={g.verified ? '' : 'routing-held'}>
                {g.verified ? 'Batch verified' : 'Finance review required'}
              </b>
            </summary>
            <p>Reservation trace · {g.trace}</p>
            {!g.verified && (
              <p role="alert">
                {g.total === null
                  ? 'The original batch approval is unavailable.'
                  : 'The approval list, payment events or audit record do not agree.'}{' '}
                Payment actions are paused. Ask Finance to check the original approval and
                reservation history.
              </p>
            )}
            {ids.map((id) => {
              const claim = batch.claims.find((c) => c.id === id);
              const expected = g.items.find((i) => i.id === id);
              const reserved = claim?.events.find(
                (e) => e.action === 'RESERVE' && e.evidence_ref === g.trace,
              );
              return (
                <div key={id} className="op-line">
                  {claim ? (
                    <Link to={'/runs?batch=' + batch.id + '&claim=' + claim.id}>
                      {human(claim.scenario.toUpperCase().replaceAll('-', '_'))}
                    </Link>
                  ) : (
                    <strong>Missing claim</strong>
                  )}
                  <span>
                    {expected ? 'Approved ' + money(expected.amount) : 'Missing from approval list'}
                  </span>
                  <span>
                    {reserved?.amount != null
                      ? 'Reserved ' + money(reserved.amount)
                      : 'Reservation missing'}
                  </span>
                  {claim && (
                    <button className="link" onClick={() => show(claim.receipt)}>
                      View 837
                    </button>
                  )}
                </div>
              );
            })}
          </details>
        );
      })}
      {receipt && <FileDetail row={{ id: receipt }} dismiss={() => show('')} />}
    </section>
  );
}
