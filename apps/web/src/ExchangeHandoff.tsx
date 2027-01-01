import { referralSteps, rejectionSteps, type ExchangeReferral, type LocalCommand } from '@rez-claims/contracts';
import { useState } from 'react';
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

export function ExchangeHandoff({claim,review,control,draft,missingOriginal}:{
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
  const external=rejection && steps.includes('REQUESTED') && !missingOriginal;
  const routes=steps.filter(next=>(next!=='DUPLICATE_CONFIRMED'||claim.duplicateOf) &&
    (!missingOriginal || next!=='REQUESTED'));
  return <article aria-label="Evidence handoff">
    <h3>{current ? referralStatus[current.stage] : rejection ? 'Next step' : 'If the evidence cannot be verified'}</h3>
    {rejection && !closing && <p>{external
      ? 'Ask FinThrive for a corrected file. If the original records are unclear, escalate to Operations first.'
      : 'The original stays rejected. Validate any correction as a separate submission linked to this receipt.'}</p>}
    {current && <small>Recorded {new Date(current.at).toLocaleString()}{current.reference && ' · '+current.reference}</small>}
    {control.failed && <p role="alert">Handoff could not be confirmed. Refresh and check the audit trail before retrying.</p>}
    {external && !routing ?
      <button type="button" className="claim-button primary" disabled={control.pending}
        onClick={()=>setRouting(true)}>Escalate</button> :
      <>
      {external && <label>What did you verify?
        <select disabled={control.pending} value={stage??''}
          onChange={e=>{choose(steps.find(s=>s===e.target.value));setReference('')}}>
          <option value="">Choose a finding</option>
          <option value="REQUESTED">Correction needed · FinThrive</option>
          <option value="OPERATIONS">Records unclear · Operations</option>
        </select>
      </label>}
      {external && stage==='REQUESTED' && draft}
      {external && !stage ? <button className="claim-button" type="button" onClick={()=>setRouting(false)}>Cancel</button> :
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
        onClick={()=>{choose(undefined);setReference('');setCompared(false);setRouting(false)}}>Cancel</button>
    </>}
    </>}
  </article>;
}
