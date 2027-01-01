import { approvalRoute, referralStatus } from './claimTasks.js';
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

// A missing specialist signature alone is an Operations referral. Keep
// independent amount, batch and signer conflicts on the Finance review path.
export function handoffOnly(claim: Claim) {
  const checks = claim.approvalChecks;
  return !!claim.approvalAuditIssue && checks?.handoff === false && checks.reservation && checks.signer &&
    reservationEvidence(claim.payment, claim.review?.total ?? null, claim.events).valid;
}

function holdMessage(claim: Claim) {
  return claim.payment === 'RECONCILED' || claim.payment === 'SETTLED'
    ? 'Settlement was recorded. Do not repeat the payment or resend the 835.'
    : 'Payment and 835 release remain paused.';
}

export function HandoffEvidence({claim}: {claim: Claim}) {
  const {gaps, financial} = approvalComparison(claim);
  return <div className="approval-evidence">
    <strong>Signed handoff evidence</strong>
    <span>{financial.label === 'Reservation matched'
      ? 'Approval and reservation amounts match · ' + money(claim.review!.total!)
      : 'No reservation recorded'}</span>
    {gaps.map(g => <div key={g.revision}><b>{g.label} · Revision {g.revision}</b>
      <p>Missing {g.missing}.</p></div>)}
    {!gaps.length && <p>The signed specialist history could not be verified.</p>}
    <p>Operations must verify the original records. {holdMessage(claim)}</p>
  </div>;
}

export function ApprovalRecovery({ batch, claim, role, inspect, assisted, children, route, disabled }: {
  route?: ((stage:'LEAD'|'AUDIT_ADMIN')=>void) | undefined;
  disabled:boolean;
  children: React.ReactNode;
  batch:string;
  assisted: boolean;
  claim: Claim;
  role: Operator;
  inspect: () => void;
}) {
  const [step, setStep] = useState<'summary' | 'search' | 'found' | 'missing' | 'request'>('summary');
  const [page, go] = useState(2);
  const { gaps, postings, financial, records } = approvalComparison(claim);
  const operations = role === 'admin' || role === 'sandbox';
  const sent = !!claim.auditReferredAt;
  const owner = sent ? 'Operations' : 'Finance';
  const reviewing = sent ? operations : role === 'finance';
  const {read}=useWorkspaceEvidence();
  const advice=useQuery({
    queryKey:['approval-analysis',batch,claim.id,claim.version,role,claim.auditReferredAt,records,financial.label,claim.approvalChecks],
    enabled:assisted && reviewing && (sent || !handoffOnly(claim)), retry:false, staleTime:60000, refetchOnWindowFocus:false,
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
  const current = approvalRoute(claim);
  const destination = step==='missing' ? 'LEAD' : 'AUDIT_ADMIN';
  if (sent && current && step==='summary') return <>
    <h3>{referralStatus[current.stage]}</h3>
    <p>{current.stage==='LEAD' ? 'The Operations lead must decide how to recover missing or conflicting evidence.'
      : 'The audit administrator must verify the original signatures and correct any missing links.'} {holdMessage(claim)}</p>
    {reviewing ? <>
      {children}
      <button type="button" className="claim-button" onClick={()=>setStep('search')}>Review evidence again</button>
    </> : <Link className="claim-button operations-referral" to="/operations?tab=Overview&view=All+teams#referrals">View Operations queue</Link>}
  </>;
  const queueLink = <Link className="claim-button operations-referral" to="/operations?tab=Overview&view=All+teams#referrals">View Operations queue</Link>;
  if (handoffOnly(claim) && !reviewing && sent) return <>
    <h3>Flagged for Operations</h3>
    <p>The signed handoff is awaiting Operations review. {holdMessage(claim)}</p>
    {queueLink}
  </>;
  if (handoffOnly(claim) && !sent) return <>
    <h3>Signed handoff unverified</h3>
    <p>Operations needs to verify the original specialist records. {holdMessage(claim)}</p>
    {children}
  </>;
  if (handoffOnly(claim) && sent && step === 'summary') return <>
    <h3>Verify the signed handoff</h3>
    <p>Check {records}. {holdMessage(claim)}</p>
    {assisted && advice.data && <small>AI recommendation · {advice.data}</small>}
    <button className="claim-button primary" onClick={() => setStep('search')}>Locate signed records</button>
  </>;
  if (step === 'search') return <>
    <h3>Locate original evidence</h3>
    <p>Check {records}. Match the claim, revision, actor and time. A note cannot replace a signature.</p>
    <Link className="claim-button" target="_blank" rel="noopener noreferrer"
      to={'/operations?tab=Audit&claim=' + claim.id}>Open signed records in a new tab</Link>
    <strong>What did you find?</strong>
    <button className="claim-button" onClick={() => setStep('found')}>Original records located</button>
    <button className="claim-button" onClick={() => setStep('missing')}>Missing or conflicting records</button>
    <button className="claim-button" onClick={() => setStep('summary')}>Back to findings</button>
  </>;
  if (step === 'found') return <>
    <h3>Verify the original records</h3>
    <p>The audit administrator must validate the originals and restore any missing links.</p>
    <button className="claim-button primary" onClick={() => setStep('request')}>Prepare verification request</button>
    <strong>Already corrected?</strong>
    {children}
    <button className="claim-button" onClick={() => setStep('search')}>Back to evidence search</button>
  </>;
  if (step === 'request' || step === 'missing') return <>
    <h3>{step === 'missing' ? 'Escalate to the Operations lead' : 'Request audit administrator review'}</h3>
    <p>{step === 'missing'
      ? 'No verified resolution is available. Request a decision on a new review. Keep the hold in place.'
      : route ? 'Ask the audit administrator to validate the original records and restore missing links.'
        : 'Send this request through the approved internal channel. Recheck after correction.'}</p>
    {route && reviewing && sent && (current?.stage===destination
      ? <p role="status">Already assigned for this review.</p>
      : <>
        <p>This updates the Operations queue only. No message will be sent.</p>
        <button type="button" className="claim-button primary" disabled={disabled}
          onClick={()=>route(destination)}>{destination==='LEAD' ? 'Flag for Operations lead' : 'Flag for audit administrator'}</button>
      </>)}
    <details open={!route}>
      <summary>Internal follow-up draft</summary>
      <div>
      <Draft owner="Operations" path={{evidence:records,next:'Verify the original records.',
        escalation:'Claim ' + claim.id.slice(0,8).toUpperCase() + ' · ' + (step==='request'
          ? 'Audit administrator, please validate the original records and confirm whether the links can be restored.'
          : 'Operations lead, please review the missing or conflicting evidence and authorize a new review if appropriate. Keep payment and 835 on hold.')}}/>
      </div>
    </details>
    <button className="claim-button" onClick={() => setStep(step === 'missing' ? 'search' : 'found')}>Back</button>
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
    <p>{owner} must verify {records}. {holdMessage(claim)}</p>
    {sent && queueLink}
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
      <p>{holdMessage(claim)}</p>
      {sent && <button className="claim-button primary" onClick={() => setStep('search')}>Locate signed records</button>}
      {!sent && children}
      {!sent && <button className="claim-button" onClick={()=>go(0)}>Review checks step by step</button>}
    </>}
    {page===1 && <button className="claim-button" onClick={()=>go(0)}>Previous check</button>}
    {!sent && <button className="claim-button" onClick={inspect}>View audit trail</button>}
  </>;
}
