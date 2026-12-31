import guidance from './auditGuidance.json';
import vocabulary from './reviewVocabulary.json';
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
    ...(!financial.valid || !gaps.length ? ['the signed approval and any reservation, batch and payout authorizations'] : []),
  ];
  const updates = [...claim.updates].sort((a,b)=>a.revision-b.revision);
  const reserve = postings.find(e=>e.action==='RESERVE');
  const approval = postings.find(e=>e.action==='APPROVE');
  const topic: keyof typeof guidance | undefined = financial.valid && financial.label === 'Reservation matched' && updates.length === 2 &&
    updates[0]?.action === 'ESCALATE' && updates[1]?.action === 'RETURN' &&
    updates.every(u=>u.audit_expected === false) && !updates[1].confirmation
    ? 'UNSIGNED_HANDOFF'
    : !gaps.length && postings.length === 2 && reserve?.actor_id === null && approval?.actor_id &&
      reserve.amount != null && reserve.amount === approval.amount ? 'RESERVATION_IDENTITY' : undefined;
  return { topic, gaps, postings, financial, records: records.join(' and ') };
}

export function ApprovalRecovery({ claim, role, inspect, assisted }: {
  assisted: boolean;
  claim: Claim;
  role: Operator;
  inspect: () => void;
}) {
  const [step, setStep] = useState<'summary' | 'search' | 'found' | 'missing'>('summary');
  const { topic, gaps, postings, financial, records } = approvalComparison(claim);
  const operations = role === 'admin' || role === 'sandbox';
  const sent = !!claim.auditReferredAt;
  if (step === 'search') return <>
    <h3>Locate original evidence</h3>
    {assisted && topic && <div className="approval-evidence">
      <strong>Suggested check</strong>
      <p>{vocabulary.check[guidance[topic].result.check as keyof typeof vocabulary.check]}</p>
      <span>AI guidance for this pattern · Records compared locally</span>
    </div>}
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
  return <>
    <h3>{sent ? operations ? 'Investigate approval hold' : 'Operations review pending' : 'Verify approval audit'}</h3>
    <div className="approval-evidence">
      <strong>{gaps.length ? 'Missing review evidence' : 'Approval audit incomplete'}</strong>
      {gaps.map(g => <div key={g.revision}><b>{g.label} · Revision {g.revision}</b>
        <p>Missing {g.missing}.</p></div>)}
      {!gaps.length && <p>The signed history could not verify the approval chain. Check the original records before proceeding.</p>}
      <strong>{financial.valid && financial.label !== 'Reservation matched' ? 'No reservation recorded' : financial.label}</strong>
      {postings.map((e,i) => <div className="approval-posting" key={i}>
        <span>{e.action === 'APPROVE' ? 'Approved' : 'Reserved'}{e.revision != null && ' · Revision ' + e.revision}</span>
        <b>{e.amount == null ? 'Unknown' : money(e.amount)}</b>
      </div>)}
    </div>
    <p>Payment and 835 release are paused.</p>
    {sent && (operations
      ? <button className="claim-button primary" onClick={() => setStep('search')}>Review resolution options</button>
      : <p>Operations must locate {records}. Recheck after correction.</p>)}
    <button className="claim-button" onClick={inspect}>View audit trail</button>
  </>;
}
