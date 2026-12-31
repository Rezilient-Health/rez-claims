import { Link } from 'react-router-dom';
import guidance from './auditGuidance.json';
import vocabulary from './reviewVocabulary.json';
import { label, notes } from './ReviewReason.js';
import { Drawer } from '@mui/material';
import { useState } from 'react';
import type { LocalRuns, Operator } from '@rez-claims/contracts';
import type { claimTasks } from './claimTasks.js';
import { recoveryPaths, type Path } from './recoveryPaths.js';

type Claim = LocalRuns[number]['claims'][number];

export function Draft({path, owner}: {path:Path; owner:string}) {
  const [draft, edit] = useState(path.request
    ? 'Subject: ' + path.evidence + ' · [approved reference]\n\n' + path.request +
      '\n\nPlease respond through the agreed secure channel with the supporting reference and effective date, if applicable.'
    : 'Internal review requested by ' + owner + '.\n\n' + path.escalation + '\nEvidence to compare: ' + path.evidence + '.\nPlease return the verified finding and source reference.');
  const [status, notify] = useState('');
  return <>
    <label>Draft for {path.partner ?? 'internal review'}
      <textarea rows={7} value={draft} onChange={e=>{edit(e.target.value);notify('');}} />
    </label>
    <small>Confirm the recipient and use the approved secure channel. Keep patient details and bank information out of this draft.</small>
    <button className="claim-button primary" disabled={!draft.trim()} onClick={async()=>{
      try { await navigator.clipboard.writeText(draft); notify('Copied. Nothing was sent.'); }
      catch { notify('Select and copy the draft manually.'); }
    }}>Copy draft</button>
    <span role="status">{status}</span>
  </>;
}

export function RecoveryOptions({claim,task,owner,role,review}:{
  review?: { href:string; assisted:boolean };
  claim:Claim;task:ReturnType<typeof claimTasks>[number];owner:string;role:Operator;
}) {
  const [open,show]=useState(false);
  const paths=recoveryPaths(task,claim.reasons);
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
    <button type="button" className={review ? "run-button" : "claim-button"} onClick={()=>show(true)}>{title}</button>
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
            {guided ? <>
              <p>{vocabulary.check.INBOUND_CONTROLS}</p>
              <small>AI guidance for this pattern · Confirm against the original files.</small>
            </> : claim.reasons.map(reason => <p key={reason}>{notes[reason]?.[2] ?? 'Verify the submission and intake responses before requesting a correction.'}</p>)}
          </div>
          <Link className="claim-button" to={review.href}>Open exception records</Link>
        </>}
        {paths.map(path=><article key={path.evidence}>
          <h3>{path.partner ? 'If confirmation is needed from ' + path.partner : 'Internal review'}</h3>
          <p>{path.next}</p>
          <div className="approval-evidence">
            <strong>Evidence to compare</strong>
            <p>{path.evidence}</p>
            <span>Claim revision {claim.version} · Receipt {claim.receipt.slice(0,8).toUpperCase()}</span>
            {claim.documents.map(d=><span key={d.id}>{d.kind} · {d.failed || d.responseFailed ? 'Failed' : d.sent ? 'Sent' : 'Queued'} · {d.id.slice(0,8).toUpperCase()}</span>)}
          </div>
          <strong>If unresolved</strong><p>{path.escalation}</p>
          <details><summary>Prepare {path.partner ?? 'internal'} follow-up</summary>
            <Draft path={path} owner={owner}/></details>
        </article>)}
        <strong>When evidence arrives</strong>
        <p>Match the reply to this receipt and the original request. Verify the source and rerun the affected check. If the reply conflicts or is overdue, keep the hold and escalate to the responsible team lead.</p>
      </section>
    </Drawer>
  </>;
}
