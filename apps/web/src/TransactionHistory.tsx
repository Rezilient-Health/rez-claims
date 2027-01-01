import { findings } from './LedgerFindings.js';
import { useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import {
  transactionOwner,
  transactionReport,
  TransactionQuery,
  type CaseRow,
  type Transaction,
} from '@rez-claims/contracts';
import { ClaimEvent } from './ClaimEvent.js';
import { CsvDownload } from './CsvDownload.js';
import { money } from './demoModel.js';

const stages = {
  PAYMENT_RESERVED: 'Reserved',
  PAYMENT_INITIATED: 'Initiated',
  PAYMENT_SETTLED: 'Settled',
  PAYMENT_RETURNED: 'Returned',
};
export function TransactionHistory({
  entries,
  claims,
  refresh,
}: {
  entries: Transaction[];
  claims: CaseRow[];
  refresh: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const [message, notify] = useState('');
  const filters = {
    org: params.get('txOrg') ?? '',
    from: params.get('from') ?? '',
    through: params.get('through') ?? '',
    stage: params.get('stage') ?? '',
  };
  const query = TransactionQuery.safeParse(filters);
  const report = query.success ? transactionReport(entries, query.data) : null;
  const owners = new Map(
    entries.map((t) => {
      const o = transactionOwner(t);
      return [o.key, o.label] as const;
    }),
  );
  const byId = new Map(claims.map((r) => [r.id, r]));
  function update(key: string, value: string) {
    notify('');
    const next = new URLSearchParams(params);
    next.delete('txPage');
    if (key !== 'txPage') next.delete('txIssues');
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }
  const disputed = report?.rows.filter((t) => t.discrepancy) ?? [];
  const issuesOnly = disputed.length > 0 && params.get('txIssues') === '1';
  const shown = issuesOnly ? disputed : (report?.rows ?? []);
  const pages = Math.ceil(shown.length / 12);
  const page = Math.max(1, Math.min(pages, Math.floor(Number(params.get('txPage')) || 1)));
  return (
    <section className="panel metric-results" aria-label="Payment transactions">
      <div className="op-line">
        <h2>Payment transactions</h2>
        <button
          className="claim-button"
          onClick={() => {
            const next = new URLSearchParams(params);
            for (const key of ['history', 'txIssues', 'txOrg', 'txPage', 'from', 'through', 'stage'])
              next.delete(key);
            setParams(next);
          }}
        >
          Close history
        </button>
      </div>
      <div className="transaction-filters">
        <label>
          Organization
          <select value={filters.org} onChange={(e) => update('txOrg', e.target.value)}>
            <option value="">All organizations</option>
            {filters.org && !owners.has(filters.org) && (
              <option value={filters.org}>No transactions for selection</option>
            )}
            {[...owners]
              .sort((a, b) => a[1].localeCompare(b[1]))
              .map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
          </select>
        </label>
        <label>
          Stage
          <select value={filters.stage} onChange={(e) => update('stage', e.target.value)}>
            <option value="">All stages</option>
            {Object.entries(stages).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          From (UTC)
          <input type="date" value={filters.from} onChange={(e) => update('from', e.target.value)} />
        </label>
        <label>
          Through (UTC)
          <input
            type="date"
            value={filters.through}
            onChange={(e) => update('through', e.target.value)}
          />
        </label>
      </div>
      {!report ? (
        <p role="alert">Check the stage and date range.</p>
      ) : (
        <>
          <div className="op-line">
            <strong>
              {report.rows.length} {report.rows.length === 1 ? 'transaction' : 'transactions'} ·{' '}
              {report.net === null
                ? 'Ledger review required'
                : 'Net settled change ' + (report.net < 0 ? '−' : '') + money(Math.abs(report.net))}
            </strong>
            {report.csv && (
              <CsvDownload
                path={'/api/transactions.csv?' + new URLSearchParams(filters)}
                filename="claim-transactions.csv"
                expected={report.csv}
                label="Export CSV"
                notify={notify}
                refresh={refresh}
                className="claim-button"
              />
            )}
          </div>
          {report.net === null && (
            <div className="op-line">
              <span>
                Totals and export paused. Open a flagged claim to check the ledger against its source
                records.
              </span>
              <button className="claim-button" onClick={() => update('txIssues', issuesOnly ? '' : '1')}>
                {issuesOnly
                  ? 'Show all matching transactions'
                  : 'Review flagged entries (' + disputed.length + ')'}
              </button>
            </div>
          )}
          {message && <p role="status">{message}</p>}
          {!report.rows.length && <p>No matching payment transactions.</p>}
          {shown.slice((page - 1) * 12, page * 12).map((t) => {
            const row = byId.get(t.claim);
            if (!row) return <p key={t.id}>Claim unavailable</p>;
            return (
              <ClaimEvent key={t.id} row={row} at={t.processedAt} utc>
                <span className="claim-event-title">
                  {stages[t.kind]} · {transactionOwner(t).label}
                </span>
                <span className="claim-event-meta">
                  Transaction {t.id.slice(0, 8).toUpperCase()}
                  {t.attribution === 'historical-route' ? ' · Historical route' : ''}
                  {t.reconstructed ? ' · Reconstructed' : ''}
                  {t.gaps?.length ? ' · ' + t.gaps.map(gap => findings[gap].label).join(' · ')
                    : t.discrepancy ? ' · Review ledger' : ''}
                </span>
                <span className="metric-amount">{money(t.cents)}</span>
              </ClaimEvent>
            );
          })}
          {pages > 1 && (
            <nav className="metric-pages" aria-label="Transaction pages">
              {page > 1 && (
                <button className="claim-button" onClick={() => update('txPage', String(page - 1))}>
                  Previous
                </button>
              )}
              Page {page} of {pages}
              {page < pages && (
                <button className="claim-button" onClick={() => update('txPage', String(page + 1))}>
                  Next
                </button>
              )}
            </nav>
          )}
        </>
      )}
    </section>
  );
}
