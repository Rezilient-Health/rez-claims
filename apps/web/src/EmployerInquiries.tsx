import {useState} from 'react';
import type {ScheduleCommand,ScheduleInbox,Operator} from '@rez-claims/contracts';
import {teamNames} from './claimTasks.js';
import './inquiry.css';

type Inquiry=NonNullable<ScheduleInbox['inquiries']>[number];
type Command=Extract<ScheduleCommand,{action:'EMPLOYER_INQUIRY'}>;
type Kind=Command['request']['kind'];
const reasons={STATUS:'Status request',DELAY:'Processing delay',CORRECTION:'Correction follow-up'};
const labels={OPEN:'Prioritize claim',FOLLOW_UP:'Record callback',LEAD:'Flag for Operations lead',CLOSE:'Close inquiry'};
const history={OPEN:'Opened',FOLLOW_UP:'Callback recorded',LEAD:'Flagged for lead',CLOSE:'Closed'};

const target=(i:Inquiry)=>i.intake?
  (i.intake.reason==='DUPLICATE'?'Duplicate file':'Control number reused')+' · Receipt '+i.intake.receipt.slice(0,8)+' · Claim '+i.intake.ordinal:
  'Task '+i.task?.slice(0,8);

export function EmployerInquiries({data,role,disabled,save,open}:{
  data:ScheduleInbox;role:Operator;disabled:boolean;save:(cmd:Command)=>void;open:(task:string)=>void;
}){
  const [selection,select]=useState('');
  const [kind,choose]=useState<Kind>('OPEN');
  const active=data.active;
  const items=data.inquiries;
  if(!items||!active) return null;
  const coordinator=role==='reviewer'||role==='admin';
  if(!items.length&&!coordinator)return null;
  const held=role==='admin' ? data.heldInquiryCount ?? 0 : 0;
  const current=items.find(i=>i.id===selection);
  const editing=selection==='new'||!!current;
  return <section className="employer-inquiry" aria-label="Employer inquiries">
    <div className="tools"><h3>Priority reviews · {items.length+held}</h3>
      {coordinator&&!editing&&<button className="claim-button" disabled={disabled}
        onClick={()=>{choose('OPEN');select('new')}}>Employer called</button>}</div>
    {held>0 && <p role="status" className="inquiry-hold">
      <strong>Operations verification required · {held} on hold</strong>
      After rechecks finish, verify the employer assignment against the archived 837. Callbacks stay paused until they match.
    </p>}
    {!editing&&items.map(i=><div key={i.id} className="inquiry-item">
      <div><strong>{reasons[i.reason]} · {teamNames[i.owner]}</strong>
        <small>{i.events[0]?.reference} · {target(i)} · Opened {new Date(i.opened).toLocaleString()}{i.lead?' · Operations lead flagged':''}</small></div>
      {i.task&&data.rows.some(r=>r.taskId===i.task)&&<button className="claim-button" onClick={()=>open(i.task!)}>Review task</button>}
      <button className="claim-button" onClick={()=>{select(i.id);choose(coordinator?'FOLLOW_UP':'LEAD')}}>Inquiry history</button>
    </div>)}
    {editing&&<form key={selection+kind} onSubmit={event=>{
      event.preventDefault();
      const f=new FormData(event.currentTarget);
      const value=(k:string)=>String(f.get(k)??'').trim();
      const receipt=value('receipt');
      const request:Command['request']=kind==='OPEN'?{kind,claim:value('claim'),reason:value('reason') as Inquiry['reason'],
        ...(receipt?{receipt}:{})}:{kind,id:current!.id,sequence:current!.sequence,task:current!.task};
      save({action:'EMPLOYER_INQUIRY',policy:active.fingerprint,request,reference:value('reference'),confirmed:true});
    }}>
      <strong>{active.organization} · {active.group}</strong>
      {current?<><span>{target(current)} · {teamNames[current.owner]}</span>
         {current.intake&&<div><strong>Rejected at intake</strong>
          <small>Receipt {current.intake.receipt}</small>
          <p>{current.intake.reason==='DUPLICATE'?
            'Ask Integration to trace the first submission before requesting a resend.':
            'Ask Integration to compare both envelopes and request a new control number for the corrected file.'} The original stays rejected.</p></div>}
        {current.events.map(e=><small key={e.reference}>{history[e.kind]} · {e.reference} · Revision {e.revision} · {new Date(e.at).toLocaleString()}</small>)}
        {coordinator&&<label>Next action<select value={kind} onChange={e=>choose(e.target.value as Kind)}>
          <option value="FOLLOW_UP">Record callback</option>
          {!current.lead&&<option value="LEAD">Flag for Operations lead</option>}
          <option value="CLOSE">Close after verified callback</option>
        </select></label>}</>:<>
        <label>837 claim reference (CLM01)<input name="claim" required pattern="SYN-[a-zA-Z0-9\-]{1,34}" placeholder="SYN-…" /></label>
        <label>Receipt ID if the reference repeats<input name="receipt" maxLength={36}/></label>
        <label>Reason<select name="reason">{Object.entries(reasons).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>
      </>}
      {kind==='LEAD'&&current?.lead?<p>Operations lead flagged. Continue the underlying review.</p>:<>
        <label>Secure case reference<input required name="reference" pattern="SYN-[A-Z0-9]{4,24}" placeholder="SYN-CASE01"/></label>
        <small>Use a new test reference for this event. Omit patient and bank details.</small>
        <label className="encounter-check"><input type="checkbox" required/><span>{kind==='LEAD'?'I verified the unresolved blocker.':
          kind==='CLOSE'?'I verified the caller and recorded the outcome through the approved channel.':'I verified the caller and their authority for this employer.'}</span></label>
        <small>Claim decisions, payments and batch records stay unchanged.</small>
        <button disabled={disabled} className="claim-button primary">{labels[kind]}</button>
      </>}
      <button className="claim-button" type="button" onClick={()=>select('')}>Back</button>
    </form>}
  </section>;
}
