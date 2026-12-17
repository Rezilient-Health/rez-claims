import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { RegisteredReport, type Overview } from '@rez-claims/contracts';
import { money } from './demoModel.js';

function Summary({ name, t }: { name: string; t: RegisteredReport['totals'] }) {
  return (
    <div className="op-line">
      <strong>{name}</strong>
      <span>
        People {t.people} · Claims {t.claims} · Lines {t.lines}
      </span>
      <span>
        Billed {money(t.billed)} · Approved {money(t.approved)}
      </span>
      <span>Billed less approved {money(t.billedDifference)}</span>
      <span>
        Settled {money(t.settled)} · Returned {money(t.returned)}
      </span>
      <strong>
        Net {money(t.net)} · Outstanding {money(t.outstanding)}
      </strong>
    </div>
  );
}
export function RegisteredPayments({ runs }: { runs: Overview['runs'] }) {
  const [selected, set] = useState('');
  const [group, choose] = useState('');
  const available = runs.filter((r) => !r.s3 && r.ready && !r.replay);
  const batch = selected || available[0]?.id;
  const result = usePaymentReport(batch);
  const [baseline, compare] = useState('');
  const other = available.find((r) => r.id === baseline && r.id !== batch);
  const previous = usePaymentReport(other?.id);
  const report = result.isError ? undefined : result.data;
  const codes = [...new Set(report?.groups.map((r) => r.group))].sort();
  const matched = report?.groups.filter((r) => !group || r.group === group);
  return (
    <section className="panel" aria-label="Registered group payments">
      <div className="tools">
        <h2>Registered group payments</h2>
        {available.length > 0 && (
          <select
            aria-label="Payment report run"
            value={batch}
            onChange={(e) => {
              set(e.target.value);
              compare('');
              choose('');
            }}
          >
            {available.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id.slice(0, 8)} · {new Date(r.at).toLocaleString()}
              </option>
            ))}
          </select>
        )}
        {report && (codes.length > 0 || group) && (
          <select
            aria-label="Registered employer filter"
            value={group}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">All matched groups</option>
            {codes.map((code) => (
              <option value={code} key={code}>
                {code}
              </option>
            ))}
            {group && !codes.includes(group) && (
              <option value={group}>{group} · no current match</option>
            )}
          </select>
        )}
        {report && !!matched?.length && (
          <a
            href={
              '/api/registered-report.csv?' +
              new URLSearchParams({ batch: report.batch, ...(group ? { group } : {}) })
            }
          >
            {group ? 'Download selected group CSV' : 'Download matched groups CSV'}
          </a>
        )}
      </div>
      <p>
        One local run · Approved claims only. Uses current{' '}
        <Link to="/operations?tab=Employers">enrollment history</Link> on service dates. Claims
        without a unique group and plan remain in the run total and are excluded from the CSV. The
        group filter applies to matched rows and the CSV. Run totals include unresolved claims. CSV
        amounts are cents.
      </p>
      {!batch ? (
        <p>Complete a local run first.</p>
      ) : result.isError ? (
        <p role="alert">Unable to verify this run. Refresh before using totals.</p>
      ) : !report ? (
        <p>Checking payment events…</p>
      ) : (
        <>
          <Summary name="All approved claims" t={report.totals} />
          <div className="op-line">
            <strong>Payment events verified · {money(report.ledgerNet)} net</strong>
            <span>Unresolved claims · {report.excluded}</span>
          </div>
          <p>
            Benchmark savings unavailable. No benchmark has been approved for registered groups.
          </p>
          {group && !matched?.length && <p role="status">No current match for this group.</p>}
          {matched?.map((g) => (
            <Summary key={g.group + ' ' + g.plan} name={g.group + ' · ' + g.plan} t={g.totals} />
          ))}
          {report.unresolved.map((u) => (
            <Summary key={u.reason} name={'Unresolved · ' + u.reason} t={u.totals} />
          ))}
        </>
      )}
      {report && available.length > 1 && (
        <section aria-label="Run comparison">
          <div className="tools">
            <h3>Compare all groups</h3>
            <select
              aria-label="Comparison run"
              value={other?.id ?? ''}
              onChange={(e) => compare(e.target.value)}
            >
              <option value="">Choose a baseline run</option>
              {available
                .filter((r) => r.id !== batch)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id.slice(0, 8)} · {new Date(r.at).toLocaleString()}
                  </option>
                ))}
            </select>
          </div>
          {other &&
            (previous.isError ? (
              <p role="alert">Unable to verify the baseline run.</p>
            ) : previous.data ? (
              <Comparison current={report} baseline={previous.data} />
            ) : (
              <p>Checking baseline…</p>
            ))}
        </section>
      )}
    </section>
  );
}
function usePaymentReport(batch?: string) {
  return useQuery({
    queryKey: ['operations', 'registered-report', batch],
    enabled: !!batch,
    refetchInterval: 15000,
    retry: false,
    queryFn: async () => {
      const response = await fetch('/api/registered-report?batch=' + batch);
      if (!response.ok) throw Error();
      const r = RegisteredReport.parse(await response.json());
      if (r.batch !== batch) throw Error();
      return r;
    },
  });
}

function breakdown(report: RegisteredReport) {
  const rows = new Map<string, RegisteredReport['totals']>();
  for (const row of report.groups) rows.set(row.group + ' · ' + row.plan, row.totals);
  for (const row of report.unresolved) rows.set('Unresolved · ' + row.reason, row.totals);
  return rows;
}
function Comparison({
  current,
  baseline,
}: {
  current: RegisteredReport;
  baseline: RegisteredReport;
}) {
  const before = breakdown(baseline),
    after = breakdown(current);
  const labels = [...new Set([...before.keys(), ...after.keys()])].sort();
  const describe = (t?: RegisteredReport['totals']) =>
    t
      ? t.claims + ' claims · ' + money(t.net) + ' net · ' + money(t.outstanding) + ' outstanding'
      : 'No approved claims';
  const delta = (value: number) =>
    (value < 0 ? '−' : value > 0 ? '+' : '') + money(Math.abs(value));
  return (
    <>
      <p>
        Baseline {baseline.batch.slice(0, 8)} → selected {current.batch.slice(0, 8)}. Each run is
        checked separately against current enrollment. Repeated test claims count once per run. The
        employer filter and CSV above apply only to the selected run.
      </p>
      <div className="op-line">
        <strong>Change in net {delta(current.ledgerNet - baseline.ledgerNet)}</strong>
        <span>Outstanding {delta(current.totals.outstanding - baseline.totals.outstanding)}</span>
        <span>
          Unresolved claims {baseline.excluded} → {current.excluded}
        </span>
      </div>
      {['All approved claims', ...labels].map((label, i) => (
        <div className="op-line" key={label}>
          <strong>{label}</strong>
          <span>Baseline · {describe(i ? before.get(label) : baseline.totals)}</span>
          <span>Selected · {describe(i ? after.get(label) : current.totals)}</span>
        </div>
      ))}
    </>
  );
}
