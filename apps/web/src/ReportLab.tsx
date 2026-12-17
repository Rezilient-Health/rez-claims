import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ReportRequest,
  ReportResult,
  mayPreviewReport,
  type Operator,
} from '@rez-claims/contracts';
import { money } from './demoModel.js';

const signed = (n: number) => (n < 0 ? '−' : '') + money(Math.abs(n));
function download(report: ReportResult, q: ReportRequest) {
  const header = ['group', 'basis', 'from', 'through', 'siteFilter', 'site', 'system'];
  const identity = ['person', 'encounter', 'claim', 'service', 'payment', 'returnDate'] as const;
  const financial = [
    'lines',
    'billed',
    'allowed',
    'member',
    'liability',
    'gross',
    'returned',
    'net',
  ] as const;
  const counts = ['people', 'encounters', 'claims', 'discount', 'savings'] as const;
  const prefix = [report.group, q.basis, q.from, q.through, q.site];
  const rows =
    report.audience === 'carrier'
      ? [
          [...header, ...identity, ...financial],
          ...report.detail.map((r) => [
            ...prefix,
            r.site,
            r.system,
            ...identity.map((k) => r[k]),
            ...financial.map((k) => r[k]),
          ]),
        ]
      : [
          [...header, ...counts, ...financial],
          ...report.bySite.map((r) => [
            ...prefix,
            r.site,
            r.system,
            ...counts.map((k) => r.totals[k]),
            ...financial.map((k) => r.totals[k]),
          ]),
        ];
  return (
    'data:text/csv;charset=utf-8,' + encodeURIComponent(rows.map((r) => r.join(',')).join('\r\n'))
  );
}
export function ReportLab({ role }: { role: Operator }) {
  const [q, set] = useState<ReportRequest>({
    group: 'SYN-A',
    audience: role === 'finance' ? 'carrier' : 'employer',
    basis: 'service',
    from: '2026-01-01',
    through: '2026-12-31',
    site: 'all',
  });
  const permitted = mayPreviewReport(role, q);
  const valid = ReportRequest.safeParse(q).success;
  const result = useQuery({
    queryKey: ['sample-report', role, q],
    enabled: permitted && valid,
    retry: false,
    queryFn: async () => {
      const r = await fetch('/api/sample-report?' + new URLSearchParams(q));
      if (!r.ok) throw Error();
      const parsed = ReportResult.parse(await r.json());
      if (parsed.group !== q.group || parsed.audience !== q.audience) throw Error();
      return parsed;
    },
  });
  if (!permitted) return null;
  const data = valid && !result.isError ? result.data : undefined;
  const t = data?.totals;
  return (
    <section className="panel" aria-label="Audience preview">
      <div className="tools">
        <h2>Audience preview</h2>
        {data && t && t.claims > 0 && (
          <a download={'synthetic-' + q.group + '-' + q.audience + '.csv'} href={download(data, q)}>
            Download {q.audience} sample CSV
          </a>
        )}
      </div>
      <p>
        Isolated fictional records · Separate from the run report above. Dates select services or
        original payments. Returns count through the end date for that selection. CSV amounts are
        cents.
      </p>
      <div className="op-fields">
        <label>
          Preview audience
          <select
            value={q.audience}
            onChange={(e) => set({ ...q, audience: e.target.value as ReportRequest['audience'] })}
          >
            {mayPreviewReport(role, { ...q, audience: 'employer' }) && (
              <option value="employer">Employer summary</option>
            )}
            {mayPreviewReport(role, { ...q, audience: 'carrier' }) && (
              <option value="carrier">Carrier / stop-loss detail</option>
            )}
          </select>
        </label>
        <label>
          Report group
          <select
            value={q.group}
            onChange={(e) => set({ ...q, group: e.target.value as ReportRequest['group'] })}
          >
            <option>SYN-A</option>
            {mayPreviewReport(role, { ...q, group: 'SYN-B' }) && <option>SYN-B</option>}
          </select>
        </label>
        <label>
          Report location
          <select
            value={q.site}
            onChange={(e) => set({ ...q, site: e.target.value as ReportRequest['site'] })}
          >
            <option value="all">All sites</option>
            <option value="north">North</option>
            <option value="south">South</option>
          </select>
        </label>
        <label>
          Date basis
          <select
            value={q.basis}
            onChange={(e) => set({ ...q, basis: e.target.value as ReportRequest['basis'] })}
          >
            <option value="service">Service date</option>
            <option value="payment">Original payment date</option>
          </select>
        </label>
        <label>
          Period start
          <input type="date" value={q.from} onChange={(e) => set({ ...q, from: e.target.value })} />
        </label>
        <label>
          Period end
          <input
            type="date"
            value={q.through}
            onChange={(e) => set({ ...q, through: e.target.value })}
          />
        </label>
      </div>
      {!valid ? (
        <p role="alert">Choose a valid inclusive period.</p>
      ) : result.isError ? (
        <p role="alert">Report unavailable. Verify your access.</p>
      ) : !t || !data ? (
        <p>Loading preview…</p>
      ) : !t.claims ? (
        <p>No sample claims in this period.</p>
      ) : (
        <>
          <div className="op-line">
            <strong>
              {t.people} people · {t.encounters} encounters · {t.claims} claims · {t.lines} lines
            </strong>
            <strong>Net paid {signed(t.net)}</strong>
          </div>
          <div className="op-line">
            <span>
              Billed {money(t.billed)} · Allowed {money(t.allowed)}
            </span>
            <span>
              Member {money(t.member)} · Plan liability {money(t.liability)}
            </span>
          </div>
          <div className="op-line">
            <span>
              Paid {money(t.gross)} · Returned {money(t.returned)}
            </span>
            <span>Matched to sample ledger {signed(data.ledgerNet)}</span>
          </div>
          <div className="op-line">
            <span>Contract discount {money(t.discount)}</span>
            <span>
              {t.savings === null
                ? 'Savings unavailable · missing benchmark'
                : 'Sample benchmark less allowed ' + signed(t.savings)}
            </span>
          </div>
          {data.bySite.map((s) => (
            <div className="op-line" key={s.site + s.system}>
              <strong>
                {s.site} · {s.system}
              </strong>
              <span>
                Claims {s.totals.claims} · Lines {s.totals.lines} · Net paid {signed(s.totals.net)}
              </span>
            </div>
          ))}
          {data.audience === 'carrier' &&
            data.detail.map((r) => (
              <div className="op-line" key={r.claim}>
                <strong>
                  {r.person} · {r.claim}
                </strong>
                <span>
                  Service {r.service} · Paid {r.payment ?? 'Pending'}
                  {r.returnDate && ' · Returned ' + r.returnDate}
                </span>
                <span>
                  Allowed {money(r.allowed)} · Net paid {signed(r.net)}
                </span>
              </div>
            ))}
        </>
      )}
    </section>
  );
}
