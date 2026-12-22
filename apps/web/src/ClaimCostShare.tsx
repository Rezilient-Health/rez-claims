import { FamilyDeductible, PlanTerms, type FamilyDesign } from './FamilyDeductible.js';
import { useState } from 'react';
import {
  claimCostShare,
  percentagePreview,
  type ExampleLine,
} from '@rez-claims/domain/benefit-lab';
import { high, initial, standard } from './benefitExamples.js';
import { money } from './demoModel.js';
import './claimCostShare.css';

export function ClaimCostShare({
  lines,
  total,
}: {
  lines: (ExampleLine & { billed: number })[];
  total: number;
}) {
  const [design, setDesign] = useState<FamilyDesign>('EMBEDDED');
  const [member, setMember] = useState<'Subscriber' | 'Dependent'>('Subscriber');
  const [balance, setBalance] = useState('sample');
  const [percent, setPercent] = useState('');
  const preview = percentagePreview(lines, percent);
  const examples = [standard, high].map((example) => {
    const plan = { ...example, design };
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
                  [member]: balance === 'met' ? (design === 'AGGREGATE' ? plan.family : plan.individual) : 0,
                },
          );
    return {
      plan,
      alternate: preview && claimCostShare(plan, opening, member, preview.lines, preview.total),
      split: claimCostShare(plan, opening, member, lines, total),
    };
  });
  return (
    <details className="claim-cost claim-menu">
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
        <FamilyDeductible design={design} change={value => {
          setDesign(value);
          if (balance === 'met') setBalance('sample');
        }} />
        <label>
          Deductible progress
          <select value={balance} onChange={(e) => setBalance(e.target.value)}>
            <option value="sample">Sample balances</option>
            <option value="zero">No credit yet</option>
            <option value="met">{design === 'AGGREGATE' ? 'Family met' : 'Individual met'}</option>
            <option value="missing">Unknown</option>
          </select>
        </label>
        <label>
          Preview % of billed
          <input
            type="text"
            inputMode="decimal"
            maxLength={6}
            placeholder="Use recorded rates"
            value={percent}
            onChange={(e) => setPercent(e.target.value)}
          />
        </label>
      </div>
      {balance === 'sample' && (
        <p>2026 credit · Subscriber $600, dependent $200. Both start 2027 at zero.</p>
      )}
      <div aria-live="polite">
        {percent && (
          <div className="cost-line">
            {preview ? (
              <>
                <strong>
                  Allowed at {percent}% · {money(total)} → {money(preview.total)}
                </strong>
                {lines.map((line, i) => (
                  <div key={i}>
                    Line {i + 1} · {money(line.billed)} billed · {money(line.allowed!)} →{' '}
                    {money(preview.lines[i]!.allowed!)}
                  </div>
                ))}
                <p>Each line rounds to cents. The same example balances apply to both amounts.</p>
              </>
            ) : (
              <p>
                Enter 0.01 to 100 with up to two decimals. Each service must price to at least one
                cent.
              </p>
            )}
            <button type="button" className="link" onClick={() => setPercent('')}>
              Clear preview
            </button>
          </div>
        )}
        {examples.some((e) => !e.split) ? (
          <p role="status">
            {balance === 'missing'
              ? 'Opening balance unavailable. Verify deductible progress before estimating either share.'
              : 'Check the service dates and priced amounts before comparing plans.'}
          </p>
        ) : (
          examples.map(
            ({ plan, split, alternate }) =>
              split && (
                <section
                  key={plan.individual}
                  aria-label={plan.hsa ? 'High deductible' : 'Standard'}
                >
                  <strong>{plan.hsa ? 'High deductible · HSA example' : 'Standard'}</strong>
                  <PlanTerms plan={plan} />
                  <div className="cost-totals">
                    <b>Member {money(split.responsibility)}</b>
                    <b>Plan {money(split.planShare)}</b>
                  </div>
                  {alternate ? (
                    <div className="cost-line">
                      <strong>At {percent}% of billed</strong>
                      <div className="cost-totals">
                        <b>Preview member {money(alternate.responsibility)}</b>
                        <b>Preview plan {money(alternate.planShare)}</b>
                      </div>
                    </div>
                  ) : (
                    preview && <p>Unable to split the preview. Check the service amounts.</p>
                  )}
                  {preview && <h4>Recorded pricing breakdown</h4>}
                  {split.rows.map((row) => (
                    <div key={row.id} className="cost-line">
                      <b>
                        Line {row.id.slice(4)} · {row.date} · {money(row.allowed)}
                      </b>
                      <div>
                        Deductible {money(row.deductible)} · Coinsurance {money(row.coinsurance)}
                      </div>
                      <div>
                        Remaining · {row.individualRemaining !== null && <>Individual {money(row.individualRemaining)} · </>}Family{' '}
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
