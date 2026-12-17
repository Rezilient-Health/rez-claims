import { useState } from 'react';
import { paymentRegister, registerCSV, type LocalRuns } from '@rez-claims/contracts';
import { money } from './demoModel.js';
function label(value: string) {
  return value.charAt(0) + value.slice(1).toLowerCase().replaceAll('_', ' ');
}
export function Register({
  batch,
  open,
}: {
  batch: LocalRuns[number];
  open: (id: string) => void;
}) {
  const [view, set] = useState('All');
  const report = paymentRegister(batch);
  const rows = report.rows.filter(
    (r) =>
      view === 'All' ||
      view === r.verification ||
      (view === 'Outstanding' && r.outstandingCents) ||
      (view === 'Unmatched' && r.unmatchedCents) ||
      (view === 'Exceptions' && r.issues),
  );
  return (
    <details className="panel lab payment-register">
      <summary>
        Payment register · {report.rows.length} approved · {money(report.outstanding)} outstanding
      </summary>
      <div className="run-states">
        <div>
          Approved<b>{money(report.approved)}</b>
        </div>
        <div>
          Outstanding<b>{money(report.outstanding)}</b>
        </div>
        <div>
          Reserved<b>{money(report.reserved)}</b>
        </div>
        <div>
          Paid<b>{money(report.paid)}</b>
        </div>
        <div>
          Paid, unmatched<b>{money(report.unmatched)}</b>
        </div>
        <div>
          Exceptions<b>{report.exceptions}</b>
        </div>
      </div>
      <p>
        Simulated amounts for this run. Outstanding includes reservations and initiated payments
        until settlement. Paid includes unmatched settlements. A disputed payment stays unmatched
        until its evidence checks pass.
      </p>
      <div className="run-controls">
        <label>
          Payment view
          <select value={view} onChange={(e) => set(e.target.value)}>
            {['All', 'Outstanding', 'Unmatched', 'Needs verification', 'Exceptions'].map(
              (label) => (
                <option key={label}>{label}</option>
              ),
            )}
          </select>
        </label>
        {!!report.rows.length && (
          <a
            className="link"
            download={'synthetic-payments-' + batch.id + '.csv'}
            href={'data:text/csv;charset=utf-8,' + encodeURIComponent(registerCSV(report))}
          >
            Export full register · cents
          </a>
        )}
      </div>
      {rows.length ? (
        <div className="table-window">
          <table>
            <thead>
              <tr>
                <th>Case and trace</th>
                <th>Approved</th>
                <th>Outstanding</th>
                <th>Paid</th>
                <th>Payment / 835</th>
                <th>Bank reference</th>
                <th>Exceptions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.trace}>
                  <td>
                    <button className="link" onClick={() => open(r.trace)}>
                      {r.scenario}
                    </button>
                    <small>{r.trace}</small>
                  </td>
                  <td data-field="Approved">{money(r.approvedCents)}</td>
                  <td data-field="Outstanding">{money(r.outstandingCents)}</td>
                  <td data-field="Paid">{money(r.paidCents)}</td>
                  <td>
                    <strong>{r.verification}</strong>
                    <small>Ledger · {label(r.payment)}</small>
                    <small>835 · {label(r.remittance)}</small>
                  </td>
                  <td data-field="Bank reference">
                    {r.reference || '—'}
                    <small>{r.settledAt && new Date(r.settledAt).toLocaleString()}</small>
                  </td>
                  <td data-field="Exceptions">{r.issues || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No payments in this view.</p>
      )}
    </details>
  );
}
