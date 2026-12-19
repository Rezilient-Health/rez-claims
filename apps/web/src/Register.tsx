import { useState } from 'react';
import { CsvDownload } from './CsvDownload.js';
import {
  registerHoldReason,
  paymentRegister,
  pendingRemittanceReply,
  registerCSV,
  type LocalRuns,
} from '@rez-claims/contracts';
import { money } from './demoModel.js';
function label(value: string) {
  return value.charAt(0) + value.slice(1).toLowerCase().replaceAll('_', ' ');
}
export function Register({
  batch,
  active,
  refresh,
  open,
}: {
  batch: LocalRuns[number];
  active: boolean;
  refresh: () => void;
  open: (id: string) => void;
}) {
  const [view, set] = useState('All');
  const [query, search] = useState('');
  const [expanded, expand] = useState(false);
  const [message, notify] = useState('');
  const holdReason = registerHoldReason(batch);
  const term = query.trim().toLowerCase();
  const report = paymentRegister(batch);
  const csv = active && expanded && !holdReason ? registerCSV(report) : '';
  const pendingReplies = new Set(batch.claims.filter(pendingRemittanceReply).map((c) => c.id));
  const rows = report.rows.filter(
    (r) =>
      [r.trace, r.reference, r.returnReference, r.scenario].some((v) =>
        v.toLowerCase().includes(term),
      ) &&
      (view === 'All' ||
        (view === '835 reply to confirm' && pendingReplies.has(r.trace)) ||
        (view === 'Returned' && r.payment === 'RETURNED') ||
        view === r.verification ||
        (view === 'Outstanding' && r.outstandingCents) ||
        (view === 'Unmatched' && r.unmatchedCents) ||
        (view === 'Exceptions' && r.issues)),
  );
  return (
    <details className="panel lab payment-register" onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>
        Payment register · {report.rows.length} approved ·{' '}
        {holdReason ? 'Verification required' : money(report.outstanding) + ' outstanding'}
      </summary>
      {holdReason ? (
        <p role="alert">
          Totals and export paused. Finance must verify {holdReason} for this
          run. Rows show recorded ledger amounts. Clear the search and choose Needs verification to
          find affected claims.
        </p>
      ) : (
        <>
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
              Net paid<b>{money(report.paid)}</b>
            </div>
            <div>
              Returned<b>{money(report.returned)}</b>
            </div>
            <div>
              Paid, unmatched<b>{money(report.unmatched)}</b>
            </div>
            <div>
              Exceptions<b>{report.exceptions}</b>
            </div>
          </div>
          <p>
            Totals cover the full simulated run. Outstanding includes unsettled and returned
            amounts. Net paid includes unmatched settlements. Review returns with Finance before
            taking further action.
          </p>
        </>
      )}
      <div className="run-controls">
        <label>
          Payment view
          <select value={view} onChange={(e) => set(e.target.value)}>
            {[
              'All',
              'Outstanding',
              'Returned',
              'Unmatched',
              '835 reply to confirm',
              'Needs verification',
              'Exceptions',
            ].map((label) => (
              <option key={label}>{label}</option>
            ))}
          </select>
        </label>
        <label>
          Find payment
          <input
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="Case, trace or bank reference"
            autoComplete="off"
          />
        </label>
        {csv && (
          <CsvDownload
            key={csv}
            path={'/api/payment-register.csv?batch=' + batch.id}
            filename={'synthetic-payments-' + batch.id + '.csv'}
            label="Export full register · cents"
            expected={csv}
            notify={notify}
            refresh={refresh}
          />
        )}
      </div>
      {message && !holdReason && <p role="alert">{message}</p>}
      <p role="status">
        {rows.length} of {report.rows.length} payments shown
      </p>
      {rows.length ? (
        <div className="table-window">
          <table>
            <thead>
              <tr>
                <th>Case and trace</th>
                <th>Approved</th>
                <th>Outstanding</th>
                <th>Net paid</th>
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
                  <td data-field="Net paid">{money(r.paidCents)}</td>
                  <td>
                    <strong>{r.verification}</strong>
                    <small>Ledger · {label(r.payment)}</small>
                    <small>835 · {label(r.remittance)}</small>
                  </td>
                  <td data-field="Bank reference">
                    {r.reference || '—'}
                    <small>{r.settledAt && new Date(r.settledAt).toLocaleString()}</small>
                    {r.payment === 'RETURNED' && (
                      <>
                        <strong>Returned · {money(r.returnedCents)}</strong>
                        <small>{r.returnReference || 'Missing return reference'}</small>
                        <small>{r.returnedAt && new Date(r.returnedAt).toLocaleString()}</small>
                      </>
                    )}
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
