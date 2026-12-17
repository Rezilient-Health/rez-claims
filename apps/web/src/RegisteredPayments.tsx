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
  const result = useQuery({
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
    </section>
  );
}
