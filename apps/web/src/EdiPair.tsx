import { EdiEvidence } from './EdiEvidence.js';
import { EdiBatch } from './EdiBatch.js';
import { useState } from 'react';
import type { EdiProfile } from '@rez-claims/contracts';
import { compareGeneratedPair, generatedPair } from '@rez-claims/x12/examples';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (amount: number) => currency.format(amount / 100);
type Scenario = NonNullable<Parameters<typeof generatedPair>[1]>;

export function EdiPair({ profile }: { profile: EdiProfile }) {
  const [kind, choose] = useState<'837P' | '837I' | 'batch'>(profile.professional ? '837P' : '837I');
  const [scenario, change] = useState<Scenario>('balanced');
  if (profile.environment !== 'Test') return <p>Choose a Test template to compare synthetic remittances.</p>;
  if (!profile.remittance || !(profile.professional || profile.institutional))
    return <p>Include an inbound 837 and outbound 835 under Transactions to compare a sample pair.</p>;
  const pair = generatedPair(kind === 'batch' ? '837P' : kind, scenario);
  const { issues, evidence, references, payments } = compareGeneratedPair(pair);
  const sources = { profile, claims: [pair.claim], remit: pair.remit };
  return (
    <section className="edi-examples" aria-label="Sample remittance">
      <strong>Compare a generated 837 and 835</strong>
      <p>These abbreviated examples use fictional values and example IDs. The comparison checks arithmetic and references independently of your route settings. It does not verify a fee schedule or bank settlement.</p>
      <div className="edi-fields">
        <label>Claim type
          <select value={kind} onChange={e => choose(e.target.value as typeof kind)}>
            {profile.professional && profile.institutional && <option value="batch">Mixed batch · 3 claims</option>}
            {profile.professional && <option value="837P">837P · Professional</option>}
            {profile.institutional && <option value="837I">837I · Institutional</option>}
          </select>
        </label>
        {kind !== 'batch' && <label>Test scenario
          <select value={scenario} onChange={e => change(e.target.value as Scenario)}>
            <option value="balanced">Balanced remittance</option>
            <option value="adjustment">One cent missing</option>
            <option value="reference">Different claim reference</option>
            <option value="payment">Payment total differs</option>
          </select>
        </label>}
      </div>
      {kind === 'batch' ? <EdiBatch profile={profile} /> : <>
      <div className="edi-summary" role="status">
        <strong>{issues.length ? 'Review needed' : 'Sample balances'}</strong>
        {issues.map(issue => <p key={issue}>{issue}</p>)}
        {evidence && <span>{evidence.claim} · {evidence.trace}</span>}
      </div>
      <div className="edi-actions">
        <EdiEvidence {...sources} fields={references} title="Inspect references" />
        <EdiEvidence {...sources} fields={payments} title="Inspect payment totals" />
      </div>
      {evidence && <>
        <div className="edi-fields">
          <strong>Claim paid · {money(evidence.paid)}</strong>
          <strong>835 payment · {money(evidence.payment)}</strong>
        </div>
        {evidence.rows.map(({ id, line, r, difference }) => (
          <div className="edi-result edi-service" key={id}>
            <h4>{id} · {line.code} {line.revenue && '· Revenue ' + line.revenue}</h4>
            <div className="edi-comparison">
              <span>837 billed · {money(line.billed)}</span>
              <span>835 billed · {money(r.billed)}</span>
              <span>Contract adjustment · {money(r.adjusted)}</span>
              <span>Patient share · {money(r.costShare)}</span>
              <span>Paid · {money(r.paid)}</span>
              <EdiEvidence {...sources} fields={[...r.fields.slice(2), ...line.fields, ...r.fields.slice(0, 2)]} title={'Inspect line · ' + id} />
              <b data-result={difference ? 'Different' : 'Match'}>Difference · {money(difference)}</b>
            </div>
          </div>
        ))}
      </>}
      {([['837',pair.claim],['835',pair.remit]] as const).map(([name, text]) =>
        <details className="edi-result" key={name}>
          <summary>Inspect sample {name}</summary>
          <pre>{text.replaceAll('~', '~\n')}</pre>
        </details>)}
      </>}
    </section>
  );
}
