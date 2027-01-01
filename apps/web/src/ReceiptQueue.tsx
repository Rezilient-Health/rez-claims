import { useState } from 'react';
import type { ReviewReceipt, ScheduleInbox } from '@rez-claims/contracts';

type Row = NonNullable<ScheduleInbox['receiptReview']>[number];
const reasons = {
  MALFORMED:'Invalid receipt format', UNMATCHED:'Unmatched receipt', CONFLICT:'Conflicting event',
  OUT_OF_ORDER:'Unexpected sequence', UNKNOWN:'Delivery unknown', BOUNCED:'Delivery failed',
};

export function ReceiptQueue({inbox, save, disabled}:{
  inbox:ScheduleInbox; save:(cmd:ReviewReceipt)=>void; disabled:boolean;
}) {
  const rows=inbox.receiptReview;
  const [id, select]=useState('');
  if(!rows?.length) return null;
  const current=rows.find(r=>r.receipt===id) ?? rows[0]!;
  return <section className="panel schedule-inbox receipt-queue" aria-label="Communication exceptions">
    <h2>Communication exceptions · {rows.length}</h2>
    <small>Integration · {inbox.active?.organization} · {inbox.active?.group}</small>
    <div className="coding-request">
      <label>Receipt
        <select value={current.receipt} onChange={e=>select(e.target.value)}>
          {rows.map(r=><option key={r.receipt} value={r.receipt}>{r.receipt.slice(0,8)} · {r.sequence?'Pending':'New'}</option>)}
        </select>
      </label>
      <Review key={[current.receipt,current.revision,current.sequence].join('/')} row={current} save={save} disabled={disabled}/>
    </div>
  </section>;
}

function Review({row,save,disabled}:{row:Row;save:(cmd:ReviewReceipt)=>void;disabled:boolean}) {
  const [reference,set]=useState('');
  const [confirmed,check]=useState(false);
  const [pending,wait]=useState(false);
  const decision=pending?'VERIFY_SOURCE':row.message?'SECURE_FOLLOWUP':'KEEP_ISOLATED';
  return <>
    <strong>{reasons[row.outcome]}</strong>
    <small>Received {new Date(row.at).toLocaleString()} · {row.receipt}</small>
    {row.reference && <strong role="status">Awaiting source verification · {row.reference}</strong>}
    {row.message ? <>
      <span>Original message · {row.message}</span>
      <p>Verify delivery and the approved contact through a secure channel. Record the follow-up without resending.</p>
    </> : <p>Compare the receipt with the original source log. Keep unrelated evidence isolated. If in doubt, request source verification.</p>}
    {!row.sequence && <label>Review outcome
      <select value={pending?'pending':'verified'} onChange={e=>{wait(e.target.value==='pending');check(false);set('');}}>
        <option value="verified">{row.message?'Secure follow-up completed':'Confirmed unrelated'}</option>
        <option value="pending">Source verification requested</option>
      </select>
    </label>}
    <label>Evidence reference
      <input placeholder="SYN-CASE" maxLength={40} value={reference} onChange={e=>{set(e.target.value);check(false);}}/>
    </label>
    <label className="schedule-check"><input type="checkbox" checked={confirmed} onChange={e=>check(e.target.checked)}/>
      {pending?'I requested verification through the approved channel.':row.message?'I verified and recorded the secure follow-up.':'I verified this receipt is unrelated.'}
    </label>
    <button className="claim-button primary" disabled={disabled || !confirmed || !/^SYN-[A-Z0-9-]{4,36}$/.test(reference)}
      onClick={()=>save({action:'REVIEW_RECEIPT',receipt:row.receipt,revision:row.revision,sequence:row.sequence,
        decision,reference,confirmed:true})}>
      {pending?'Record verification request':row.message?'Record secure follow-up':'Keep isolated and close review'}
    </button>
    <small>No message is sent. Claim holds stay in place.</small>
  </>;
}
