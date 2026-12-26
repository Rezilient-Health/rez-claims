import { EdiParties } from './EdiParties.js';
import { EdiServices } from './EdiServices.js';
import type { EdiProfile } from '@rez-claims/contracts';
import { EdiEvidence } from './EdiEvidence.js';
import { useState } from 'react';
import { compareGeneratedBatch, compareRemittanceGrouping, generatedBatch } from '@rez-claims/x12/examples';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (value: number) => currency.format(value / 100);

export function EdiBatch({ profile }: { profile: EdiProfile }) {
  const [scenario, change] = useState<Parameters<typeof generatedBatch>[0]>('balanced');
  const batch = generatedBatch(scenario);
  const { header, rows, payments, total, payment, trace, count, balanced } = compareGeneratedBatch(batch);
  const grouping = compareRemittanceGrouping(new TextEncoder().encode(batch.remit), profile.batching);
  const exceptions = rows.filter(row => row.issues.length);
  return <section className="edi-examples" aria-label="Batch comparison">
    <label>Batch scenario
      <select value={scenario} onChange={e => change(e.target.value as typeof scenario)}>
        <option value="balanced">Two payments and one zero payment</option>
        <option value="duplicate">Repeated claim reference</option>
        <option value="missing">Unmatched claim reference</option>
        <option value="provider">Billing provider and payee differ</option>
        <option value="subscriber">Subscriber IDs differ</option>
        <option value="patient">Patient IDs differ</option>
        <option value="units">Original units differ</option>
        <option value="date">Service dates differ</option>
        <option value="charge">Claim and line charges differ</option>
        <option value="adjustment">One cent missing from a line</option>
        <option value="direction">Debit instead of credit</option>
        <option value="reversal">Reversal with positive payment</option>
        <option value="zeroReason">Zero payment reason differs</option>
        <option value="reason">Adjustment reason differs</option>
        <option value="payment">835 total differs</option>
      </select>
    </label>
    <div className="edi-summary" role="status">
      <strong>{!balanced ? 'Review needed' : grouping.matches === false ? 'Review grouping' : 'Batch balances'}</strong>
      <span>{count} claims on 835 · {trace}</span>
      <p>
        {grouping.matches === null ? 'Grouping pending. Choose a rule under Delivery.' :
          grouping.matches ? 'Grouping matches the draft · ' + grouping.rule :
            'This draft allows one claim per file. Check the grouping under Delivery.'}
      </p>
      {header.map(c => <p key={c.point.element}>{c.message}</p>)}
      {exceptions.length > 0 && <p>Claims needing review · {exceptions.length}</p>}
      {total !== payment && <p>Finance · Compare the 835 payment header with the sum of claim payments.</p>}
    </div>
    <div className="edi-fields">
      <strong>835 payment · {money(payment)}</strong>
      <strong>Claim payments · {money(total)}</strong>
      <strong>Difference · {money(payment - total)}</strong>
    </div>
    {header.length > 0 && <EdiEvidence {...batch} profile={profile} fields={header.map(c => c.point)} title="Inspect 835 discrepancy" />}
    <EdiEvidence {...batch} profile={profile} fields={payments} title="Inspect payment totals" />
    <p>A unique payer and claim reference identifies a candidate. The provider, subscriber and patient checks must pass before comparing services. A zero payment can balance when adjustments or patient responsibility account for the full charge.</p>
    {rows.map(({ ref, payer, references, submitted, reported, issues, parties, evidence }) => (
      <details key={JSON.stringify([scenario,payer,ref])} className="edi-result" open={!!issues.length}>
        <summary>
          <strong>{ref} · {payer}</strong>
          <span data-result={issues.length ? 'Mismatch' : 'Match'}>
            {issues.length ? 'Review needed' : evidence?.paid === 0 ? 'Zero payment' : (header.length ? 'Reported · ' : 'Paid · ') + money(evidence!.paid)}
          </span>
        </summary>
        <p>837 submissions · {submitted} &nbsp; 835 entries · {reported}</p>
        <EdiEvidence {...batch} profile={profile} fields={references} title={'Inspect references · ' + ref} />
        {issues.map(issue => <p key={issue}>{issue}</p>)}
        {!!evidence?.conflicts.length && <EdiEvidence {...batch} profile={profile}
          fields={evidence.conflicts.map(c => c.point)} title="Inspect 835 discrepancy" />}
        {parties && <EdiParties {...batch} profile={profile} parties={parties} />}
        {evidence && <EdiServices headerConflict={header.length > 0} {...batch} profile={profile} evidence={evidence} />}
      </details>
    ))}
    <details className="edi-result"><summary>Inspect batch sources</summary>
      {batch.claims.map((file,i) => <pre key={i}>{file.replaceAll('~','~\n')}</pre>)}
      <pre>{batch.remit.replaceAll('~','~\n')}</pre>
    </details>
  </section>;
}
