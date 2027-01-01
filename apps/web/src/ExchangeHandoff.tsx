import { referralSteps, rejectionSteps, type ExchangeReferral, type LocalCommand } from '@rez-claims/contracts';
import { useState } from 'react';
import { referralStatus, type exchangeReview } from './claimTasks.js';

export type Handoff = {
  submit:(command:Extract<LocalCommand,{action:'refer_exchange'}>)=>void;
  pending:boolean;
  failed:boolean;
};
const actions = {
  AUDIT_ADMIN:'Refer to audit administrator',
  OPERATIONS:'Flag for Operations', LEAD:'Escalate to Operations lead',
  INTEGRATION:'Route to Integration', REQUESTED:'Record external request', RECEIVED:'Record response',
};
const descriptions = {
  AUDIT_ADMIN:'The audit administrator must validate the signed records before recovery.',
  OPERATIONS:'Operations will check the original records. This keeps the hold in place.',
  LEAD:'The Operations lead must investigate the unresolved evidence. The hold stays in place.',
  INTEGRATION:'Integration will verify the exchange and decide whether to contact FinThrive. Nothing is sent.',
  REQUESTED:'Only record a request already sent through an approved channel. This action sends nothing.',
  RECEIVED:'Record the reference for the reply received through an approved channel. The reply still needs verification.',
};

export function ExchangeHandoff({claim,review,control}:{
  claim:{id:string;receipt:string;version:number;reasons:readonly string[]};
  review:NonNullable<ReturnType<typeof exchangeReview>>;
  control:Handoff;
}) {
  const {current,document,issue}=review;
  const [stage,choose]=useState<ExchangeReferral['stage']>();
  const [reference,setReference]=useState('');
  const needsReference=stage==='REQUESTED'||stage==='RECEIVED';
  const steps=issue==='REJECTION' ? rejectionSteps(claim.reasons,current?.stage) : referralSteps(current?.stage);
  return <article aria-label="Evidence handoff">
    <h3>{current ? referralStatus[current.stage] : issue==='REJECTION' ? 'Track follow-up' : 'If the evidence cannot be verified'}</h3>
    {issue==='REJECTION' && <p>The original stays rejected. Validate any correction as a separate submission linked to this receipt.</p>}
    {current && <small>Recorded {new Date(current.at).toLocaleString()}{current.reference && ' · '+current.reference}</small>}
    {control.failed && <p role="alert">Handoff could not be confirmed. Refresh and check the audit trail before retrying.</p>}
    {!stage ? steps.map(next=>
      <button type="button" key={next} className="claim-button" disabled={control.pending}
        onClick={()=>choose(next)}>{actions[next]}</button>) : <>
      <p>{descriptions[stage]}</p>
      {needsReference && <label>Secure correspondence reference
        <input value={reference} maxLength={32} disabled={control.pending}
          onChange={e=>setReference(e.target.value.toUpperCase())}/>
        <small>Use 3–32 letters, numbers, periods or hyphens. No patient or bank details.</small>
      </label>}
      <button type="button" className="claim-button primary"
        disabled={control.pending || needsReference && !/^[A-Z0-9][A-Z0-9.-]{2,31}$/.test(reference)}
        onClick={()=>control.submit({action:'refer_exchange', id:claim.id,receipt:claim.receipt,
          version:claim.version,stage,issue,document,previous:current?.audit??null,
          ...(needsReference ? {reference}:{}),confirmed:true})}>
        {control.pending ? 'Recording…' : 'Confirm handoff'}
      </button>
      <button type="button" className="claim-button" disabled={control.pending}
        onClick={()=>{choose(undefined);setReference('')}}>Cancel</button>
    </>}
  </article>;
}
