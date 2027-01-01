import { exchangeReview } from './claimTasks.js';
import { ExchangeHandoff, type Handoff } from './ExchangeHandoff.js';
import { Link } from 'react-router-dom';
import guidance from './auditGuidance.json';
import { label, notes } from './ReviewReason.js';
import { Drawer } from '@mui/material';
import { useState } from 'react';
import { rejectionDraft, exchangeSummary, earlierControl, type LocalRuns, type Operator } from '@rez-claims/contracts';
import type { claimTasks } from './claimTasks.js';
import { recoveryPaths, type Path } from './recoveryPaths.js';

type Claim = LocalRuns[number]['claims'][number];

function ControlComparison({claim,prior}:{claim:Claim;prior:Claim|undefined}) {
  const source=claim.submission?.source;
  if (!prior || !source) return <p>Could not verify a unique earlier file in this run. Ask Operations to verify the original records.</p>;
  return <>
    <strong>Same ISA13 · {source.interchange}</strong>
    {[prior,claim].map(c=><span key={c.id}>
      {c===prior?'Earlier':'Rejected'} · {c.id.slice(0,8).toUpperCase()} · {c.events[0]!.at.slice(11,23)} UTC
    </span>)}
    <p>File fingerprints differ. The earlier receipt stays unchanged.</p>
  </>;
}

export function Draft({path, owner, message}: {path:Path; owner:string; message?:string|undefined}) {
  const [draft, edit] = useState(message ?? (path.request
    ? 'Subject: ' + path.evidence + ' · [approved reference]\n\n' + path.request +
      '\n\nPlease respond through the agreed secure channel with the supporting reference and effective date, if applicable.'
    : 'Internal review requested by ' + owner + '.\n\n' + path.escalation + '\nEvidence to compare: ' + path.evidence + '.\nPlease return the verified finding and source reference.'));
  const [status, notify] = useState('');
  return <>
    <label>Draft for {path.partner ?? 'internal review'}
      <textarea className={message?'exchange-message':undefined} rows={message?15:7} value={draft} onChange={e=>{edit(e.target.value);notify('');}} />
    </label>
    <small>Confirm the recipient and use the approved secure channel. Keep patient details and bank information out of this draft.</small>
    <button className="claim-button primary" disabled={!draft.trim()} onClick={async()=>{
      try { await navigator.clipboard.writeText(draft); notify('Copied. Nothing was sent.'); }
      catch { notify('Select and copy the draft manually.'); }
    }}>Copy draft</button>
    <span role="status">{status}</span>
  </>;
}

export function RecoveryOptions({claim,task,owner,role,review,handoff,help}:{
  help?: boolean;
  handoff?: Handoff | undefined;
  review?: { batch:string; claims:readonly Claim[]; assisted:boolean };
  claim:Claim;task:ReturnType<typeof claimTasks>[number];owner:string;role:Operator;
}) {
  const [open,show]=useState(false);
  const paths=recoveryPaths(task,claim.reasons);
  const exchange = exchangeReview(claim, task.title);
  const collision=!!review && claim.reasons.includes('REUSED_CONTROL');
  const prior=collision ? earlierControl(claim, review.claims) : undefined;
  const response=claim.documents.length===1 ? claim.documents[0] : undefined;
  const initialDraft=review && exchange?.issue==='REJECTION' ? rejectionDraft(claim,review.claims) : undefined;
  const missingEvidence=!initialDraft || (collision && !prior) || response?.kind!=='TA1' || !response.sent || !!response.failed;
  const tracking = handoff && exchange?.issue==='REJECTION';
  const acceptance = task.title === 'Verify 999 acceptance';
  const remittances = claim.documents.filter(d => d.kind === '835');
  const file = remittances.length === 1 ? remittances[0] : undefined;
  const [externalNeeded, setExternalNeeded] = useState(false);
  const evidenceHold = paths.length === 2 && !paths[0]?.partner && paths[1]?.partner === 'FinThrive';
  if(!paths.length) return null;
  const authorized = role===task.team || role==='sandbox' || (task.team==='automation' && role==='admin');
  if (!authorized) return null;
  const title = review ? 'Review exception' : 'Resolution paths';
  const advice = guidance.REUSED_CONTROL;
  const guided = review?.assisted && claim.reasons.length === 1 &&
    claim.reasons[0] === 'REUSED_CONTROL' && advice?.version === 'claims-review-v1' &&
    advice.topic === 'REUSED_CONTROL' && advice.result?.gap === 'CONTROL_COLLISION' &&
    advice.result.check === 'INBOUND_CONTROLS';
  return <>
    <button type="button" className={help ? "recovery-help" : review ? "run-button" : "claim-button"}
      aria-haspopup="dialog" onClick={()=>show(true)}>{help ? 'Need help?' : title}</button>
    <Drawer anchor="right" open={open} onClose={()=>show(false)}
      PaperProps={{role:'dialog','aria-label':title,sx:{width:440,maxWidth:'100vw'}}}>
      <section className="resolution-paths">
        <header><strong>{owner} · {claim.id.slice(0,8).toUpperCase()}</strong>
          <button className="claim-button" onClick={()=>show(false)}>Close</button></header>
        <h2>{review ? 'Review exception' : task.title}</h2>
        {review && <>
          {claim.reasons.map(reason => <div key={reason}>
            <strong>{label(reason)}</strong>
            <p>{notes[reason]?.[1]}</p>
          </div>)}
          <div className="approval-evidence">
            <strong>{guided ? 'Suggested comparison' : 'Check the original submission'}</strong>
            {collision && <ControlComparison claim={claim} prior={prior}/>}
            {guided && prior ? <>
              <p>Confirm the sender against both envelopes before contacting FinThrive.</p>
            </> : claim.reasons.filter(reason=>reason!=='REUSED_CONTROL').map(reason => <p key={reason}>{notes[reason]?.[2] ?? 'Verify the submission and intake responses before requesting a correction.'}</p>)}
          </div>
          <small>Receipt {claim.receipt.slice(0,8).toUpperCase()} · {claim.documents.map(d=>d.kind+' '+(d.failed?'failed':d.sent?'sent':'queued')).join(' · ')}</small>
        </>}
        {evidenceHold && <Link className="claim-button" to={'/operations?tab=Audit&claim=' + claim.id}
          target="_blank" rel="noopener noreferrer">Open signed records in a new tab</Link>}
        {evidenceHold && <div className="approval-evidence">
          <strong>Receipt {claim.receipt.slice(0,8).toUpperCase()} · Revision {claim.version}</strong>
          {acceptance ? <>
            <span>Outbound 835 · {file ? file.id.slice(0,8).toUpperCase() : 'No unique file'}</span>
            <span>Published · {file?.sentAt ? new Date(file.sentAt).toLocaleString() : 'Unverified'}</span>
            <strong>Expected inbound reply · 999 accepted</strong>
            <span>Recorded reply · {file?.response?.replaceAll('_', ' ') ?? 'Missing'}</span>
            <span>Reply time · {file?.respondedAt ? new Date(file.respondedAt).toLocaleString() : 'Missing'}</span>
            <span>Acceptance event · {claim.events.some(e => e.action === '999_ACCEPTED') ? 'Recorded' : 'Missing'}</span>
          </> : <>
            <span>Inbound · {claim.submission?.type ?? '837 type unverified'}</span>
            {claim.documents.filter(d => d.kind !== '835').map(d =>
              <span key={d.id}>Outbound {d.kind} · {d.failed ? 'Failed' : d.sent ? 'Sent' : 'Queued'} · {d.id.slice(0,8).toUpperCase()}</span>)}
          </>}
        </div>}
        {handoff && exchange && <ExchangeHandoff key={[claim.receipt,claim.version,initialDraft,exchange.document,exchange.current?.audit,prior?.id,missingEvidence,review?.assisted].join('/')}
          analysis={review?.assisted && tracking ? {batch:review.batch,role} : undefined}
          missingOriginal={!!tracking && missingEvidence}
          draft={tracking && review && paths[0]?.partner==='FinThrive' ? plan=>{
            const message=rejectionDraft(claim,review.claims,plan);
            return message ? <Draft path={paths[0]!} owner={owner} message={message}/> :
              <p role="alert">The investigation changed. Recheck the receipt before contacting FinThrive.</p>;
          } : undefined}
          control={handoff} claim={claim} review={exchange}/>}
        {!tracking && exchange?.current?.stage!=='RECEIVED' && <>{paths.filter(path => !evidenceHold || !path.partner || externalNeeded).map(path=><article key={path.evidence}>
          <h3>{path.partner ? 'If confirmation is needed from ' + path.partner : 'Internal review'}</h3>
          <p>{path.next}</p>
          <div className="approval-evidence">
            <strong>Evidence to compare</strong>
            <p>{path.evidence}</p>
            {!evidenceHold && <><span>Claim revision {claim.version} · Receipt {claim.receipt.slice(0,8).toUpperCase()}</span>
            {claim.documents.map(d=><span key={d.id}>{d.kind} · {d.failed || d.responseFailed ? 'Failed' : d.sent ? 'Sent' : 'Queued'} · {d.id.slice(0,8).toUpperCase()}</span>)}</>}
          </div>
          <strong>If unresolved</strong><p>{path.escalation}</p>
          <details><summary>Prepare {path.partner ?? 'internal'} follow-up</summary>
            <Draft path={path} owner={owner} message={path.partner==='FinThrive' && path.request ?
              ['Subject: '+(remittances.length?'835 delivery review':'837 receipt review'),'Hello FinThrive,',
                exchangeSummary(claim,remittances.length>0),path.request,
                'Please respond through the agreed secure channel.'].filter(Boolean).join('\n\n') : undefined}/></details>
        </article>)}
        {evidenceHold && <button className="claim-button" aria-expanded={externalNeeded}
          onClick={() => setExternalNeeded(!externalNeeded)}>
          {externalNeeded ? 'Hide external follow-up' : 'Need records from FinThrive'}
        </button>}
        <strong>When evidence arrives</strong>
        <p>Match the reply to this receipt and the original request. Verify the source and rerun the affected check. If the reply conflicts or is overdue, keep the hold and escalate to the responsible team lead.</p></>}
      </section>
    </Drawer>
  </>;
}
