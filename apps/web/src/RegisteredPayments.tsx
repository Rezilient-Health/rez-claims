import { useWorkspaceEvidence } from './commandAccess.js';
import { CsvDownload } from './CsvDownload.js';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ServicePeriod,
  bankReferenceConflicts,
  paymentEvidenceIssues,
  RegisteredComparison,
  RegisteredReport,
  registeredCsv,
  employerSavings,
  compareEmployerSavings,
  type Overview,
} from '@rez-claims/contracts';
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
export function RegisteredPayments({ runs, rows }: Pick<Overview, 'runs' | 'rows'>) {
  const client = useQueryClient();
  const [notice, notify] = useState('');
  const [selected, set] = useState('');
  const [group, choose] = useState('');
  const available = runs.filter((r) => !r.s3 && r.ready && !r.replay && !r.replayIssue);
  const batch = selected || available[0]?.id;
  const [baseline, compare] = useState('');
  const other = available.find((r) => r.id === baseline && r.id !== batch);
  const [from, start] = useState(''),
    [through, end] = useState('');
  const period = ServicePeriod.safeParse({ from, through }).data;
  const invalid = !!(from || through) && !period;
  // Check both complete runs, even when the report and receipt filters differ.
  // A reference can also belong to a claim outside either comparison run.
  const shared = bankReferenceConflicts(rows);
  const reasons = new Set<string>();
  const conflicts = new Set<string>();
  for (const row of rows) {
    if (row.batch !== batch && row.batch !== other?.id) continue;
    const issues = paymentEvidenceIssues(row, shared);
    if (row.bankIssue || row.unmatchedReference || issues.length) conflicts.add(row.batch);
    for (const reason of issues) reasons.add(reason);
  }
  const currentBlocked = !!batch && conflicts.has(batch);
  const baselineBlocked = !!other && conflicts.has(other.id);
  const blocked = currentBlocked || baselineBlocked;
  const result = usePaymentReport(invalid || blocked ? undefined : batch, other?.id, period);
  const report = invalid || blocked || result.isError ? undefined : result.data?.current;
  const previous = result.data?.baseline;
  const scoped = report && scopeTotals(report, group);
  const codes = [...new Set(report?.groups.map((r) => r.group))].sort();
  const matched = report?.groups.filter((r) => !group || r.group === group);
  return (
    <section className="panel registered-payments" aria-label="Registered group payments">
      <div className="tools">
        <h2>Registered group payments</h2>
        {batch && (
          <button
            className="claim-button"
            disabled={invalid || result.isFetching}
            onClick={() =>
              blocked
                ? void client.invalidateQueries({ queryKey: ['operations'], exact: true })
                : void result.refetch()
            }
          >
            Refresh payment report
          </button>
        )}
        {available.length > 0 && (
          <select
            aria-label="Payment report run"
            value={batch}
            onChange={(e) => {
              notify('');
              set(e.target.value);
              compare('');
              choose('');
            }}
          >
            {available.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id.slice(0, 8)} ·{' '}
                {new Date(r.at).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' })}
              </option>
            ))}
          </select>
        )}
        {batch && (
          <fieldset className="service-period">
            <legend>First service date</legend>
            <label>
              From
              <input
                type="date"
                aria-label="First service from"
                value={from}
                onChange={(e) => {
                  notify('');
                  start(e.target.value);
                }}
              />
            </label>
            <label>
              Through
              <input
                type="date"
                aria-label="First service through"
                value={through}
                onChange={(e) => {
                  notify('');
                  end(e.target.value);
                }}
              />
            </label>
            {(from || through) && (
              <button
                className="claim-button"
                onClick={() => {
                  notify('');
                  start('');
                  end('');
                }}
              >
                Clear dates
              </button>
            )}
          </fieldset>
        )}
        {report && (codes.length > 0 || group) && (
          <select
            aria-label="Registered employer filter"
            value={group}
            onChange={(e) => {
              notify('');
              choose(e.target.value);
            }}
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
        {report && !!matched?.length && result.data && (
          <ReportDownload
            key={[batch, baseline, group, result.data.version].join('/')}
            rows={matched}
            batch={report.batch}
            period={report.period}
            baseline={previous?.batch}
            group={group}
            version={result.data.version}
            notify={notify}
            refresh={() => void result.refetch()}
          />
        )}
      </div>
      {period && (
        <p>
          First service from {period.from} through {period.through}. Includes all lines and
          subsequent payments and returns for those claims.
        </p>
      )}
      {!blocked && notice && <p role="alert">{notice}</p>}
      <details className="report-help">
        <summary>How these totals are calculated</summary>
        <p>
          One local run · Approved claims only. Uses current{' '}
          <Link to="/operations?tab=Employers">enrollment history</Link> on service dates. Claims
          without a unique group and plan remain in the run total and are excluded from the CSV.
          Selecting an employer limits the summary, comparison and CSV to its matched claims. People
          are counted once per employer across plans. CSV amounts are cents.
        </p>
      </details>
      {!batch ? (
        <p>Complete a local run first.</p>
      ) : invalid ? (
        <p role="alert">Enter both dates with the end on or after the start.</p>
      ) : blocked ? (
        <p role="alert">
          {reasons.size ? 'Payment evidence' : 'Bank'} verification required for{' '}
          {currentBlocked && baselineBlocked
            ? 'both runs'
            : baselineBlocked
              ? 'the baseline run'
              : 'the selected run'}
          . Totals and downloads are paused.{' '}
          {reasons.size
            ? 'Check ' + Array.from(reasons).join(' and ') + '.'
            : 'Ask Finance to check the original bank records.'}{' '}
          Refresh the payment report after verification.
        </p>
      ) : result.isError ? (
        <p role="alert">
          Unable to verify {other ? 'both runs' : 'this run'}. Check enrollment and payment history,
          then refresh the report.
        </p>
      ) : !report ? (
        <p>Checking payment events…</p>
      ) : (
        <>
          {scoped && (
            <>
              <Summary
                name={group ? group + ' · Employer total' : 'All approved claims'}
                t={scoped}
              />
              <div className="op-line">
                <strong>Payment events verified · {money(scoped.net)} net</strong>
                {!group && <span>Unresolved claims · {report.excluded}</span>}
              </div>
            </>
          )}
          {matched?.some((g) => g.benchmark) ? (
            <section aria-label="Plan benchmarks">
              <h3>Plan benchmarks</h3>
              <p>
                Sample savings subtract approved amounts from fictional reference amounts. This
                comparison excludes unassigned claims and is unaffected by bank returns.
              </p>
              {report.employers.filter((e) => !group || e.group === group).map((e) => {
                const result = employerSavings(report, e.group);
                return (
                  <div className="op-line" key={e.group}>
                    <strong>{e.group} · Employer savings</strong>
                    {result ? (
                      <>
                        <span>{result.source} · Revision {result.revision}</span>
                        <span>Reference {money(result.amount)} · Approved {money(e.totals.approved)}</span>
                        <strong>{money(result.savings)}</strong>
                      </>
                    ) : (
                      <span>Unavailable · All plans need complete coverage under one reference revision.</span>
                    )}
                  </div>
                );
              })}
              {matched.map(({ group, plan, totals, benchmark: b }) => (
                <div className="op-line" key={group + ' ' + plan}>
                  <strong>
                    {group} · {plan}
                  </strong>
                  {b && (
                    <span>
                      {b.source} · Revision {b.revision} · Matched lines · {b.matched} of{' '}
                      {totals.lines}
                    </span>
                  )}
                  {!b || b.amount === null ? (
                    <span>
                      Savings unavailable
                      {b && (
                        <>
                          {' '}
                          · Missing {b.missing} · Conflicting {b.conflicting} · Unverified site{' '}
                          {b.unverifiedSite}
                        </>
                      )}
                    </span>
                  ) : (
                    <>
                      <span>
                        Benchmark {money(b.amount)} · Approved {money(totals.approved)}
                      </span>
                      <strong>Sample savings {money(b.amount - totals.approved)}</strong>
                    </>
                  )}
                </div>
              ))}
            </section>
          ) : (
            <p>
              Benchmark savings unavailable. No benchmark has been approved for registered groups.
            </p>
          )}
          {group && !matched?.length && <p role="status">No current match for this group.</p>}
          {matched?.map((g) => (
            <Summary key={g.group + ' ' + g.plan} name={g.group + ' · ' + g.plan} t={g.totals} />
          ))}
          {!!matched?.length && (
            <details className="report-help">
              <summary>Break down by system and location</summary>
              <p>
                Sites come from synthetic profiles. Each service date must match one registered
                route. Unverified sites stay in plan totals. People can appear at more than one
                site.
              </p>
              {result.data && (
                <div className="tools">
                  <ReportDownload
                    sites
                    rows={matched}
                    batch={report.batch}
                    period={report.period}
                    baseline={previous?.batch}
                    group={group}
                    version={result.data.version}
                    notify={notify}
                    refresh={() => void result.refetch()}
                  />
                </div>
              )}
              {matched.map((plan) => (
                <section
                  key={plan.group + ' ' + plan.plan}
                  aria-label={plan.group + ' ' + plan.plan + ' sites'}
                >
                  <h3>
                    {plan.group} · {plan.plan} sites
                  </h3>
                  {plan.sites.map(({ site, totals }) => (
                    <Summary
                      key={JSON.stringify(site)}
                      name={site ? site.system + ' · ' + site.location : 'Unverified site'}
                      t={totals}
                    />
                  ))}
                </section>
              ))}
            </details>
          )}
          {!group &&
            report.unresolved.map((u) => (
              <Summary key={u.reason} name={'Unresolved · ' + u.reason} t={u.totals} />
            ))}
        </>
      )}
      {available.length > 1 && (
        <section aria-label="Run comparison">
          <div className="tools">
            <h3>Compare {group || 'all groups'}</h3>
            <select
              aria-label="Comparison run"
              value={other?.id ?? ''}
              onChange={(e) => {
                notify('');
                compare(e.target.value);
              }}
            >
              <option value="">Choose a baseline run</option>
              {available
                .filter((r) => r.id !== batch)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id.slice(0, 8)} ·{' '}
                    {new Date(r.at).toLocaleString('en-US', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </option>
                ))}
            </select>
          </div>
          {other && report && previous && (
            <Comparison group={group} current={report} baseline={previous} />
          )}
        </section>
      )}
    </section>
  );
}
function usePaymentReport(batch?: string, baseline?: string, period?: ServicePeriod) {
  const { read: readEvidence, confirm } = useWorkspaceEvidence();
  return useQuery({
    queryKey: ['operations', 'registered-report', batch, baseline, period],
    enabled: !!batch,
    gcTime: 0,
    refetchInterval: 15000,
    retry: false,
    queryFn: async ({ signal }) => {
      if (!batch) throw Error();
      const params = new URLSearchParams({ batch, ...period, ...(baseline ? { baseline } : {}) });
      const response = await readEvidence('/api/registered-report?' + params, { signal });
      if (!response.ok) throw Error();
      const json = await response.json();
      const pair = baseline
        ? RegisteredComparison.parse(json)
        : { current: RegisteredReport.parse(json), baseline: undefined };
      if (pair.current.batch !== batch || pair.baseline?.batch !== baseline) throw Error();
      for (const r of [pair.current, pair.baseline]) {
        if (r && (r.period?.from !== period?.from || r.period?.through !== period?.through))
          throw Error();
      }
      const version = response.headers.get('X-Report-Version');
      if (!version || !/^[a-f0-9]{64}$/.test(version)) throw Error();
      await confirm(signal);
      return { ...pair, version };
    },
  });
}

function ReportDownload({
  rows,
  period,
  sites = false,
  batch,
  baseline,
  group,
  version,
  notify,
  refresh,
}: {
  rows: RegisteredReport['groups'];
  period: ServicePeriod | undefined;
  sites?: boolean;
  batch: string;
  baseline: string | undefined;
  group: string;
  version: string;
  notify: (message: string) => void;
  refresh: () => void;
}) {
  const params = new URLSearchParams({
    batch,
    version,
    ...period,
    ...(sites ? { detail: 'sites' } : {}),
    ...(baseline ? { baseline } : {}),
    ...(group ? { group } : {}),
  });
  return (
    <CsvDownload className="claim-button"
      expected={registeredCsv(rows, sites)}
      path={'/api/registered-report.csv?' + params}
      filename={
        (sites ? 'registered-sites-' : 'registered-') +
        (group || 'groups') +
        '-' +
        batch +
        (period ? '-' + period.from + '-' + period.through : '') +
        '.csv'
      }
      label={
        sites
          ? 'Download site CSV'
          : group
            ? 'Download selected group CSV'
            : 'Download matched groups CSV'
      }
      notify={notify}
      refresh={refresh}
    />
  );
}

function scopeTotals(report: RegisteredReport, group: string) {
  return group ? report.employers.find((row) => row.group === group)?.totals : report.totals;
}
function breakdown(report: RegisteredReport, group: string) {
  const rows = new Map<string, RegisteredReport['totals']>();
  for (const row of report.groups)
    if (!group || group === row.group) rows.set(row.group + ' · ' + row.plan, row.totals);
  if (!group)
    for (const row of report.unresolved) rows.set('Unresolved · ' + row.reason, row.totals);
  return rows;
}
function siteTotals(report: RegisteredReport, group: string) {
  const rows = new Map<string, RegisteredReport['totals']>();
  for (const plan of report.groups) {
    if (group && plan.group !== group) continue;
    for (const { site, totals } of plan.sites) {
      const name = site ? site.system + ' · ' + site.location : 'Unverified site';
      rows.set(plan.group + ' · ' + plan.plan + ' · ' + name, totals);
    }
  }
  return rows;
}

function Comparison({
  group,
  current,
  baseline,
}: {
  group: string;
  current: RegisteredReport;
  baseline: RegisteredReport;
}) {
  const before = breakdown(baseline, group),
    after = breakdown(current, group);
  const previous = scopeTotals(baseline, group),
    selected = scopeTotals(current, group);
  if (group && !selected)
    return <p>No current match for this group. Choose a different employer to compare.</p>;
  const earlierSites = siteTotals(baseline, group),
    selectedSites = siteTotals(current, group);
  const sites = [...new Set([...earlierSites.keys(), ...selectedSites.keys()])].sort();
  const labels = [...new Set([...before.keys(), ...after.keys()])].sort();
  const describe = (t?: RegisteredReport['totals']) =>
    t
      ? t.claims + ' claims · ' + money(t.net) + ' net · ' + money(t.outstanding) + ' outstanding'
      : 'No approved claims';
  const delta = (value: number) =>
    (value < 0 ? '−' : value > 0 ? '+' : '') + money(Math.abs(value));
  const comparison = group ? compareEmployerSavings({ current, baseline }, group) : null;
  return (
    <>
      <p>
        Baseline {baseline.batch.slice(0, 8)} → selected {current.batch.slice(0, 8)}. Both runs use
        the same snapshot of enrollment and payments. Repeated test claims count once per run. The
        CSV uses the selected run.
        {group && ' Both runs are filtered to ' + group + '.'}
      </p>
      <div className="op-line">
        <strong>Change in net {delta((selected?.net ?? 0) - (previous?.net ?? 0))}</strong>
        <span>
          Outstanding {delta((selected?.outstanding ?? 0) - (previous?.outstanding ?? 0))}
        </span>
        {!group && (
          <span>
            Unresolved claims {baseline.excluded} → {current.excluded}
          </span>
        )}
      </div>
      {comparison && (
        <section className="site-comparison" aria-label="Employer savings comparison">
          <strong>{group} · Change in sample savings</strong>
          <div>
            {([['Baseline', previous], ['Selected', selected]] as const).map(([label, t]) => (
              <div key={label}>
                <b>{label}</b>
                {t ? (
                  <>
                    <span>People {t.people} · Claims {t.claims} · Lines {t.lines}</span>
                    <span>Approved {money(t.approved)}</span>
                    <span>Settled {money(t.settled)} · Returned {money(t.returned)}</span>
                    <span>Net paid {money(t.net)}</span>
                    <span>Outstanding balance {money(t.outstanding)}</span>
                  </>
                ) : <span>No matched approvals</span>}
              </div>
            ))}
          </div>
          {comparison.change === undefined ? (
            <p>Savings change unavailable. {comparison.reason}</p>
          ) : (
            <>
              <p>{comparison.after.source} · Revision {comparison.after.revision}</p>
              <p>Reference {money(comparison.before.amount)} → {money(comparison.after.amount)}</p>
              <strong>
                Savings {money(comparison.before.savings)} → {money(comparison.after.savings)}
                <br />
                Change <span style={{ whiteSpace: 'nowrap' }}>{delta(comparison.change)}</span>
              </strong>
            </>
          )}
          <p>
            Savings equal the reference less approved charges. Changes can reflect different
            services or claim counts. Unassigned claims are excluded. Returns affect funding only.
          </p>
        </section>
      )}
      {[group ? group + ' · Employer total' : 'All approved claims', ...labels].map((label, i) => (
        <div className="op-line" key={label}>
          <strong>{label}</strong>
          <span>Baseline · {describe(i ? before.get(label) : previous)}</span>
          <span>Selected · {describe(i ? after.get(label) : selected)}</span>
        </div>
      ))}
      {!!sites.length && (
        <details className="report-help">
          <summary>Compare systems and locations</summary>
          <p>
            Each row compares the same employer, plan and synthetic site. A missing row has no
            approved claims in that run. The site CSV covers the selected run only.
          </p>
          {sites.map((label) => {
            const a = earlierSites.get(label),
              b = selectedSites.get(label);
            return (
              <section className="site-comparison" key={label} aria-label={label}>
                <strong>{label}</strong>
                <div>
                  {(
                    [
                      ['Baseline', a],
                      ['Selected', b],
                    ] as const
                  ).map(([name, t]) => (
                    <div key={name}>
                      <b>{name}</b>
                      {t ? (
                        <>
                          <span>Claims {t.claims}</span>
                          <span>Net {money(t.net)}</span>
                          <span>Outstanding {money(t.outstanding)}</span>
                          <span>Returned {money(t.returned)}</span>
                        </>
                      ) : (
                        <span>No approved claims</span>
                      )}
                    </div>
                  ))}
                </div>
                <span>
                  Net change {delta((b?.net ?? 0) - (a?.net ?? 0))} · Outstanding change{' '}
                  {delta((b?.outstanding ?? 0) - (a?.outstanding ?? 0))}
                </span>
              </section>
            );
          })}
        </details>
      )}
    </>
  );
}
