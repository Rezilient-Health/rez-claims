import { AccumulatorEvidence, compareAccumulator } from '@rez-claims/contracts';
import { money } from './demoModel.js';

const dates = {start:'Benefit period start', end:'Benefit period end', asOf:'Opening balance date'};
const amounts = {
  individual:'Individual deductible', credited:'Individual credit',
  family:'Family deductible', familyCredited:'Family credit',
  allowed:'Written allowed amount', memberBps:'Member coinsurance (%)', reportedMember:'Reported member share',
};
export type BalanceDraft = Partial<Record<keyof AccumulatorEvidence, string>>;
function hundredths(value: string | undefined) {
  if (!value || !/^\d{1,7}(\.\d{1,2})?$/.test(value)) return undefined;
  const [whole, fraction=''] = value.split('.');
  return Number(whole)*100 + Number(fraction.padEnd(2,'0'));
}
function visible(key: keyof typeof amounts, design: string | undefined) {
  if (key === 'family' || key === 'familyCredited') return design !== 'INDIVIDUAL';
  if (key === 'individual' || key === 'credited') return design !== 'AGGREGATE';
  return true;
}
export function parseBalances(draft: BalanceDraft) {
  const input: Record<string, unknown> = {design:draft.design, start:draft.start, end:draft.end, asOf:draft.asOf};
  for (const key of Object.keys(amounts) as (keyof typeof amounts)[]) {
    if (!visible(key,draft.design)) continue;
    const amount = hundredths(draft[key]);
    if (amount == null) return;
    input[key] = amount;
  }
  return AccumulatorEvidence.safeParse(input).data;
}

export function BalanceFields({value, change, disabled}: {
  value: BalanceDraft; change: (draft: BalanceDraft)=>void; disabled:boolean;
}) {
  return <div className="zero-finding">
    <strong>Written deductible evidence</strong>
    <small>Use the balance immediately before this service. Enter dollars and a percentage from zero to one hundred. If other terms apply, select incomplete evidence.</small>
    <label>Deductible structure
      <select value={value.design ?? ''} disabled={disabled} onChange={e=>change({...value,design:e.target.value})}>
        <option value="">Choose structure</option>
        <option value="INDIVIDUAL">Individual only</option>
        <option value="EMBEDDED">Embedded family</option>
        <option value="AGGREGATE">Aggregate family</option>
      </select>
    </label>
    {value.design && <>
      {(Object.keys(dates) as (keyof typeof dates)[]).map(key=><label key={key}>{dates[key]}
        <input type="date" disabled={disabled} value={value[key] ?? ''}
          onChange={e=>change({...value,[key]:e.target.value})}/>
      </label>)}
      {(Object.keys(amounts) as (keyof typeof amounts)[]).filter(k=>visible(k,value.design)).map(key=>
        <label key={key}>{amounts[key]}
          <input type="text" inputMode="decimal" maxLength={10} disabled={disabled} value={value[key] ?? ''}
            onChange={e=>change({...value,[key]:e.target.value})}/>
        </label>)}
    </>}
  </div>;
}

export function BalanceComparison({value, service, priced}: {
  value: AccumulatorEvidence; service:string; priced:number | null | undefined;
}) {
  const result = compareAccumulator(value,service);
  if ('error' in result) return <p role="alert">{result.error}</p>;
  return <div className="zero-finding" aria-label="Deductible comparison">
    <strong>Written terms · {value.start} to {value.end}</strong>
    <span>Opening balance · {value.asOf}</span>
    {result.individualRemaining != null && <span>Individual remaining · {money(result.individualRemaining)}</span>}
    {result.familyRemaining != null && <span>Family remaining · {money(result.familyRemaining)}</span>}
    <span>Written allowance · {money(value.allowed)}</span>
    <span>Applied deductible · {money(result.deductible)}</span>
    <span>Coinsurance ({value.memberBps/100}%) · {money(result.coinsurance)}</span>
    <span>Reported member share · {money(value.reportedMember)}</span>
    <strong>Member {money(result.member)} · Plan {money(result.plan)}</strong>
    {result.issue && <p role="alert">{result.issue}</p>}
    {priced !== value.allowed && <p>Recorded pricing · {priced == null ? 'Unknown' : money(priced)}. Pricing must reconcile the difference before disposition.</p>}
    <small>Comparison only. No balances or claim amounts change.</small>
  </div>;
}
