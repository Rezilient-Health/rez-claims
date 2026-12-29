import { PaymentStages } from './PaymentStages.js';
import {QueueAging} from './QueueAging.js';
import { ComparisonEvidence } from './ComparisonEvidence.js';
import { useWorkspaceEvidence } from './commandAccess.js';
import { PaymentEvidence } from './PaymentEvidence.js';
import { CsvDownload } from './CsvDownload.js';
import { RegisteredPayments } from './RegisteredPayments.js';
import { ReportLab } from './ReportLab.js';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { allowed, AuditPage, DailyQuery, dailyReport, paymentFollowUp, type Overview } from '@rez-claims/contracts';
import { money } from './demoModel.js';
import { human } from './ReviewReason.js';

export function Reports({ data }: { data: Overview }) {
  const [from, start] = useState(''),
    [to, end] = useState(''),
    [source, choose] = useState('');
  const client = useQueryClient();
  const [notice, notify] = useState('');
  const filters = {
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(source ? { source } : {}),
  };
  const params = new URLSearchParams(filters);
  const parsed = DailyQuery.safeParse(filters);
  const valid = parsed.success;
  const { rows, daily, holds, evidence, conflicts, reserved, totals, csv } = dailyReport(
    valid ? data : { runs: [], rows: [] },
    parsed.data ?? {},
  );
  const { counts: timing, reasons, stages } = paymentFollowUp(rows);
  const finance = allowed(data.role, 'reserve') || allowed(data.role, 'register_employer');
  return (
    <>
      <section className="panel">
        <div className="tools">
          <h2>Claims report</h2>
          <select
            aria-label="Exchange source"
            value={source}
            onChange={(e) => {
              notify('');
              choose(e.target.value);
            }}
          >
            <option value="">All runs</option>
            <option value="local">Local</option>
            <option value="s3">S3 demo</option>
          </select>
          {csv && (
            <CsvDownload
              key={data.role + csv}
              path={'/api/daily-report.csv?' + params}
              filename="synthetic-claims-report.csv"
              label="Download daily CSV"
              expected={csv}
              notify={notify}
              refresh={() =>
                void client.invalidateQueries({ queryKey: ['operations'], exact: true })
              }
            />
          )}
        </div>
        <p>
          Current outcomes grouped by receipt date in UTC. Each submission counts once per test run,
          including replays. CSV amounts are in cents.
        </p>
        <div className="op-fields">
          <label>
            Received from
            <input
              type="date"
              value={from}
              onChange={(e) => {
                notify('');
                start(e.target.value);
              }}
            />
          </label>
          <label>
            Received through
            <input
              type="date"
              value={to}
              onChange={(e) => {
                notify('');
                end(e.target.value);
              }}
            />
          </label>
        </div>
        {notice && <p role="alert">{notice}</p>}
        {!valid && <p role="alert">Choose an end date on or after the start date.</p>}
      </section>
      {valid && <QueueAging key={params.toString()} rows={rows} />}
      {conflicts > 0 && (
        <p className="panel" role="alert">
          Payment totals and the daily CSV are paused. Verify payment evidence for {conflicts}{' '}
          {conflicts === 1 ? 'claim' : 'claims'} in this selection.
        </p>
      )}
      {finance && evidence.length > 0 && (
        <PaymentEvidence key={data.role + params.toString()} evidence={evidence} />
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
            '835 replies to confirm': evidence.some(({ row }) => row.responseIssue)
              ? 'Withheld'
              : totals.repliesToConfirm,
            '835 acknowledged': evidence.some(({ row }) => row.responseIssue)
              ? 'Withheld'
              : totals.acknowledged,
            'Mean time to approval':
              totals.averageMinutes !== null ? totals.averageMinutes + ' min'
                : totals.approved ? 'Incomplete timing' : '—',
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
      {finance && valid && !conflicts && totals.approved > 0 && (
        <section className="panel" aria-label="Payment follow-up">
          <div className="tools"><h2>Payment follow-up</h2><strong>{totals.approved} approved</strong></div>
          <p>Each approved claim appears once. Settlement and 835 acknowledgment cannot confirm Epic posting.</p>
          <PaymentStages key={params.toString()} stages={stages} />
          {timing.exceptions > 0 && (
            <details className="edi-result">
              <summary>Exception reasons · {timing.exceptions} {timing.exceptions === 1 ? 'claim' : 'claims'}</summary>
              <p>A claim can have several issues. Each reason counts that claim once.</p>
              {reasons.map(([reason, count]) => (
                <div key={reason} className="op-line">{reason}<strong>{count}</strong></div>
              ))}
            </details>
          )}
          <div className="op-line">Posted in Epic<strong>Evidence required</strong></div>
        </section>
      )}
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
                  '835 replies to confirm',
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
                  <td data-field="835 replies to confirm">{d.disputed ? 'Withheld' : d.repliesToConfirm}</td>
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
const pricingActivity = new Map([
  ['JOB_QUEUED', 'Queued for pricing'],
  ['JOB_STARTED', 'Pricing attempt started'],
  ['JOB_RETRY', 'Pricing retry scheduled'],
  ['JOB_RECOVERED', 'Expired pricing lease recovered'],
  ['JOB_DONE', 'Pricing completed'],
  ['JOB_ALERTED', 'Pricing failure notification recorded'],
  ['JOB_DEAD', 'Pricing stopped after final attempt'],
]);

const connectionActions: Record<string, string> = {
  PAYMENT_CONNECT_CONNECTED: 'Connection created',
  PAYMENT_RECONNECT_CONNECTED: 'Connection restored',
  PAYMENT_TEST_TESTED: 'Connection test passed',
  PAYMENT_TEST_FAILED: 'Connection test failed',
  PAYMENT_VERIFY_VERIFIED: 'Connection verified',
  PAYMENT_SELECT_SELECTED: 'Connection activated',
  PAYMENT_DISABLE_DISABLED: 'Connection disabled',
};

export function Audit({ data, initialSearch, integration = false }: { data: Overview; initialSearch: string; integration?: boolean }) {
  const [text, type] = useState(initialSearch);
  const [search, find] = useState(initialSearch);
  const [pages, page] = useState<string[]>([]);
  const cursor = pages.at(-1);
  const { read: readEvidence } = useWorkspaceEvidence();
  const result = useQuery({
    queryKey: ['audit', search, cursor, integration],
    queryFn: async () => {
      const res = await readEvidence(
        '/api/audit?' + new URLSearchParams({ search, ...(integration ? { entity: 'payment_connection' } : {}), ...(cursor ? { cursor } : {}) }),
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
        <h2>{integration ? 'Integration audit trail' : 'Audit history'}</h2>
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
      {integration ? <p>Payment connection history across Integration and Finance. Search by action code, employee ID or connection ID.</p> : <p>
        Signed test actions show the employee ID and role. Other events show the simulated role or
        service. Search by employee ID for their actions or by claim ID for its history, including
        replays and reviewer comparisons involving either claim.
      </p>}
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
              {integration && row.employee_role === 'admin' ? 'Integration' : row.employee_role ? human(row.employee_role.toUpperCase()) : row.actor}
              {row.employee_id && (
                <small className="audit-employee">Employee · {row.employee_id}</small>
              )}
            </span>
            <strong>
              {integration ? (connectionActions[row.action] ?? human(row.action)) : row.entity === 'claim_job'
                ? (pricingActivity.get(row.action) ?? human(row.action))
                : human(row.action)}
            </strong>
            {row.replay ? (
              <div className="audit-replay">
                <span>
                  Original · {row.replay.original.slice(0, 8)} ·{' '}
                  {row.replay.originalVersion ?? 'Baseline'}
                </span>
                <span>
                  Replay · {row.replay.replacement?.slice(0, 8) ?? 'No matching receipt yet'} ·{' '}
                  {row.replay.replayVersion ?? 'Baseline'}
                </span>
                <Link className="claim-button" to={'/operations?tab=Claims&run=' + row.entity_id}>
                  Compare replay
                </Link>
              </div>
            ) : row.entity === 'local_batch' && row.action === 'REPLAY_STARTED' ? (
              <span>Replay link unverified</span>
            ) : claim ? (
              <Link to={'/runs?batch=' + claim.batch + '&claim=' + claim.id}>
                Claim {claim.id.slice(0, 8)}
              </Link>
            ) : (
              <span>
                {human(row.entity)} · {row.entity_id.slice(0, 8)}
              </span>
            )}
            <details>
              <summary>Identifiers</summary>{integration && <>Action · {row.action}<br /></>}Event · {row.id}
              <br />
              Record · {row.entity_id}
              {row.replay && (
                <>
                  <br />
                  Original claim · {row.replay.original}
                  {row.replay.replacement && (
                    <>
                      <br />
                      Replayed claim · {row.replay.replacement}
                    </>
                  )}
                </>
              )}
            </details>
            <ComparisonEvidence entry={row} audit />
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
