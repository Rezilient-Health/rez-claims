import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { paymentFollowUp } from '@rez-claims/contracts';
import { money } from './demoModel.js';
import './paymentStages.css';

type Stages = ReturnType<typeof paymentFollowUp>['stages'];
const labels = {
  settlement: 'Awaiting settlement',
  remittance: 'Awaiting 835 delivery or response',
  reconciliation: 'Ready for reconciliation',
  posting: 'Reconciled · posting unverified',
  exceptions: 'Review return or exception',
};

const guidance = {
  settlement: 'Check funding and the bank confirmation before recording settlement.',
  remittance: 'Confirm delivery and the 835 response. Settlement is already recorded.',
  reconciliation: 'Match the payment trace and amount to the acknowledged 835.',
  posting: 'Verify the independent posting report before closing the balance.',
  exceptions: 'Review all exceptions for each payment. Returned funds are included in outstanding amounts.',
};

export function PaymentStages({ stages }: { stages: Stages }) {
  return <div className="payment-stages">
    {stages.map(group => <Stage key={group.stage} group={group} />)}
  </div>;
}

function Stage({ group }: { group: Stages[number] }) {
  const [limit, show] = useState(5);
  const { stage, items, totals, unsettled } = group;
  const label = labels[stage];
  if (!items.length) return <div className="stage-empty">{label}<strong>0</strong></div>;
  return <details className="stage-balance">
    <summary>
      <span>{label} · {items.length}</span>
      <strong>{money(totals.outstanding)} outstanding</strong>
    </summary>
    <dl>
      <div><dt>Billed</dt><dd>{money(totals.billed)}</dd></div>
      <div><dt>Billed less approved</dt><dd>{money(totals.adjustment)}</dd></div>
      <div><dt>Approved</dt><dd>{money(totals.approvedCents)}</dd></div>
      <div><dt>Net settled</dt><dd>{money(totals.paid)}</dd></div>
      <div><dt>Awaiting funds or settlement</dt><dd>{money(unsettled)}</dd></div>
      <div><dt>Returned</dt><dd>{money(totals.returned)}</dd></div>
    </dl>
    <p>{guidance[stage]}</p>
    {items.slice(0, limit).map(({row, reasons}) => {
      const id = row.id.slice(0, 8).toUpperCase();
      const position = row.returned ? 'Returned'
        : ['SETTLED','RECONCILED'].includes(row.payment) ? 'Settled' : 'Unsettled';
      return <div className="stage-claim" key={row.id}>
        <div>
          <strong>{row.type} · {id}</strong>
          <div>{position} · {money(row.amount!)}</div>
          {!!reasons.length && <small>{reasons.join(' · ')}</small>}
        </div>
        <Link className="claim-button" aria-label={'Review payment for ' + id}
          to={'/operations?tab=Payments&run=' + row.batch + '&claim=' + row.id}>
          Review payment
        </Link>
      </div>;
    })}
    {items.length > limit && <button className="claim-button" onClick={() => show(limit + 10)}>
      Show more · {items.length - limit} remaining
    </button>}
  </details>;
}
