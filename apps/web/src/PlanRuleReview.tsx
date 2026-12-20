import { useState } from 'react';
import {
  planChoices, planNote, planNotes, planProgress, sampleRuleApplies,
  type LocalCommand, type LocalRuns, type PlanStep,
} from '@rez-claims/contracts';

const labels: Record<PlanStep,string> = {
  REQUEST:'Record external request',
  CLARIFY:'Request clarification',
  MATCH:'Link the existing rule',
  DRAFT:'Add missing rule reference',
  CORRECT:'Correct rule reference',
  REJECT:'Return for clarification',
  VERIFY:'Confirm rule reference',
  CANCEL:'Withdraw request and keep hold',
};

export function PlanRuleReview({claim,disabled,submit}: {
  claim:LocalRuns[number]['claims'][number];
  disabled:boolean;
  submit:(command:Extract<LocalCommand,{action:'review_update'}>)=>void;
}) {
  const previous = planProgress(claim.updates);
  const options = planChoices(previous);
  const [choice, select] = useState<PlanStep | ''>(options.length === 1 ? 'REQUEST' : '');
  const [checked, confirm] = useState(false);
  const lines = claim.submission?.lines ?? [];
  const applies = sampleRuleApplies(lines);
  const comparing = options.includes('VERIFY');
  const requesting = choice === 'REQUEST';
  const eligible = choice && (applies || !['MATCH','DRAFT','CORRECT','VERIFY'].includes(choice));
  return <section className="zero-decision plan-check" aria-label="Plan rule review">
    <div className="zero-heading">
      <small>{claim.escalated ? 'Benefits' : 'Claims Review'} · Synthetic exercise</small>
      <h3>{comparing ? 'Verify the proposed reference' : requesting
        ? 'Request the governing rule' : 'Waiting for plan evidence'}</h3>
      {requesting && <p>Ask the plan administrator for the approved section, version and effective dates outside the platform. No message is sent here.</p>}
    </div>
    {!requesting && <>
      <div className="zero-finding">
        <strong>Sample source · Plan Alpha</strong>
        <span>Amendment Blue · Section Blue</span>
        <span>April 1 – December 31, 2026</span>
        <span>Service ZERO requires evidence of a bundled visit before separate payment can be excluded.</span>
        <span>Submitted · {lines[0]?.code ?? 'Unavailable'} · <time>{lines[0]?.serviceDate ?? 'Date unavailable'}</time></span>
        {comparing && <strong>{previous === 'CORRECT' ? 'Section Gray → Section Blue' :
          previous === 'DRAFT' ? 'No mapping → Section Blue' : 'Section Blue matches'}</strong>}
      </div>
      {!applies && <p role="alert">No unique service and date match. Keep the hold and clarify the source.</p>}
      <label>{comparing ? 'Verification outcome' : 'External response'}
        <select disabled={disabled} value={choice} onChange={e => {
          select(e.target.value as PlanStep | ''); confirm(false);
        }}>
          <option value="">Choose an outcome</option>
          {options.map(step => <option key={step} value={step}
            disabled={!applies && ['MATCH','DRAFT','CORRECT','VERIFY'].includes(step)}>
            {labels[step]}
          </option>)}
        </select>
      </label>
    </>}
    {choice && <>
      <details><summary>Preview audit note</summary><p>{planNotes[choice]}</p></details>
      <label className="zero-confirm">
        <input type="checkbox" disabled={disabled || !eligible} checked={checked}
          onChange={e => confirm(e.target.checked)} />
        <span>{choice === 'REQUEST' ? 'I made this request outside the platform.' :
          'I checked the source and confirm this entry.'}</span>
      </label>
      <button className="run-button" disabled={disabled || !checked || !eligible}
        onClick={() => submit({id:claim.id, version:claim.version, action:'review_update',
          operation:claim.owner ? 'NOTE' : 'ASSIGN', owner:claim.escalated ? 'BENEFITS' : 'REVIEWER',
          planCheck:{step:choice, confirmed:true}, note:planNote(choice)})}>{labels[choice]}</button>
    </>}
    <small>Claim history only. No shared rule, payment or 835 changes.</small>
  </section>;
}
