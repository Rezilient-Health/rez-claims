import { useQuery } from '@tanstack/react-query';
import { useWorkspaceEvidence } from './commandAccess.js';
import { Draft } from './RecoveryOptions.js';
import type { LocalRuns, Operator } from '@rez-claims/contracts';
import { reservationEvidence } from '@rez-claims/domain/reservation-evidence';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { money } from './demoModel.js';
import { human } from './ReviewReason.js';

type Claim = LocalRuns[number]['claims'][number];

// Compare the visible evidence only. The signed audit check on the server is authoritative.
export function approvalComparison(claim: Claim) {
  const gaps = claim.updates.flatMap(update => {
    const missing = [];
    if (update.audit_expected === false) missing.push('signed review record');
    if (update.action === 'RETURN' && !update.confirmation) missing.push('return confirmation');
    if (!missing.length) return [];
    const label = update.action === 'RETURN' ? 'Return from ' + human(update.acting_role ?? 'specialist')
      : update.action === 'ESCALATE' ? 'Escalation to ' + human(update.owner) : human(update.action);
    return [{ revision: update.revision, label, missing: missing.join(' and ') }];
  }).sort((a,b) => a.revision - b.revision);
  const postings = claim.events.filter(e => e.action === 'APPROVE' || e.action === 'RESERVE');
  const financial = reservationEvidence(claim.payment, claim.review?.total ?? null, claim.events);
  const records = [
    ...(gaps.length ? ['the original signed review history for ' +
      gaps.map(g => 'revision ' + g.revision).join(', ')] : []),
    ...(!gaps.length && claim.approvalChecks?.handoff===false ? ['the signed specialist handoffs'] : []),
    ...(!financial.valid || claim.approvalChecks?.reservation===false ? ['the signed approval and reservation, including any batch record'] : []),
    ...(claim.approvalChecks?.signer===false ? ['the reviewer and payout signer records'] : []),
    ...(!claim.approvalChecks && !gaps.length && financial.valid ? ['the signed approval and any reservation, batch and payout authorizations'] : []),
  ];
  return { gaps, postings, financial, records: records.join(' and ') };
}

export function ApprovalRecovery({ batch, claim, role, inspect, assisted, children }: {
  children: React.ReactNode;
  batch:string;
  assisted: boolean;
  claim: Claim;
  role: Operator;
  inspect: () => void;
}) {
  const [step, setStep] = useState<'summary' | 'search' | 'found' | 'missing'>('summary');
  const [page, go] = useState(2);
  const { gaps, postings, financial, records } = approvalComparison(claim);
  const operations = role === 'admin' || role === 'sandbox';
  const sent = !!claim.auditReferredAt;
  const owner = sent ? 'Operations' : 'Finance';
  const reviewing = sent ? operations : role === 'finance';
  const {read}=useWorkspaceEvidence();
  const advice=useQuery({
    queryKey:['approval-analysis',batch,claim.id,claim.version,role,claim.auditReferredAt,records,financial.label,claim.approvalChecks],
    enabled:assisted && reviewing, retry:false, staleTime:60000, refetchOnWindowFocus:false,
    queryFn:async({signal})=>{
      const params=new URLSearchParams({batch,claim:claim.id,version:String(claim.version)});
      const response=await read('/api/approval-analysis?'+params,{signal,cache:'no-store',headers:{'x-synthetic-run':'1'}});
      if(!response.ok) return null;
      const {priority}=await response.json();
      switch(priority){
        case 'HANDOFF':return 'Locate the original signed handoffs and any return confirmation first.';
        case 'RESERVATION':return 'Compare the original approval with the reservation amount, signer and sequence first.';
        case 'AUTHORIZATION':return 'Verify the payout authorization against the original Finance reservation first.';
        case 'SIGNED_HISTORY':return 'Check the signed approval and reservation records first.';
        default:return null;
      }
    },
  });
  if (step === 'search') return <>
    <h3>Locate original evidence</h3>
    <p>Check {records}. Match the claim, revision, actor and time. A note cannot replace a signature.</p>
    <Link className="claim-button" target="_blank" rel="noopener noreferrer"
      to={'/operations?tab=Audit&claim=' + claim.id}>Open signed records in a new tab</Link>
    <strong>What did you find?</strong>
    <button className="claim-button" onClick={() => setStep('found')}>Original records located</button>
    <button className="claim-button" onClick={() => setStep('missing')}>Missing or conflicting records</button>
    <button className="claim-button" onClick={() => setStep('summary')}>Back to comparison</button>
  </>;
  if (step === 'found' || step === 'missing') return <>
    <h3>{step === 'found' ? 'Verify the original records' : 'No verified resolution available'}</h3>
    <p>{step === 'found'
      ? 'Have the audit administrator validate the original records and restore any missing links through the approved recovery process. Recheck only after correction.'
      : 'Keep the hold. Ask the original review team and Finance to locate archived evidence. If unavailable, escalate to the Operations lead for an approved re-review decision.'}</p>
    <p>Do not recreate a signature, repeat a payout or release the 835. This guide does not change the claim.</p>
    <details className="reply-evidence"><summary>Prepare internal follow-up</summary>
      <Draft owner="Operations" path={{evidence:records,next:'Verify the original records.',
        escalation:'Claim ' + claim.id.slice(0,8).toUpperCase() + ' · ' + (step==='found'
          ? 'Verify the original records and confirm whether recovery is possible.'
          : 'Evidence unavailable or conflicting. Request an approved re-review decision. Keep payment and 835 on hold.')}}/>
    </details>
    <button className="claim-button" onClick={() => setStep('search')}>Back to evidence search</button>
  </>;
  const total = claim.review?.total;
  const financialCheck = <>
    <h3>Compare payment records</h3>
    <p>Match the approval and any reservation to the fee schedule. Check that approval came first.</p>
    <div className="approval-evidence">
      <div className="approval-posting"><span>Payable</span><b>{total == null ? 'Unknown' : money(total)}</b></div>
      {postings.map((e,i) => <div className="approval-posting" key={i}>
        <span>{e.action === 'APPROVE' ? 'Approved' : 'Reserved'}{e.revision != null && ' · Revision ' + e.revision}</span>
        <b>{e.amount == null ? 'Unknown' : money(e.amount)}</b>
      </div>)}
      <strong>{financial.valid ? financial.label === 'Reservation matched' ? 'Reservation matched' : 'No reservation recorded' : financial.label}</strong>
      <p>{claim.bankDispatch ? 'Check the payout authorization recorded ' +
        new Date(claim.bankDispatch.authorizedAt).toLocaleString() + ' against the reservation. Do not retry payment.'
        : 'No payout authorization is visible.'}</p>
    </div>
  </>;
  const handoffCheck = <>
    <h3>Check signed evidence</h3>
    <p>Match each specialist handoff to its original signed revision. A note alone cannot confirm a return.</p>
    <div className="approval-evidence">
      {gaps.map(g => <div key={g.revision}><b>{g.label} · Revision {g.revision}</b>
        <p>Missing {g.missing}.</p></div>)}
      {!gaps.length && <p>Verify {records}.</p>}
    </div>

  </>;
  const checks = sent ? [handoffCheck, financialCheck] : [financialCheck, handoffCheck];
  if (!reviewing) return <>
    <h3>{owner} review pending</h3>
    <p>{owner} must verify {records}. Payment and 835 release are paused.</p>
    {children}
    <button className="claim-button" onClick={inspect}>View audit trail</button>
  </>;
  return <>
    <small>{owner} · {page===2 ? 'Approval findings' : 'Evidence '+(page+1)+' of 2'}</small>
    {page < 2 ? <>
      {checks[page]}
      <button className="claim-button primary" onClick={()=>go(page+1)}>
        {page===1 ? 'Review next action' : sent ? 'Compare payment records' : 'Check signed evidence'}
      </button>
    </> : <>
      <h3>{gaps.length ? 'Signed evidence missing' : 'Approval could not be verified'}</h3>
      <div className="approval-evidence">
        <strong>{financial.valid && financial.label==='Reservation matched'
          ? 'Approval and reservation amounts match · '+money(total!) : financial.valid ? 'No reservation recorded' : financial.label}</strong>
        {gaps.map(g=><div key={g.revision}><b>{g.label} · Revision {g.revision}</b>
          <p>Missing {g.missing}.</p></div>)}
        {(!gaps.length || claim.approvalChecks?.reservation===false || claim.approvalChecks?.signer===false) && <p>Verify {records}.</p>}
      </div>
      {assisted && <p role="status">{advice.isFetching ? 'Checking the evidence with AI…' :
        advice.data ? 'AI recommendation · '+advice.data : 'Automated checks only. AI advice unavailable.'}</p>}
      <p>Payment and 835 release remain paused.</p>
      {sent && <button className="claim-button primary" onClick={() => setStep('search')}>Locate signed records</button>}
      {children}
      <button className="claim-button" onClick={()=>go(0)}>Review checks step by step</button>
    </>}
    {page===1 && <button className="claim-button" onClick={()=>go(0)}>Previous check</button>}
    <button className="claim-button" onClick={inspect}>View audit trail</button>
  </>;
}
