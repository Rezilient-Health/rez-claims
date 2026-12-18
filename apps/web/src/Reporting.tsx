import { RegisteredPayments } from './RegisteredPayments.js';
import { ReportLab } from './ReportLab.js';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  allowed,
  AuditPage,
  bankHoldSummary,
  claimTotals,
  type Overview,
} from '@rez-claims/contracts';
import { money } from './demoModel.js';
import { human } from './ReviewReason.js';

export function Reports({ data }: { data: Overview }) {
  const [from, start] = useState(''),
    [to, end] = useState(''),
    [source, choose] = useState('');
  const valid = !from || !to || to >= from;
  const ids = new Set(
    data.runs.filter((r) => !source || (source === 's3') === r.s3).map((r) => r.id),
  );
  const rows = data.rows.filter(
    (r) =>
      valid &&
      ids.has(r.batch) &&
      (!from || r.at.slice(0, 10) >= from) &&
      (!to || r.at.slice(0, 10) <= to),
  );
  const { holds, conflicts, reserved } = bankHoldSummary(rows);
  const finance = allowed(data.role, 'reserve') || allowed(data.role, 'register_employer');
  const totals = claimTotals(rows);
  const days = new Map<string, typeof rows>();
  for (const r of rows) {
    const d = r.at.slice(0, 10);
    if (!days.has(d)) days.set(d, []);
    days.get(d)!.push(r);
  }
  const daily = [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, items]) => ({
      day,
      ...claimTotals(items),
      disputed: bankHoldSummary(items).conflicts > 0,
    }));
  const csv = [
    'dateUTC,received,approved,held,escalated,billedCents,approvedCents,netPaidCents,outstandingCents,returnedCents,adjustmentCents,meanApprovalMinutes,acknowledged',
    ...daily.map((d) =>
      [
        d.day,
        d.received,
        d.approved,
        d.held,
        d.escalated,
        d.billed,
        d.approvedCents,
        d.paid,
        d.outstanding,
        d.returned,
        d.adjustment,
        d.averageMinutes,
        d.acknowledged,
      ].join(','),
    ),
  ].join('\r\n');
  return (
    <>
      <section className="panel">
        <div className="tools">
          <h2>Claims report</h2>
          <select
            aria-label="Exchange source"
            value={source}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">All runs</option>
            <option value="local">Local</option>
            <option value="s3">S3 demo</option>
          </select>
          {daily.length > 0 && !conflicts && (
            <a
              download="synthetic-claims-report.csv"
              href={'data:text/csv;charset=utf-8,' + encodeURIComponent(csv)}
            >
              Download daily CSV
            </a>
          )}
        </div>
        <p>
          Current outcomes grouped by receipt date in UTC. Each submission counts once per test run,
          including replays. CSV amounts are in cents.
        </p>
        <div className="op-fields">
          <label>
            Received from
            <input type="date" value={from} onChange={(e) => start(e.target.value)} />
          </label>
          <label>
            Received through
            <input type="date" value={to} onChange={(e) => end(e.target.value)} />
          </label>
        </div>
        {!valid && <p role="alert">Choose an end date on or after the start date.</p>}
      </section>
      {conflicts > 0 && (
        <p className="panel" role="alert">
          Payment totals and the daily CSV are paused. Finance must verify bank history for{' '}
          {conflicts} {conflicts === 1 ? 'claim' : 'claims'} in this selection.
        </p>
      )}
      {finance && holds.length > 0 && (
        <section className="panel" aria-label="Bank holds">
          <div className="tools">
            <h2>Bank holds</h2>
            <strong>
              {holds.length} {holds.length === 1 ? 'claim' : 'claims'}
            </strong>
          </div>
          <p>
            Reserved on pending or rejected instructions · {money(reserved)}. Disputed amounts are
            excluded.
          </p>
          {Array.from(new Set(holds.map((h) => h.reason))).map((reason) => {
            const items = holds.filter((h) => h.reason === reason);
            return (
              <details key={reason}>
                <summary>
                  {reason} · {items.length}
                </summary>
                {items.map(({ row, disputed }) => (
                  <div className="op-line" key={row.id}>
                    <strong>
                      {human(row.scenario.replaceAll('-', ' '))} · {row.id.slice(0, 8)}
                    </strong>
                    <span>
                      Received {new Date(row.at).toLocaleDateString()} ·{' '}
                      {disputed ? 'Verify amount' : money(row.amount!) + ' reserved'}
                    </span>
                    <Link
                      className="claim-button"
                      to={'/runs?batch=' + row.batch + '&claim=' + row.id}
                    >
                      Review claim
                    </Link>
                  </div>
                ))}
              </details>
            );
          })}
        </section>
      )}
      <div className="op-grid">
        <section className="panel">
          <h2>Review outcomes</h2>
          {Object.entries({
            Submissions: totals.received,
            Approved: totals.approved,
            Held: totals.held,
            'Open escalations': totals.escalated,
            '835 acknowledged': totals.acknowledged,
            'Mean time to approval':
              totals.averageMinutes === null ? '—' : totals.averageMinutes + ' min',
          }).map(([k, v]) => (
            <div key={k} className="op-line">
              {k}
              <strong>{v}</strong>
            </div>
          ))}
        </section>
        {!conflicts && (
          <section className="panel">
            <h2>Payment position</h2>
            {Object.entries({
              'Billed · known amounts': totals.billed,
              Approved: totals.approvedCents,
              'Billed less approved · approved claims': totals.adjustment,
              'Net settled': totals.paid,
              Returned: totals.returned,
              Outstanding: totals.outstanding,
            }).map(([k, v]) => (
              <div key={k} className="op-line">
                {k}
                <strong>{money(v)}</strong>
              </div>
            ))}
          </section>
        )}
      </div>
      {allowed(data.role, 'register_employer') && (
        <RegisteredPayments runs={data.runs} rows={data.rows} />
      )}
      <ReportLab role={data.role} />
      <section className="panel">
        <h2>Daily results</h2>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  'Received',
                  'Count',
                  'Approved',
                  'Held',
                  'Escalated',
                  'Net settled',
                  'Outstanding',
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {daily.map((d) => (
                <tr key={d.day}>
                  <td data-field="Received">{d.day}</td>
                  <td data-field="Count">{d.received}</td>
                  <td data-field="Approved">{d.approved}</td>
                  <td data-field="Held">{d.held}</td>
                  <td data-field="Escalated">{d.escalated}</td>
                  <td data-field="Net settled">{d.disputed ? 'Withheld' : money(d.paid)}</td>
                  <td data-field="Outstanding">{d.disputed ? 'Withheld' : money(d.outstanding)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!daily.length && <p>No matching receipts.</p>}
      </section>
    </>
  );
}
export function Audit({ data, claimId = '' }: { data: Overview; claimId?: string }) {
  const [text, type] = useState(claimId);
  const [search, find] = useState(claimId);
  const [pages, page] = useState<string[]>([]);
  const cursor = pages.at(-1);
  const result = useQuery({
    queryKey: ['audit', search, cursor],
    queryFn: async () => {
      const res = await fetch(
        '/api/audit?' + new URLSearchParams({ search, ...(cursor ? { cursor } : {}) }),
      );
      if (!res.ok) throw Error();
      return AuditPage.parse(await res.json());
    },
    retry: false,
  });
  const next = result.data?.next;
  return (
    <section className="panel audit-history">
      <form
        className="tools"
        onSubmit={(e) => {
          e.preventDefault();
          find(text.trim());
          page([]);
          void result.refetch();
        }}
      >
        <h2>Audit history</h2>
        <input
          aria-label="Search audit history"
          type="search"
          maxLength={80}
          placeholder="Role, action, employee or record ID"
          value={text}
          onChange={(e) => type(e.target.value)}
        />
        <button className="run-button">Search events</button>
      </form>
      <p>
        Signed test actions show the employee ID and role. Other events show the simulated role or
        service. Search with a full employee ID to see their actions.
      </p>
      {result.isError && (
        <p role="alert">Audit history unavailable. Check your role and try again.</p>
      )}
      {result.isPending && <p>Loading audit events…</p>}
      {result.data?.rows.map((row) => {
        const claim = row.entity === 'local_claim' && data.rows.find((c) => c.id === row.entity_id);
        return (
          <div key={row.id} className="op-line">
            <span>
              {new Date(row.at).toLocaleString()} ·{' '}
              {row.employee_role ? human(row.employee_role.toUpperCase()) : row.actor}
              {row.employee_id && (
                <small className="audit-employee">Employee · {row.employee_id}</small>
              )}
            </span>
            <strong>{human(row.action)}</strong>
            {claim ? (
              <Link to={'/runs?batch=' + claim.batch + '&claim=' + claim.id}>
                Claim {claim.id.slice(0, 8)}
              </Link>
            ) : (
              <span>
                {human(row.entity)} · {row.entity_id.slice(0, 8)}
              </span>
            )}
            <details>
              <summary>Identifiers</summary>Event · {row.id}
              <br />
              Record · {row.entity_id}
            </details>
          </div>
        );
      })}
      {result.data?.rows.length === 0 && <p>No matching events.</p>}
      <div className="tools">
        <button className="link" disabled={!pages.length} onClick={() => page(pages.slice(0, -1))}>
          Newer events
        </button>
        <button className="link" disabled={!next} onClick={() => next && page([...pages, next])}>
          Older events
        </button>
      </div>
    </section>
  );
}
