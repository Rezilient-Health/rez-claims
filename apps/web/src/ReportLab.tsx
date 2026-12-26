import { ReportAgreement } from './ReportAgreement.js';
import { useWorkspaceEvidence } from './commandAccess.js';
import { CsvDownload } from './CsvDownload.js';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  reportAgreement,
  reportCsv,
  ReportRequest,
  ReportResult,
  mayPreviewReport,
  type Operator,
} from '@rez-claims/contracts';
import { money } from './demoModel.js';

class ReportMismatch extends Error {}

const signed = (n: number) => (n < 0 ? '−' : '') + money(Math.abs(n));
const count = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);
function Benchmark({ totals }: { totals: ReportResult['totals'] }) {
  if (!totals.claims) return <span>No claims in this period</span>;
  return (
    <div>
      <span>
        Benchmark coverage · {totals.benchmarkClaims} of {count(totals.claims, 'claim')}
      </span>
      {totals.benchmarkCents === null || totals.savings === null ? (
        <div>Savings unavailable · missing benchmark</div>
      ) : (
        <>
          <div>
            Benchmark {money(totals.benchmarkCents)} · Allowed {money(totals.allowed)}
          </div>
          <strong>Sample benchmark less allowed {signed(totals.savings)}</strong>
        </>
      )}
    </div>
  );
}

export function ReportLab({ role }: { role: Operator }) {
  const [notice, notify] = useState('');
  function set(value: ReportRequest) {
    notify('');
    select(value);
  }
  const [q, select] = useState<ReportRequest>({
    group: 'SYN-A',
    audience: role === 'finance' ? 'carrier' : 'employer',
    basis: 'service',
    from: '2026-01-01',
    through: '2026-12-31',
    site: 'all',
  });
  const permitted = mayPreviewReport(role, q);
  const valid = ReportRequest.safeParse(q).success;
  const { read: readEvidence, confirm } = useWorkspaceEvidence();
  const result = useQuery({
    queryKey: ['sample-report', role, q],
    enabled: permitted && valid,
    // Never redisplay a previous recipient's detail while verifying a selection.
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const r = await readEvidence('/api/sample-report?' + new URLSearchParams(q), { signal });
      if (!r.ok) throw Error();
      // Match the exact server-checked payload before showing person-level data.
      const bytes = await r.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const version = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
      if (version !== r.headers.get('X-Report-Version')) throw new ReportMismatch();
      const checked = ReportResult.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
      if (!checked.success) throw new ReportMismatch();
      const parsed = checked.data;
      if ((Object.keys(q) as (keyof ReportRequest)[]).some((key) => parsed[key] !== q[key]))
        throw new ReportMismatch();
      const definition = reportAgreement(parsed);
      const scope = new TextEncoder().encode(JSON.stringify(definition));
      const hash = await crypto.subtle.digest('SHA-256', scope);
      const agreementId = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
      if (agreementId !== r.headers.get('X-Report-Agreement')) throw new ReportMismatch();
      await confirm(signal);
      return { parsed, version, csv: reportCsv(parsed), definition, agreementId };
    },
  });
  if (!permitted) return null;
  const preview = valid && !result.isFetching && !result.isError ? result.data : undefined;
  const data = preview?.parsed;
  const t = data?.totals;
  return (
    <section className="panel audience-report" aria-label="Audience preview">
      <div className="tools">
        <h2>Audience preview</h2>
        {data && t && t.claims > 0 && (
          <CsvDownload className="claim-button"
            expected={preview.csv}
            preview={{ agreement: preview.agreementId, version: preview.version }}
            path={'/api/sample-report.csv?' + new URLSearchParams(q)}
            filename={
              ['synthetic', q.group, q.audience, q.site, q.basis, q.from, q.through].join('-') +
              '.csv'
            }
            label={'Download ' + q.audience + ' sample CSV'}
            notify={notify}
            refresh={() => void result.refetch()}
          />
        )}
      </div>
      {notice && <p role="alert">{notice}</p>}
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
              <option value="carrier">Carrier claim detail</option>
            )}
            {mayPreviewReport(role, { ...q, audience: 'stop-loss' }) && (
              <option value="stop-loss">Stop-loss by person</option>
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
        <p role="alert">
          {result.error instanceof ReportMismatch
            ? 'Report evidence does not match the selection or totals. Ask Operations to verify the source records.'
            : 'Report unavailable. Verify your access.'}
        </p>
      ) : !t || !data ? (
        <p>Loading preview…</p>
      ) : !t.claims ? (
        <p>No sample claims in this period.</p>
      ) : (
        <>
          <div className="op-line" aria-label="Internal preview scope">
            <strong>{data.disclosure.recipient}</strong>
            <span>{data.disclosure.purpose} · Internal preview only</span>
          </div>
          <ReportAgreement key={preview.version} data={data} version={preview.version}
            definition={preview.definition} agreementId={preview.agreementId} />
          <p aria-label="Download scope">
            {data.audience === 'carrier'
              ? 'Claim detail includes person, encounter and claim IDs, service and payment dates, and amounts.'
              : data.audience === 'stop-loss'
                ? 'Each person’s row includes a person ID, claim count, plan liability and net paid. Claim and encounter IDs stay out of this file.'
                : 'Grouped totals only. The file excludes person, encounter and claim IDs.'}
          </p>
          <div className="op-line">
            <strong>
              {count(t.people, 'person', 'people')} · {count(t.encounters, 'encounter')} ·{' '}
              {count(t.claims, 'claim')} · {count(t.lines, 'line')}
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
            <span>Sample baseline · {data.benchmarkSource}</span>
          </div>
          <p>
            Savings compare the fictional reference amount with allowed charges for the same claims.
            A missing benchmark withholds savings for the affected totals. Returns affect net paid only.
          </p>
          <div className="op-line">
            <Benchmark totals={t} />
          </div>
          {data.bySite.map((s) => (
            <div className="op-line" key={s.site + s.system}>
              <strong>
                {s.site} · {s.system}
              </strong>
              <span>
                Claims {s.totals.claims} · Lines {s.totals.lines} · Net paid {signed(s.totals.net)}
              </span>
              {data.bySite.length > 1 && <Benchmark totals={s.totals} />}
            </div>
          ))}
          <div className="op-line">
            <span>Plan liability less net paid</span>
            <strong>{signed(t.liability - t.net)}</strong>
          </div>
          {data.audience === 'employer' && t.claims > 0 && (
            <p>
              {money(t.liability - t.gross)} without a recorded payment · {money(t.returned)} returned.
              These amounts exclude member cost share and do not authorize payment.
            </p>
          )}
          {data.audience === 'stop-loss' && (
            <>
              <p>
                Internal stop-loss review · SYN-A only. Amounts exclude member cost share.
                Attachment points and recoveries require confirmed policy terms.
              </p>
              {data.participants.map((person) => (
                <div key={person.person} className="op-line">
                  <strong>
                    {person.person} · {count(person.claims, 'claim')}
                  </strong>
                  <span>
                    Plan liability {money(person.liability)} · Net paid {money(person.net)}
                  </span>
                </div>
              ))}
            </>
          )}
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
