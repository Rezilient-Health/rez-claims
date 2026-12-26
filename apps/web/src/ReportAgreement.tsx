import type { reportAgreement, ReportResult } from '@rez-claims/contracts';
import { money } from './demoModel.js';
import './reportAgreement.css';

export function ReportAgreement({ data, version, definition, agreementId }: {
  data: ReportResult;
  version: string;
  definition: ReturnType<typeof reportAgreement>;
  agreementId: string;
}) {
  const t = data.totals;
  const { fields } = definition;
  const scope = {
    employer: 'Confirm site aggregation and small group suppression. Do not sum distinct people across sites.',
    carrier: 'Obtain written authority for person, encounter and claim identifiers and dates on each claim.',
    'stop-loss': 'Obtain written authority for person identifiers and totals. Confirm the accumulation period and recovery terms.',
  };
  return (
    <details className="report-agreement">
      <summary>Reporting agreement · Delivery disabled</summary>
      <div>
        <strong>{data.disclosure.recipient} · {data.disclosure.purpose}</strong>
        <p>{data.group} · {data.site === 'all' ? 'All sites' : data.site} · {data.basis === 'service' ? 'Service date' : 'Original payment date'} · <span className="report-period">{data.from} – {data.through}</span></p>
        <p>{definition.grain} · {definition.units} · {definition.cutoff}</p>
        <dl>
          <dt>Plan liability</dt>
          <dd>{money(t.allowed)} allowed − {money(t.member)} member share = {money(t.liability)}</dd>
          <dt>Net paid</dt>
          <dd>{money(t.gross)} gross − {money(t.returned)} returned = {money(t.net)}</dd>
        </dl>
        <details>
          <summary>Sample fields and revision · {fields.length} fields</summary>
          <ul>{fields.map(field => <li key={field}>{field}</li>)}</ul>
          <strong>Definition v{definition.revision} · Review scope</strong>
          <p>Request a new decision if the recipient, purpose, period, site, fields or rules change.</p>
          <code>{agreementId}</code>
          <strong>Verified preview</strong>
          <p>Check the worked totals again if the preview changes. Record both SHA-256 references with the decision.</p>
          <code>{version}</code>
        </details>
        <strong>Decisions still required</strong>
        <p>{scope[data.audience]}</p>
        <ol>
          <li>Confirm the recipient, purpose, definitions, minimum fields and worked totals.</li>
          <li>Agree on cadence, time zone, correction cutoff and acknowledgment deadline.</li>
          <li>Name the destination owner and secure channel. Define retention and proof of deletion.</li>
          <li>Record written authority, approver and date for this scope and revision. Recheck any change.</li>
        </ol>
      </div>
    </details>
  );
}
