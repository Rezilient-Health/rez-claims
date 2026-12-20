import { ClaimPlan, useClaimPlan } from './PlanManager.js';
import { useState } from 'react';
import {
  clarificationReasons, withdrawalReasons, planReasons, PlanReason, planActions, latestPlan, planNote, planNotes, planProgress, PlanReference, planReferenceApplies,
  ruleTypes, planSummary, type LocalCommand, type LocalRuns, type PlanStep,
} from '@rez-claims/contracts';

type Claim = LocalRuns[number]['claims'][number];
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

const reasonTitles: Record<keyof typeof planReasons,string> = {
  DATES:'Effective dates', VERSION:'Plan section or version', CONFLICT:'Conflicting provisions',
  ENROLLMENT:'Plan enrollment', DUPLICATE:'Duplicate request', WRONG_SOURCE:'Wrong source',
  RATE:'Pricing review needed',
};

export function verifiedRule(claim:Claim) {
  if (planProgress(claim.updates) !== 'VERIFY') return;
  return [...claim.updates].reverse().find(u => u.plan_record?.step === 'VERIFY')?.plan_record?.reference;
}

export function VerifiedPlan({claim}:{claim:Claim}) {
  const rule = verifiedRule(claim);
  return <div className="zero-finding">
    <strong>{claim.escalated ? 'Ready to return to Claims Review' : 'Plan reference verified'}</strong>
    <span>{rule ? planSummary(rule) : 'No dated provision on file'}</span>
    <p>{rule ? ruleTypes[rule.kind][1] : 'Confirm the governing provision with Benefits before disposition.'}</p>
    <ClaimPlan id={claim.id} revision={claim.version} plan={rule?.plan} />
    <small>{claim.escalated ? 'Return the finding to Claims Review.' :
      'Record missing evidence or refer a rate mismatch to Pricing.'} Payment stays held.</small>
  </div>;
}

export function PlanRuleReview({claim,disabled,submit}: {
  claim:Claim;
  disabled:boolean;
  submit:(command:Extract<LocalCommand,{action:'review_update'}>)=>void;
}) {
  const previous = planProgress(claim.updates);
  const options = planActions(claim.updates);
  const resume = previous && ['DRAFT','CORRECT','MATCH'].includes(previous) && options.includes('DRAFT');
  const [choice, select] = useState<PlanStep | ''>(options.length === 1 ? 'REQUEST' : resume ? 'DRAFT' : '');
  const [checked, confirm] = useState(false);
  const empty = {plan:'',section:'',version:'',kind:'',start:'',end:''};
  const [fields, setFields] = useState(empty);
  const [reason, setReason] = useState<keyof typeof planReasons | ''>('');
  const history = [...claim.updates].reverse();
  const prior = history.find(u=>u.plan_record?.reference)?.plan_record?.reference;
  const saved = latestPlan(claim.updates)?.plan_record;
  const lookup = useClaimPlan(claim.id, claim.version);
  const row = !lookup.isError && lookup.data?.revision === claim.version ? lookup.data : undefined;
  const match = row?.status === 'Matched' && row.request && row.reference ? row : undefined;
  const picking = choice === 'MATCH';
  const clarifying = choice === 'CLARIFY';
  const withdrawing = choice === 'CANCEL';
  const reasons = clarifying ? clarificationReasons : withdrawing ? withdrawalReasons : undefined;
  const choose = (next: PlanStep | '') => {
    select(next);
    confirm(false);
    setReason('');
    setFields(next === 'CORRECT' ? prior ?? match?.reference ?? empty : empty);
  };
  const lines = claim.submission?.lines ?? [];
  const comparing = options.includes('VERIFY');
  const requesting = choice === 'REQUEST';
  const entering = ['DRAFT','CORRECT','MATCH'].includes(choice);
  const reference = comparing ? latestPlan(claim.updates)?.plan_record?.reference
    : picking ? match?.reference : PlanReference.safeParse(fields).data;
  const applies = reference && planReferenceApplies(reference,lines);
  const original = prior ?? match?.reference;
  const unchanged = choice === 'CORRECT' && !!original && !!reference &&
    planSummary(original) === planSummary(reference);
  const eligible = choice && (!reasons || !!reason) && !unchanged && (!picking || !lookup.isFetching) &&
    (!(entering || choice === 'VERIFY') || applies);
  const change = (field:keyof typeof fields,value:string) => {
    setFields({...fields,[field]:value.toUpperCase()});
    confirm(false);
  };
  return <section className="zero-decision plan-check" aria-label="Plan rule review">
    <div className="zero-heading">
      {requesting && <ClaimPlan id={claim.id} revision={claim.version} />}
      <small>{claim.escalated ? 'Benefits' : 'Claims Review'} · Plan evidence</small>
      <h3>{comparing ? '3 · Verify the rule' : requesting
        ? '1 · Request the governing rule' : '2 · Record the response'}</h3>
      {requesting ? <p>Ask the plan administrator for the written provision, version and effective dates outside the platform.</p>
        : <p>Service {lines[0]?.code} · {lines[0]?.serviceDate}</p>}
    </div>
    {previous === 'CLARIFY' && !choice && <div className="zero-finding" role="status">
      <strong>Awaiting clarification</strong>
      <span>{saved?.reason && planReasons[saved.reason]}</span>
      <small>Record the reply when it arrives. Payment stays on hold.</small>
    </div>}
    {resume && <p>The earlier entry has no dated rule. Use the written response already received.</p>}
    {comparing && (reference ? <div className="zero-finding">
      <strong>{previous && labels[previous]}</strong>
      <span>{planSummary(reference)}</span>
      <p>{ruleTypes[reference.kind][1]}</p>
    </div> : <p>Earlier entries lack a dated source. Return for clarification to enter the reference.</p>)}
    {!requesting && <label>{comparing ? 'Verification outcome' : 'External response'}
      <select disabled={disabled} value={choice} onChange={e => {
        choose(e.target.value as PlanStep | '');
      }}>
        <option value="">Choose an outcome</option>
        {options.map(step => <option key={step} value={step} disabled={step==='VERIFY' && !applies}>
          {labels[step]}
        </option>)}
      </select>
    </label>}
    {picking && <div className="zero-finding" aria-live="polite">
      <strong>Link a plan rule</strong>
      {lookup.isFetching ? <p>Checking enrollment and effective dates…</p> :
        !row ? <p role="alert">Lookup unavailable. Refresh the claim to check again.</p> :
        match?.reference ? <>
          <span>{match.group} · {match.service} · {match.date}</span>
          <span>{planSummary(match.reference)}</span>
          <small>Plan manager revision {match.version} · Compare with the written response before linking.</small>
        </> : <>
          <p>{row.status} · No eligible rule for this service and date.</p>
          <small>Only a published comparison for the enrolled group, plan and service can be linked. Record a written provision separately or ask for clarification.</small>
          <button type="button" className="claim-button" disabled={disabled} onClick={()=>choose('DRAFT')}>Enter written provision</button>
          <button type="button" className="claim-button" disabled={disabled} onClick={()=>choose('CLARIFY')}>Prepare clarification</button>
        </>}
    </div>}
    {reasons && <div className="zero-finding">
      <strong>{clarifying ? 'Prepare clarification request' : 'Withdraw this plan request'}</strong>
      <label>{clarifying ? 'What needs clarification?' : 'Reason for withdrawal'}
        <select disabled={disabled} value={reason} onChange={e=>{
          setReason(PlanReason.parse(e.target.value)); confirm(false);
        }}>
          <option value="" disabled>Choose a reason</option>
          {Object.keys(reasons).map(key=><option key={key} value={key}>{reasonTitles[PlanReason.parse(key)]}</option>)}
        </select>
      </label>
      {clarifying ? <>
        {reason && <label>Request for the plan administrator
          <textarea readOnly rows={5} value={'Service '+lines[0]?.code+' on '+lines[0]?.serviceDate+'. '+planReasons[reason]+' Please respond in writing.'}/>
        </label>}
        <small>Send this through the approved external channel, then record the request here. No message is sent automatically.</small>
      </> : <p>The request will close. The claim stays on hold with {claim.escalated ? 'Benefits' : 'Claims Review'}. Prior responses remain in history.</p>}
    </div>}
    {entering && !picking && <div className="zero-finding">
      <strong>{choice === 'CORRECT' ? 'Correct the written provision' : 'Add a written provision'}</strong>
      {choice === 'CORRECT' && (original ? <span>Previous · {planSummary(original)}</span> :
        <small>No earlier reference on file. Enter the corrected details from the written reply.</small>)}
      {unchanged && <small>Change the incorrect field before confirming.</small>}
      <label>Rule type
        <select disabled={disabled} value={fields.kind} onChange={e=>change('kind',e.target.value)}>
          <option value="">Choose a provision</option>
          {Object.entries(ruleTypes).map(([key,[label]])=><option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <small>Use synthetic document IDs only. Enter up to 20 letters, numbers, dots or hyphens per ID.</small>
      {(['plan','section','version','start','end'] as const).map(field=><label key={field}>
        {({plan:'Plan ID',section:'Section',version:'Document version',start:'Effective from',end:'Through'})[field]}
        <input disabled={disabled} type={field==='start'||field==='end'?'date':'text'} maxLength={20}
          value={fields[field]} onChange={e=>change(field,e.target.value)} />
      </label>)}
      {Object.values(fields).every(Boolean) && !applies && <small role="alert">
        {reference ? 'The rule must cover the single submitted service date. Seek clarification.' :
          'Check the dates and IDs. Start each ID with a letter or number.'}
      </small>}
    </div>}
    {choice && (!picking || match) && <>
      <details><summary>Preview audit note</summary><p>{planNotes[choice]}</p>
        {reason && <p>{planReasons[reason]}</p>}
        {reference && entering && <p>{planSummary(reference)}</p>}
      </details>
      <label className="zero-confirm">
        <input type="checkbox" disabled={disabled || !eligible} checked={checked}
          onChange={e => confirm(e.target.checked)} />
        <span>{requesting ? 'I made this request outside the platform.' :
          clarifying ? 'I sent this clarification request outside the platform.' :
          withdrawing ? 'I confirm withdrawal and understand that the payment stays held.' :
          choice==='VERIFY' ? 'I verified the provision and service date against the written response.' :
          'I checked the source and confirm this entry.'}</span>
      </label>
      <button className="run-button" disabled={disabled || !checked || !eligible}
        onClick={() => submit({id:claim.id, version:claim.version, action:'review_update',
          operation:claim.owner ? 'NOTE' : 'ASSIGN', owner:claim.escalated ? 'BENEFITS' : 'REVIEWER',
          planCheck:{step:choice, confirmed:true, ...(entering && {reference}),
            ...(picking && {ruleId:match?.request}), ...(reason && {reason})}, note:planNote(choice)})}>{clarifying ? 'Record clarification request' : withdrawing ? 'Confirm withdrawal' : labels[choice]}</button>
    </>}
    <small>Claim history only. No shared rule, payment or 835 changes.</small>
  </section>;
}
