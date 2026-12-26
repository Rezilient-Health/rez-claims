import type { EdiProfile } from '@rez-claims/contracts';
import type { compareGeneratedPair } from '@rez-claims/x12/examples';
import { EdiEvidence } from './EdiEvidence.js';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (amount: number) => currency.format(amount / 100);
type Comparison = NonNullable<ReturnType<typeof compareGeneratedPair>['evidence']>;

export function EdiServices({ evidence, headerConflict, ...sources }: {
  evidence: Pick<Comparison, 'claim' | 'rows' | 'charges' | 'conflicts'>;
  headerConflict: boolean;
  profile: EdiProfile;
  claims: string[];
  remit: string;
}) {
  const { charges, rows, claim } = evidence;
  const mismatch = charges.claim !== charges.submitted || charges.reported !== charges.services ||
    charges.claim !== charges.reported;
  return <>
    <div className="edi-result edi-charges">
      <div>
        <strong data-result={mismatch ? 'Different' : 'Match'}>
          {mismatch ? 'Check billed totals' : 'Billed totals match'}
        </strong>
        <p>837 claim · {money(charges.claim)} · Service lines · {money(charges.submitted)}</p>
        <p>835 claim · {money(charges.reported)} · Service lines · {money(charges.services)}</p>
      </div>
      <EdiEvidence {...sources} fields={charges.fields} title={'Inspect charges · ' + claim} />
    </div>
    {rows.map(({ id, line, r, difference, fields }) => {
      const review = headerConflict || evidence.conflicts.some(c => !c.line || c.line === id);
      const different = line.units !== r.units || line.date !== r.date || line.code !== r.code ||
        line.revenue !== r.revenue || line.billed !== r.billed;
      return <div className="edi-result edi-service" key={id}>
        <h4>{id} · {line.code} {line.revenue && '· Revenue ' + line.revenue}</h4>
        <p>837 · {line.date} · Submitted units · {line.units}</p>
        <p data-result={different ? 'Different' : undefined}>
          835 · {r.date} · Original units · {r.units ?? 'Missing'} · Paid units · {r.paidUnits ?? 'Unreported'}
          {line.code !== r.code && ' · ' + r.code}
          {line.revenue !== r.revenue && ' · Revenue ' + (r.revenue || 'Missing')}
        </p>
        <div className="edi-comparison">
          <span>837 billed · {money(line.billed)}</span>
          <span>835 billed · {money(r.billed)}</span>
          <span>Contract adjustment · {money(r.adjusted)}</span>
          <span>Patient share · {money(r.costShare)}</span>
          <span>{review ? 'Reported payment' : 'Paid'} · {money(r.paid)}</span>
          <b data-result={difference ? 'Different' : different || review ? undefined : 'Match'}>Difference · {money(difference)}</b>
          <EdiEvidence {...sources} fields={fields} title={'Inspect line · ' + id} />
        </div>
      </div>;
    })}
  </>;
}
