import type { EdiProfile } from '@rez-claims/contracts';
import { EdiEvidence } from './EdiEvidence.js';
import { useState } from 'react';
import { compareGeneratedBatch, generatedBatch } from '@rez-claims/x12/examples';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (value: number) => currency.format(value / 100);

export function EdiBatch({ profile }: { profile: EdiProfile }) {
  const [scenario, change] = useState<Parameters<typeof generatedBatch>[0]>('balanced');
  const batch = generatedBatch(scenario);
  const { rows, payments, total, payment, trace, count, balanced } = compareGeneratedBatch(batch);
  const exceptions = rows.filter(row => row.issues.length);
  return <section className="edi-examples" aria-label="Batch comparison">
    <label>Batch scenario
      <select value={scenario} onChange={e => change(e.target.value as typeof scenario)}>
        <option value="balanced">Two payments and one zero payment</option>
        <option value="duplicate">Repeated claim reference</option>
        <option value="missing">Unmatched claim reference</option>
        <option value="adjustment">One cent missing from a line</option>
        <option value="payment">835 total differs</option>
      </select>
    </label>
    <div className="edi-summary" role="status">
      <strong>{balanced ? 'Batch balances' : 'Review needed'}</strong>
      <span>{count} claims on 835 · {trace}</span>
      {exceptions.length > 0 && <p>Check {exceptions.length} claim references below before reconciling.</p>}
      {total !== payment && <p>Finance · Compare the 835 payment header with the sum of claim payments.</p>}
    </div>
    <div className="edi-fields">
      <strong>835 payment · {money(payment)}</strong>
      <strong>Claim payments · {money(total)}</strong>
      <strong>Difference · {money(payment - total)}</strong>
    </div>
    <EdiEvidence {...batch} profile={profile} fields={payments} title="Inspect payment totals" />
    <p>Claims are compared by payer and claim reference. A zero payment can balance when adjustments or patient responsibility account for the full charge.</p>
    {rows.map(({ ref, payer, references, submitted, reported, issues, evidence }) => (
      <details key={JSON.stringify([scenario,payer,ref])} className="edi-result" open={!!issues.length}>
        <summary>
          <strong>{ref} · {payer}</strong>
          <span data-result={issues.length ? 'Mismatch' : 'Match'}>
            {issues.length ? 'Review needed' : evidence?.paid === 0 ? 'Zero payment' : 'Paid · ' + money(evidence!.paid)}
          </span>
        </summary>
        <p>837 submissions · {submitted} &nbsp; 835 entries · {reported}</p>
        <EdiEvidence {...batch} profile={profile} fields={references} title={'Inspect references · ' + ref} />
        {issues.map(issue => <p key={issue}>{issue}</p>)}
        {evidence?.rows.map(({ id, line, r, difference }) =>
          <div key={id} className="edi-comparison">
            <strong>{id} · {line.code}</strong>
            <span>837 billed · {money(line.billed)}</span>
            <span>835 billed · {money(r.billed)}</span>
            <span>Contract adjustment · {money(r.adjusted)}</span>
            <span>Patient share · {money(r.costShare)}</span>
            <span>Paid · {money(r.paid)}</span>
            <b data-result={difference ? 'Different' : 'Match'}>Difference · {money(difference)}</b>
            <EdiEvidence {...batch} profile={profile} fields={[...r.fields.slice(2), ...line.fields, ...r.fields.slice(0, 2)]} title={'Inspect line · ' + id} />
          </div>)}
      </details>
    ))}
    <details className="edi-result"><summary>Inspect batch sources</summary>
      {batch.claims.map((file,i) => <pre key={i}>{file.replaceAll('~','~\n')}</pre>)}
      <pre>{batch.remit.replaceAll('~','~\n')}</pre>
    </details>
  </section>;
}
