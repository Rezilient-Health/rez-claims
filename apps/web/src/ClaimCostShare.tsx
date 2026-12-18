import { useState } from 'react';
import { claimCostShare, type ExampleLine } from '@rez-claims/domain/benefit-lab';
import { high, initial, standard } from './benefitExamples.js';
import { money } from './demoModel.js';
import './claimCostShare.css';

export function ClaimCostShare({ lines, total }: { lines: ExampleLine[]; total: number }) {
  const [member, setMember] = useState<'Subscriber' | 'Dependent'>('Subscriber');
  const [balance, setBalance] = useState('sample');
  const examples = [standard, high].map((plan) => {
    const opening =
      balance === 'missing'
        ? []
        : initial.map((b) =>
            balance === 'sample'
              ? b
              : {
                  year: b.year,
                  Subscriber: 0,
                  Dependent: 0,
                  [member]: balance === 'met' ? plan.individual : 0,
                },
          );
    return { plan, split: claimCostShare(plan, opening, member, lines, total) };
  });
  return (
    <details className="claim-cost">
      <summary>Compare cost sharing</summary>
      <p>
        Illustration only · {money(total)} allowed. These examples leave the claim, payment and 835
        unchanged.
      </p>
      <div className="cost-options">
        <label>
          Example member
          <select
            value={member}
            onChange={(e) => setMember(e.target.value === 'Dependent' ? 'Dependent' : 'Subscriber')}
          >
            <option>Subscriber</option>
            <option>Dependent</option>
          </select>
        </label>
        <label>
          Deductible progress
          <select value={balance} onChange={(e) => setBalance(e.target.value)}>
            <option value="sample">Sample balances</option>
            <option value="zero">No credit yet</option>
            <option value="met">Individual met</option>
            <option value="missing">Unknown</option>
          </select>
        </label>
      </div>
      {balance === 'sample' && (
        <p>2026 credit · Subscriber $600, dependent $200. Both start 2027 at zero.</p>
      )}
      <div aria-live="polite">
        {examples.some((e) => !e.split) ? (
          <p role="status">
            {balance === 'missing'
              ? 'Opening balance unavailable. Verify deductible progress before estimating either share.'
              : 'Check the service dates and priced amounts before comparing plans.'}
          </p>
        ) : (
          examples.map(
            ({ plan, split }) =>
              split && (
                <section
                  key={plan.individual}
                  aria-label={plan.hsa ? 'High deductible' : 'Standard'}
                >
                  <strong>{plan.hsa ? 'High deductible · HSA example' : 'Standard'}</strong>
                  <p>
                    {money(plan.individual)} individual · {money(plan.family)} family ·{' '}
                    {plan.memberBps / 100}% member coinsurance
                  </p>
                  <div className="cost-totals">
                    <b>Member {money(split.responsibility)}</b>
                    <b>Plan {money(split.planShare)}</b>
                  </div>
                  {split.rows.map((row) => (
                    <div key={row.id} className="cost-line">
                      <b>
                        Line {row.id.slice(4)} · {row.date} · {money(row.allowed)}
                      </b>
                      <div>
                        Deductible {money(row.deductible)} · Coinsurance {money(row.coinsurance)}
                      </div>
                      <div>
                        Remaining · Individual {money(row.individualRemaining)} · Family{' '}
                        {money(row.familyRemaining)}
                      </div>
                    </div>
                  ))}
                </section>
              ),
          )
        )}
      </div>
      <p>
        Services apply in date order, then line order. Coinsurance rounds per line. HSA status alone
        does not change this example.
      </p>
    </details>
  );
}
