import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  allowed, allowanceDecision, supportNotes, reviewStatements,
  type SupportRecord, type LocalCommand, type LocalRuns, type Operator,
} from '@rez-claims/contracts';
import { money } from './demoModel.js';
import { BalanceComparison } from './BalanceEvidence.js';
import { investigationBlocker } from './InvestigationPlan.js';

type Claim = LocalRuns[number]['claims'][number];
type Choice = 'RATE_DISPUTE' | 'SOURCE_DISPUTE';

export function AllowanceReview({claim, record, role, assisted, disabled, batch, submit}:{
  claim:Claim; record:SupportRecord; role:Operator; assisted:boolean; disabled:boolean; batch:string;
  submit:(command:Extract<LocalCommand,{action:'review_update'}>)=>void;
}) {
  const [choice, choose] = useState<Choice | ''>('');
  const [confirmed, confirm] = useState(false);
  const decision = allowanceDecision(record,claim.review,role === 'pricing' || role === 'sandbox');
  const pending = record.step === 'RATE_DISPUTE';
  const canCompare = pending && allowed(role,'start');
  const compare = canCompare && <Link className="claim-button" state={{compareSchedule:claim.id}}
    to={'/operations?tab=Exceptions&run='+batch+'&claim='+claim.id}>Compare corrected schedule</Link>;
  if (decision.kind === 'WAIT') return <section className="zero-decision">
    <strong>{pending ? 'Schedule correction pending' : 'Waiting for Pricing'}</strong>
    <p>Pricing owns the allowance discrepancy. Payment stays on hold.</p>{compare}
  </section>;
  const blocker = investigationBlocker(claim);
  const reply = record.reply;
  if (blocker || decision.kind === 'REFRESH' || !reply?.balances || !record.pricing || !record.response ||
      claim.updates.at(-1)?.revision !== claim.version)
    return <p role="alert">{blocker ?? 'Pricing evidence changed. Reload the claim and verify its sources.'}</p>;
  const {citations} = decision;
  const send = () => {
    if (!confirmed || disabled || !choice || !record.response) return;
    submit({
      action:'review_update', id:claim.id, version:claim.version,
      ...(choice === 'SOURCE_DISPUTE'
        ? {operation:'RETURN' as const,owner:'REVIEWER' as const,confirmedReview:'SERVICE_RATE' as const}
        : {operation:'NOTE' as const,owner:'PRICING' as const}),
      note:supportNotes[choice],
      supportCheck:{step:choice,confirmed:true,request:record.request,planEvent:record.planEvent,response:record.response},
    });
  };
  return <section className="zero-decision plan-check" aria-label="Allowance review">
    <div className="zero-heading">
      <small>Pricing · Payment on hold</small>
      <h3>{pending ? 'Schedule correction pending' : 'Compare written allowance'}</h3>
      <span>{record.pricing.code} · {record.serviceDate}</span>
    </div>
    <div className="zero-finding">
      <strong>Written allowance · {citations.source}</strong>
      <span>{reply.plan} · Section {citations.section} · Version {citations.version}</span>
      <span>Written amount · {money(reply.balances.allowed)}</span>
      <span>Schedule entry {citations.entry} · {money(record.pricing.priced)}</span>
      <strong>Difference · {money(decision.difference)}</strong>
    </div>
    <details><summary>Confirmed balance evidence</summary>
      <BalanceComparison value={reply.balances} service={reply.serviceDate} priced={record.pricing.priced}/>
    </details>
    {pending ? <>
      <p role="status">The discrepancy is recorded. Operations can compare a corrected schedule in a linked run. The original claim stays held.</p>
      {compare}
    </> : assisted && <div className="zero-finding" aria-label="Pricing guidance">
      <strong>Suggested check</strong>
      <span>Compare entry {citations.entry} with the contract in effect on {record.serviceDate}. A zero plan share in {citations.source} does not establish a zero rate.</span>
      <small>Based on the saved evidence. Pricing decides which source needs correction.</small>
    </div>}
    <label>Pricing finding
      <select value={choice} disabled={disabled} onChange={e=>{choose(e.target.value as Choice|''); confirm(false);}}>
        <option value="">{pending ? 'Keep awaiting correction' : 'Choose a finding'}</option>
        {!pending && <option value="RATE_DISPUTE">Correct fee schedule</option>}
        <option value="SOURCE_DISPUTE">Correct written allowance</option>
      </select>
    </label>
    {choice && <>
      <p>{supportNotes[choice]}</p>
      <label className="zero-confirm">
        <input type="checkbox" disabled={disabled} checked={confirmed} onChange={e=>confirm(e.target.checked)}/>
        {choice === 'SOURCE_DISPUTE' ? reviewStatements.SERVICE_RATE :
          'I checked the contract and confirmed the schedule discrepancy.'}
      </label>
      <button className="run-button" disabled={disabled || !confirmed} onClick={send}>
        {choice === 'SOURCE_DISPUTE' ? 'Return for clarification' : 'Record schedule discrepancy'}
      </button>
    </>}
    <Link className="claim-button" to="/review">Back to review queue</Link>
  </section>;
}
