import { referralSteps, rejectionSteps, type ExchangeReferral, type LocalCommand } from '@rez-claims/contracts';
import { useWorkspaceEvidence } from './commandAccess.js';
import { useEffect, useState } from 'react';
import { referralStatus, type exchangeReview } from './claimTasks.js';

export type Handoff = {
  submit:(command:Extract<LocalCommand,{action:'refer_exchange'}>)=>void;
  pending:boolean;
  failed:boolean;
};
const actions = {
  DUPLICATE_CONFIRMED:'Confirm exact duplicate',
  AUDIT_ADMIN:'Refer to audit administrator',
  OPERATIONS:'Flag for Operations', LEAD:'Escalate to Operations lead',
  INTEGRATION:'Route to Integration', REQUESTED:'Record external request', RECEIVED:'Record response',
};
const descriptions = {
  DUPLICATE_CONFIRMED:'Confirm only after comparing both submissions. The duplicate stays rejected and no payment is created.',
  AUDIT_ADMIN:'The audit administrator must validate the signed records before recovery.',
  OPERATIONS:'Operations will check the original records. This keeps the hold in place.',
  LEAD:'The Operations lead must investigate the unresolved evidence. The hold stays in place.',
  INTEGRATION:'Integration will verify the exchange and decide whether to contact FinThrive. Nothing is sent.',
  REQUESTED:'Only record a request already sent through an approved channel. This action sends nothing.',
  RECEIVED:'Record the reference for the reply received through an approved channel. The reply still needs verification.',
};

export function ExchangeHandoff({claim,review,control,draft,missingOriginal,analysis}:{
  analysis:{batch:string;role:string}|undefined;
  missingOriginal:boolean;
  draft?:React.ReactNode;
  claim:{id:string;receipt:string;version:number;duplicateOf?:string|undefined;reasons:readonly string[]};
  review:NonNullable<ReturnType<typeof exchangeReview>>;
  control:Handoff;
}) {
  const {current,document,issue}=review;
  const [stage,choose]=useState<ExchangeReferral['stage']>();
  const [reference,setReference]=useState('');
  const [compared,setCompared]=useState(false);
  const closing=stage==='DUPLICATE_CONFIRMED';
  const needsReference=stage==='REQUESTED'||stage==='RECEIVED';
  const steps=issue==='REJECTION' ? rejectionSteps(claim.reasons,current?.stage) : referralSteps(current?.stage);
  const rejection=issue==='REJECTION';
  const [routing,setRouting]=useState(false);
  const external=rejection && steps.includes('REQUESTED');
  const {read}=useWorkspaceEvidence();
  const [mode,setMode]=useState<'idle'|'checking'|'manual'|'suggested'|'unavailable'|'changed'>('idle');
  const batch=analysis?.batch;
  const previous=current?.audit??null;
  useEffect(()=>{
    if (mode!=='checking' || !batch) return;
    const abort=new AbortController();
    const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(23000)]);
    const params=new URLSearchParams({batch,claim:claim.id,version:String(claim.version)});
    void (async()=>{
      try {
        const response=await read('/api/escalation-analysis?'+params,{signal,cache:'no-store',headers:{'x-synthetic-run':'1'}});
        if (abort.signal.aborted) return;
        if ([401,409].includes(response.status)) return setMode('changed');
        if (!response.ok) throw Error();
        const result=await response.json();
        if (abort.signal.aborted) return;
        if (result.receipt!==claim.receipt || result.previous!==previous) return setMode('changed');
        if (result.destination==='OPERATIONS') choose('OPERATIONS');
        else if (result.destination==='FINTHRIVE' && !missingOriginal) choose('REQUESTED');
        else throw Error();
        setMode('suggested');
      } catch { if (!abort.signal.aborted) setMode('unavailable'); }
    })();
    return ()=>abort.abort();
  },[mode,batch,claim.id,claim.version,claim.receipt,previous,missingOriginal,read]);
  function reset(){
    choose(undefined);setReference('');setCompared(false);setRouting(false);setMode('idle');
  }
  const routes=steps.filter(next=>(next!=='DUPLICATE_CONFIRMED'||claim.duplicateOf) &&
    (!missingOriginal || next!=='REQUESTED'));
  return <article aria-label="Evidence handoff">
    <h3>{current ? referralStatus[current.stage] : rejection ? 'Next step' : 'If the evidence cannot be verified'}</h3>
    {rejection && !closing && !routing && <p>{external && !missingOriginal
      ? batch ? 'Escalate to check the records and prepare the next step.' : 'Choose a route after checking the original records.'
      : 'The original stays rejected. Validate any correction as a separate submission linked to this receipt.'}</p>}
    {current && <small>Recorded {new Date(current.at).toLocaleString()}{current.reference && ' · '+current.reference}</small>}
    {control.failed && <p role="alert">Handoff could not be confirmed. Refresh and check the audit trail before retrying.</p>}
    {external && !routing ?
      <button type="button" className="claim-button primary" disabled={control.pending}
        onClick={()=>{setRouting(true);setMode(batch?'checking':'manual')}}>Escalate</button> :
      external && mode==='checking' ? <>
        <p role="status">Checking the envelope and acknowledgment with AI…</p>
        <button type="button" className="claim-button" onClick={()=>setMode('manual')}>Choose manually</button>
      </> : external && mode==='changed' ? <p role="alert">Records or access changed. Refresh the claim before escalating.</p> :
      <>
      {external && mode==='unavailable' && <p role="status">AI review unavailable. Choose the route using the evidence above.</p>}
      {external && mode==='suggested' && <>
        <strong>AI recommendation · {stage==='REQUESTED'?'FinThrive':'Operations'}</strong>
        <p>{stage==='OPERATIONS'
          ? 'The original files or rejection response could not be verified. Operations should check the records first.'
          : claim.reasons.includes('REUSED_CONTROL')
            ? 'The two files share a control number and a TA1 was issued. Request a new control number for the rejected file.'
            : 'The interchange header failed validation and a TA1 was issued. Request a corrected header.'}</p>
        {!missingOriginal && <button className="claim-button" type="button" disabled={control.pending}
          onClick={()=>{choose(undefined);setReference('');setMode('manual')}}>Change route</button>}
      </>}
      {external && mode!=='suggested' && <label>What did you verify?
        <select disabled={control.pending} value={stage??''}
          onChange={e=>{choose(steps.find(s=>s===e.target.value));setReference('')}}>
          <option value="">Choose a finding</option>
          {!missingOriginal && <option value="REQUESTED">Correction needed · FinThrive</option>}
          <option value="OPERATIONS">Records unclear · Operations</option>
        </select>
      </label>}
      {external && stage==='REQUESTED' && draft}
      {external && !stage ? <button className="claim-button" type="button" onClick={reset}>Cancel</button> :
      !stage ? routes.map(next=>
      <button type="button" key={next} className="claim-button" disabled={control.pending}
        onClick={()=>choose(next)}>{missingOriginal && next==='OPERATIONS' ? 'Escalate to Operations' : actions[next]}</button>) : <>
      <p>{descriptions[stage]}</p>
      {closing && <label className="encounter-check">
        <input type="checkbox" checked={compared} disabled={control.pending} onChange={e=>setCompared(e.target.checked)}/>
        <span>I compared the patient, provider, services and claim reference with claim {claim.duplicateOf?.slice(0,8).toUpperCase()}.</span>
      </label>}
      {needsReference && <label>Secure correspondence reference
        <input value={reference} maxLength={32} disabled={control.pending}
          onChange={e=>setReference(e.target.value.toUpperCase())}/>
        <small>Use 3–32 letters, numbers, periods or hyphens. No patient or bank details.</small>
      </label>}
      <button type="button" className="claim-button primary"
        disabled={control.pending || (closing && !compared) || needsReference && !/^[A-Z0-9][A-Z0-9.-]{2,31}$/.test(reference)}
        onClick={()=>control.submit({action:'refer_exchange', id:claim.id,receipt:claim.receipt,
          version:claim.version,stage,issue,document,previous:current?.audit??null,
          ...(closing ? {priorClaim:claim.duplicateOf}:{}),...(needsReference ? {reference}:{}),confirmed:true})}>
        {control.pending ? 'Recording…' : closing ? 'Close duplicate review' : external ? stage==='REQUESTED' ? 'Record sent request' : 'Send to Operations' : 'Confirm handoff'}
      </button>
      <button type="button" className="claim-button" disabled={control.pending}
        onClick={reset}>Cancel</button>
    </>}
    </>}
  </article>;
}
