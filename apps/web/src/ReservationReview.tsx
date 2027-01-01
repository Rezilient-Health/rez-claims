import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { LocalCommand, LocalRuns, Operator } from '@rez-claims/contracts';
import { exchangeReview, referralStatus } from './claimTasks.js';
import { money } from './demoModel.js';

type Run = LocalRuns[number];
type Referral = Extract<LocalCommand,{action:'flag_audit'|'refer_exchange'}>;

export function ReservationReview({batch,claim,role,disabled,submit}:{
  batch:Run; claim:Run['claims'][number]; role:Operator; disabled:boolean;
  submit:(command:Referral)=>void;
}) {
  const [confirming,confirm]=useState(false);
  const {id,version,receipt}=claim;
  const current=exchangeReview(claim,'Verify reservation evidence')?.current;
  const groups=batch.reservationGroups?.filter(g=>!g.verified &&
    (g.observed.includes(id)||g.items.some(item=>item.id===id)));
  const owner=current ? 'Operations' : 'Finance';
  const mayRoute=claim.exchangeReferrals && !batch.s3Demo && claim.claim==='APPROVED' &&
    (current ? current.stage==='OPERATIONS' && role==='admin' : role==='finance');
  return <section className="approval-review" aria-label="Reservation evidence">
    <h3>{current ? referralStatus[current.stage] : 'Check the original reservation'}</h3>
    {groups?.map(group=>{
      const approved=group.items.find(item=>item.id===id)?.amount;
      const postings=claim.events.filter(e=>e.action==='RESERVE' && e.evidence_ref===group.trace);
      const reserved=postings.length===1 ? postings[0]?.amount : null;
      const differences=group.items.flatMap(item=>{
        if(item.id===id) return [];
        const records=batch.claims.find(row=>row.id===item.id)?.events.filter(event=>
          event.action==='RESERVE' && event.evidence_ref===group.trace);
        const amount=records?.length===1 ? records[0]?.amount : null;
        return amount!=null && amount!==item.amount ? [{...item,reserved:amount}] : [];
      });
      return <div key={group.trace} className="approval-evidence">
        <strong>Batch {group.trace.slice(0,8)}</strong>
        <span>Approved for this claim · {approved==null?'Unavailable':money(approved)}</span>
        <span>Reserved · {postings.length>1?'Multiple records':reserved==null?'Unavailable':money(reserved)}</span>
        <p>{group.total===null ? 'The original approval list is missing.'
          : approved==null ? 'This claim is absent from the approval list.'
          : reserved==null ? 'Verify the original posting and batch trace.'
          : approved!==reserved ? 'The reservation differs from the approved amount.'
          : differences.length ? 'This amount matches. Another reservation differs.'
          : 'This amount matches. Check other batch members and the signed approval.'}</p>
        {differences.slice(0,1).map(item=><span key={item.id}>
          Claim {item.id.slice(0,8).toUpperCase()} · {money(item.amount)} approved · {money(item.reserved)} reserved
        </span>)}
        {differences.length>1 && <small>Review the batch for {differences.length-1} additional discrepancies.</small>}
      </div>;
    })}
    <p>{owner} must verify the original batch. Do not reserve or pay again.</p>
    {current && role!=='admin' ?
      <Link className="claim-button operations-referral" to="/operations?tab=Overview&view=All+teams#referrals">View Operations queue</Link>
      : <Link className="claim-button primary" to={'/operations?tab=Payments&run='+batch.id+'#reservation-checks'}>Review batch evidence</Link>}
    {mayRoute && (!confirming ?
      <button className="claim-button" disabled={disabled} onClick={()=>confirm(true)}>
        {current?'Flag for Operations lead':'Flag for Operations'}
      </button> : <>
      <p>Request signed-record recovery from {current?'the Operations lead':'Operations'}? The hold stays in place.</p>
      <button className="claim-button primary" disabled={disabled} onClick={()=>submit(current
        ? {action:'refer_exchange',issue:'RESERVATION',id,receipt,version,stage:'LEAD',previous:current.audit,document:null,confirmed:true}
        : {action:'flag_audit',id,version,reservationReceipt:receipt,confirmed:true})}>Confirm handoff</button>
      <button className="claim-button" disabled={disabled} onClick={()=>confirm(false)}>Cancel</button>
    </>)}
    {current?.stage==='LEAD' && <p>The Operations lead must obtain the signed batch or request a new review. Recheck after correction.</p>}
  </section>;
}
