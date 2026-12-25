import { ClaimPlan, ProvisionConflict, PendingProvision, useClaimPlan } from './PlanManager.js';
import { decisions } from './decisionLibrary.js';
import { useState } from 'react';
import {
  previousPlanReference, WrittenReply, writtenSummary, clarificationRequest, clarificationReasons, withdrawalReasons, planReasons, PlanReason, planActions, latestPlan, planNote, planNotes, planProgress, PlanReference, planReferenceApplies,
  canRecordPolicyAbsence, PolicyAbsence, planResponseTask, ruleTypes, planSummary, type LocalCommand, type LocalRuns, type PlanStep,
} from '@rez-claims/contracts';

type Claim = LocalRuns[number]['claims'][number];
const labels: Record<PlanStep,string> = {
  REQUEST:'Record external request',
  CLARIFY:'Request clarification',
  NO_RULE:'Record no governing rule',
  MATCH:'Link the existing rule',
  DRAFT:'Add missing rule',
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
    <ClaimPlan id={claim.id} revision={claim.version} recorded={rule} />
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
  const [submission, setSubmission] = useState('');
  const [authority,setAuthority]=useState('');
  const [source,setSource]=useState('');
  const [received,setReceived]=useState('');
  const [confirmation, confirm] = useState<string | false>(false);
  const empty = {plan:'',section:'',version:'',kind:'',start:'',end:''};
  const [fields, setFields] = useState(empty);
  const handling = Object.entries(ruleTypes).find(([kind]) => kind === fields.kind)?.[1];
  const [reason, setReason] = useState<keyof typeof planReasons | ''>('');
  const prior = previousPlanReference(claim.updates);
  const saved = latestPlan(claim.updates)?.plan_record;
  const lookup = useClaimPlan(claim.id, claim.version);
  const row = !lookup.isError && lookup.data?.claim === claim.id && lookup.data.revision === claim.version ? lookup.data : undefined;
  const match = row?.status === 'Matched' && row.request && row.reference ? row : undefined;
  const proposal = row?.group && row.draftBase !== undefined
    ? {group:row.group,base:row.draftBase,...(row.candidate && {target:row.candidate})} : undefined;
  const submitLabel = proposal?.target ? 'Verify and link pending rule' : 'Verify and submit rule';
  const picking = choice === 'MATCH';
  const clarifying = choice === 'CLARIFY';
  const withdrawing = choice === 'CANCEL';
  const reasons = clarifying ? clarificationReasons : withdrawing ? withdrawalReasons : undefined;
  const choose = (next: PlanStep | '') => {
    select(next);
    setAuthority('');
    setSource('');
    setReceived('');
    setSubmission('');
    confirm(false);
    setReason('');
    setFields(next === 'CORRECT' ? prior ?? match?.reference ?? empty :
      next === 'DRAFT' ? {...empty,plan:row?.plan ?? ''} : empty);
  };
  const lines = claim.submission?.lines ?? [];
  const line=lines[0];
  const status = row?.service===line?.code && row?.date===line?.serviceDate && row &&
    (row.status!=='Matched' || match) && decisions.keys.includes('lookup/'+row.status) ? row.status : 'Unavailable';
  const task=planResponseTask(status);
  const card=decisions.instruction('lookup/'+status);
  const noRule=choice==='NO_RULE';
  const canRecordAbsence=canRecordPolicyAbsence(status);
  const absence=noRule && canRecordAbsence && row && !lookup.isFetching && received<=row.asOf.slice(0,10)
    ? PolicyAbsence.required().safeParse({authority,source,received,service:line?.code,serviceDate:line?.serviceDate}).data : undefined;
  const comparing = options.includes('VERIFY');
  const requesting = choice === 'REQUEST';
  const entering = ['DRAFT','CORRECT','MATCH'].includes(choice);
  const written = entering && received <= new Date().toISOString().slice(0,10)
    ? WrittenReply.safeParse({authority,source,received}).data : undefined;
  const reference = comparing ? latestPlan(claim.updates)?.plan_record?.reference
    : picking ? match?.reference : PlanReference.safeParse(fields).data;
  const applies = reference && planReferenceApplies(reference,lines);
  const linked = comparing && previous === 'MATCH';
  const currentLink = !linked || (status === 'Matched' && !lookup.isFetching && !!match?.reference &&
    !!saved?.ruleId && saved.ruleId === match.request && !!reference &&
    planSummary(match.reference) === planSummary(reference));
  // A lookup may change without a claim revision or an input event.
  const confirmationKey = JSON.stringify([
    claim.id, claim.version, choice, submission, reason, reference, written, absence,
    picking || linked ? match?.request : undefined,
    noRule ? status : undefined,
  ]);
  const original = prior ?? match?.reference;
  const alreadyPublished = !picking && !linked && !!reference && !!match?.reference &&
    planSummary(match.reference) === planSummary(reference);
  const unchanged = choice === 'CORRECT' && !!original && !!reference &&
    planSummary(original) === planSummary(reference);
  const eligible = choice && (!entering || written) && (choice !== 'VERIFY' || (saved?.written && currentLink)) && (!noRule || !!absence) && (!submission || (!!proposal && !lookup.isFetching &&
    submission === JSON.stringify(proposal))) && (!reasons || !!reason) && !unchanged && (!alreadyPublished || choice === 'REJECT') && (!picking || (status === 'Matched' && !lookup.isFetching)) &&
    (!(entering || choice === 'VERIFY') || applies);
  const checked = !!eligible && confirmation === confirmationKey;
  const change = (field:keyof typeof fields,value:string) => {
    setFields({...fields,[field]:value.toUpperCase()});
    confirm(false);
  };
  return <section className="zero-decision plan-check" aria-label="Plan rule review">
    <div className="zero-heading">
      {!requesting && row && !lookup.isFetching && status === 'Conflicting provisions' &&
        <ProvisionConflict row={row} />}
      {requesting && <ClaimPlan id={claim.id} revision={claim.version} />}
      <small>{claim.escalated ? 'Benefits' : 'Claims Review'} · Plan evidence</small>
      <h3>{comparing ? '3 · Verify the rule' : requesting
        ? '1 · Request the governing rule' : '2 · Record the response'}</h3>
      {requesting ? <p>Ask the plan administrator for the written provision, version and effective dates outside the platform.</p>
        : <p>Service {lines[0]?.code} · {lines[0]?.serviceDate}</p>}
    </div>
    {comparing && alreadyPublished && <p role="status">
      This provision is now published. Return for clarification, then link the existing rule.
    </p>}
    {previous === 'CLARIFY' && !choice && <div className="zero-finding" role="status">
      <strong>Awaiting clarification</strong>
      <span>{saved?.clarification?.text ?? (saved?.reason && planReasons[saved.reason])}</span>
      <small>Record the reply when it arrives. Payment stays on hold.</small>
    </div>}
    {!choice && !comparing && previous!=='CLARIFY' && <div className="zero-finding" aria-live="polite">
      {lookup.isFetching ? <span>Checking dated plan evidence…</span> : <>
        <strong>{status==='Unavailable'?'Plan lookup unavailable':status}</strong>
        <span>{match?.reference && status==='Matched' ? planSummary(match.reference) : card.missing}</span>
        {task.step==='DRAFT' && <small>Only enter a provision supported by a written response. A missing entry alone cannot establish policy.</small>}
        <button type="button" className="claim-button" disabled={disabled} onClick={()=>{
          if(task.step==='REFRESH'){void lookup.refetch();return;}
          choose(task.step);
          if(task.step==='CLARIFY')setReason(task.reason);
        }}>{task.label}</button>
      </>}
    </div>}
    {resume && <p>The earlier entry has no dated rule. Use the written response already received.</p>}
    {comparing && (reference ? <div className="zero-finding">
      <strong>{previous === 'DRAFT' ? 'Draft rule' : previous === 'CORRECT' ? 'Corrected rule' : 'Existing rule'}</strong>
      <span>{planSummary(reference)}</span>
      <p>{ruleTypes[reference.kind][1]}</p>
      {saved?.written ? <small>{writtenSummary(saved.written)}</small> :
        <small role="alert">This earlier entry has no dated response. Return for clarification to record the source.</small>}
      {linked && !currentLink && (lookup.isFetching ? <small>Checking the linked revision…</small> :
        <div role="alert">
          <strong>{!row ? 'Plan lookup unavailable' : 'Linked rule no longer matches'}</strong>
          {match?.reference && <p>Current revision {match.version} · {planSummary(match.reference)}</p>}
          {row && !match && <p>{row.status}</p>}
          <p>Keep payment on hold. Check the current rule or return for clarification to record a new response.</p>
          <button type="button" className="claim-button" disabled={disabled}
            onClick={()=>{confirm(false);void lookup.refetch();}}>Recheck linked rule</button>
        </div>)}
      {saved?.written && previous !== 'MATCH' && (row?.pending ?
        <PendingProvision pending={row.pending} recorded={reference} /> : proposal ? <>
        <strong>Plan Manager · {row?.group} · {row?.plan}</strong>
        <span>Submit this service rule for independent Admin review, or limit verification to this claim.</span>
      </> : <small>{lookup.isLoading ? 'Checking dated enrollment…' : !row ? 'Shared rule lookup unavailable. Refresh before submitting a plan change.' :
        row.status === 'Group conflict' ? 'Benefits must reconcile the submitted group with enrollment before linking a shared rule.' :
        !row.group ? row.status + '. Ask an internal Admin to confirm dated coverage in Operations → Employers. Only this claim can use the finding until enrollment is resolved.' :
        row.plan !== reference.plan ? 'The response differs from enrollment. Return for clarification before submitting a shared rule.' :
        'Check existing versions, dates and pending requests in Plan Manager before adding a shared rule.'}</small>)}

    </div> : <p>Earlier entries lack a dated source. Return for clarification to enter the reference.</p>)}
    {!requesting && <label>{comparing ? 'Verification outcome' : 'External response'}
      <select disabled={disabled} value={submission ? 'SUBMIT' : choice} onChange={e => {
        if (e.target.value === 'SUBMIT' && proposal) {
          choose('VERIFY');
          setSubmission(JSON.stringify(proposal));
        } else choose(e.target.value as PlanStep | '');
      }}>
        <option value="">Choose an outcome</option>
        {comparing && saved?.written && proposal && <option value="SUBMIT">{submitLabel}</option>}
        {options.map(step => <option key={step} value={step} disabled={(step==='VERIFY' && (alreadyPublished || !applies || !saved?.written || !currentLink)) || (step==='NO_RULE' && !canRecordAbsence)}>
          {step === 'VERIFY' && previous !== 'MATCH' ? 'Verify for this claim only' : labels[step]}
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
    {(noRule || (entering && (!picking || match))) && <div className="zero-finding">
      <strong>{noRule ? 'Written confirmation required' : 'Written response'}</strong>
      {noRule && <p>The administrator must confirm that no rule applies to this service and date. A missing reply is insufficient.</p>}
      <small>Use synthetic IDs beginning with SYN- for the authority and reference.</small>
      <label>Responding authority
        <input disabled={disabled} maxLength={20} placeholder="SYN-PLAN" value={authority}
          onChange={e=>{setAuthority(e.target.value.toUpperCase());confirm(false);}}/>
      </label>
      <label>Response reference
        <input disabled={disabled} maxLength={20} placeholder="SYN-LETTER" value={source}
          onChange={e=>{setSource(e.target.value.toUpperCase());confirm(false);}}/>
      </label>
      <label>Received on
        <input disabled={disabled} type="date" value={received} max={noRule ? row?.asOf.slice(0,10) : new Date().toISOString().slice(0,10)}
          onChange={e=>{setReceived(e.target.value);confirm(false);}}/>
      </label>
      {authority && source && received && !written && !absence && <small role="alert">Check both IDs and the received date.</small>}
    </div>}
    {noRule && <>
      {!canRecordAbsence && <p role="alert">Review the current plan evidence before recording this finding.</p>}
      <small>Payment stays held for manual policy review. No rule will be created.</small>
    </>}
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
        {reason && line?.code && Object.hasOwn(clarificationReasons,reason) && <label>Request for the plan administrator
          <textarea readOnly rows={5} value={clarificationRequest(line,reason).text}/>
        </label>}
        <small>Send this through the approved external channel, then record the request here. No message is sent automatically.</small>
      </> : <p>The request will close. The claim stays on hold with {claim.escalated ? 'Benefits' : 'Claims Review'}. Prior responses remain in history.</p>}
    </div>}
    {entering && !picking && <div className="zero-finding">
      <strong>{choice === 'CORRECT' ? 'Correct the written provision' : 'Draft a service rule'}</strong>
      {choice === 'CORRECT' && (original ? <span>Previous · {planSummary(original)}</span> :
        <small>No earlier reference on file. Enter the corrected details from the written reply.</small>)}
      {alreadyPublished && <div role="status">
        <strong>Existing rule · v{match.version}</strong>
        <p>This provision already matches the published comparison for the service date.</p>
        <button type="button" className="claim-button" disabled={disabled || lookup.isFetching}
          onClick={()=>{select('MATCH');confirm(false);setSubmission('');}}>Review existing rule</button>
      </div>}
      {unchanged && !alreadyPublished && <small>Change the incorrect field before confirming.</small>}
      <label>Rule type
        <select disabled={disabled} value={fields.kind} onChange={e=>change('kind',e.target.value)}>
          <option value="">Choose a provision</option>
          {Object.entries(ruleTypes).map(([key,[label]])=><option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      {handling && <div role="status">
        <strong>How to handle {lines[0]?.code}</strong>
        <p>{handling[1]}</p>
        <small>Claims Review collects the evidence. Payment stays held until a separate decision.</small>
      </div>}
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
    {submission && submission !== JSON.stringify(proposal) && <p role="alert">The plan changed. Choose a new outcome before confirming.</p>}
    {choice && (!alreadyPublished || choice === 'REJECT') && (!picking || match) && (choice !== 'VERIFY' || currentLink) && <>
      <details><summary>Preview audit note</summary><p>{planNotes[choice]}</p>
        {reason && <p>{planReasons[reason]}</p>}
        {written && <p>{writtenSummary(written)}</p>}
        {reference && entering && <p>{planSummary(reference)}</p>}
      </details>
      <label className="zero-confirm">
        <input type="checkbox" disabled={disabled || !eligible} checked={checked}
          onChange={e => confirm(e.target.checked ? confirmationKey : false)} />
        <span>{requesting ? 'I made this request outside the platform.' :
          noRule ? 'I verified the written confirmation for this service and date.' :
          clarifying ? 'I sent this clarification request outside the platform.' :
          withdrawing ? 'I confirm withdrawal and understand that the payment stays held.' :
          submission ? 'I verified the written rule, service date and employer plan for independent review.' :
          choice==='VERIFY' ? 'I verified the provision and service date against the written response.' :
          'I checked the source and confirm this entry.'}</span>
      </label>
      <button className="run-button" disabled={disabled || !checked || !eligible}
        onClick={() => submit({id:claim.id, version:claim.version, action:'review_update',
          operation:claim.owner ? 'NOTE' : 'ASSIGN', owner:claim.escalated ? 'BENEFITS' : 'REVIEWER',
          planCheck:{step:choice, confirmed:true, ...(written && {written}), ...(absence && {absence}), ...(submission && proposal && {submitRule:proposal}), ...(entering && {reference}),
            ...(picking && {ruleId:match?.request}), ...(reason && {reason})}, note:planNote(choice)})}>{clarifying ? 'Record clarification request' : withdrawing ? 'Confirm withdrawal' :
              submission ? submitLabel : choice === 'DRAFT' ? 'Save rule draft' :
              choice === 'VERIFY' && previous !== 'MATCH' ? 'Use rule for this claim' : labels[choice]}</button>
    </>}
    <small> {alreadyPublished && choice !== 'REJECT' ? 'Review the published provision before confirming. Payment stays held.' : submission ? 'This saves the verified finding and links a Plan Manager request. Admin approval is required before comparison.' :
      choice === 'VERIFY' && previous !== 'MATCH' ? 'Claims Review will use this rule to request evidence. No shared version will be created.' :
      choice === 'DRAFT' ? 'Next, verify the rule and choose its scope. Saving a draft does not publish it.' :
      'Claim history only. No payment or 835 changes.'}</small>
  </section>;
}
