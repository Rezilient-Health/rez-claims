import { MixedResponse, replyText } from './MixedResponse.js';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { useQueryClient, useMutation } from '@tanstack/react-query';
import { requestOwner, type MixedCommand, type MixedWork, type MixedRequest } from '@rez-claims/contracts';
import { useWorkspaceSubmit } from './commandAccess.js';

export const task = {
  verify_site:'Check service site',
  verify_route:'Verify plan route',
  verify_rate:'Verify schedule entry',
  verify_policy:'Confirm zero-payment policy',
};
export const teams = {admin:'Admin',benefits:'Benefits',finance:'Finance',pricing:'Pricing'};

export function MixedFollowup({work,receipt,claim,recipient}: {work:MixedWork;receipt:string;claim:string;recipient:boolean}) {
  const submit = useWorkspaceSubmit();
  const cache = useQueryClient();
  const [selected,choose] = useState<MixedRequest['action']>();
  const [confirmed,confirm] = useState(false);
  const action = work.options.length === 1 ? work.options[0] : selected;
  const current = work.requests.find(r=>r.current);
  const refresh = async () => {
    await Promise.all(['received-file','mixed-queue'].map(key=>cache.invalidateQueries({queryKey:[key]})));
  };
  const save = useMutation({
    retry:false,
    mutationFn: async (command:MixedCommand) => {
      const response = await submit('/api/mixed-queue',{
        method:'POST',headers:{'Content-Type':'application/json','X-Synthetic-Run':'1'},
        body:JSON.stringify(command),
      });
      if (!response.ok || !(await response.json()).recorded) throw Error('Unverified request');
    },
    onSuccess:refresh,
  });
  return <section className="receipt-site" aria-label="Specialist follow-up">
    {current ? <div className="mixed-pending" role="status">
      <strong>{teams[work.team]} · {task[current.action]}</strong>
      <span>Requested by {teams[current.by]} · {new Date(current.at).toLocaleString()}</span>
      {recipient && current.action === 'verify_site' && <span>Check the date and site on the encounter record. Use Correct service site below only if the record supports a change.</span>}
      {recipient && current.action === 'verify_policy' && <span>Obtain the written plan provision for this service date. A zero allowance alone cannot confirm the policy.</span>}
      {recipient && current.action === 'verify_rate' && <Link className="claim-button" to="/operations?tab=Reference%20data">Check Reference data</Link>}
      {recipient && current.action === 'verify_route' && <Link className="claim-button" to="/operations?tab=Employers">Check employer routes</Link>}
      <span>Payment stays on hold until the source is verified and the claim is rechecked.</span>
      <MixedResponse key={current.id+current.replies.length} claim={claim} receipt={receipt} work={work} request={current} disabled={save.isPending||save.isError} onSave={cmd=>save.mutate(cmd)} />
      {save.isError && <button className="claim-button" onClick={async()=>{await refresh();save.reset();}}>Evidence changed or unavailable · Refresh</button>}
    </div> : work.options.length > 0 && <fieldset disabled={save.isPending || save.isSuccess}>
      <legend>Request verification</legend>
      {work.options.length > 1 ? <label>What needs verification?
        <select value={selected ?? ''} onChange={e=>{
          choose(work.options.find(value=>value===e.target.value)); confirm(false);
        }}>
          <option value="">Select a follow-up</option>
          {work.options.map(value=><option key={value} value={value}>{task[value]} · {teams[requestOwner(value)]}</option>)}
        </select>
      </label> : action && <strong>{task[action]}</strong>}
      <label className="site-confirm">
        <input type="checkbox" checked={confirmed} disabled={!action}
          onChange={event=>confirm(event.target.checked)} />
        <span>I reviewed the flagged service lines and confirm this request.</span>
      </label>
      <button type="button" className="run-button" disabled={!action || !confirmed || save.isError}
        onClick={()=>action && confirmed && save.mutate({
          receipt, claim, action, confirmed:true, fingerprint:work.fingerprint,
        })}>{action ? 'Send to '+teams[requestOwner(action)] : 'Send request'}</button>
      {save.isError && <>
        <span role="alert">Could not verify this request. Check the latest evidence before trying again.</span>
        <button type="button" className="claim-button" onClick={async()=>{
          confirm(false); await refresh(); save.reset();
        }}>Refresh evidence</button>
      </>}
    </fieldset>}
    <FollowupHistory entries={work.requests} />
  </section>;
}

export function FollowupHistory({entries}:{entries:MixedWork['requests']}) {
  return <div className="receipt-site">
    {entries.length>0 && <details>
      <summary>Follow-up history · {entries.length}</summary>
      {entries.map(entry=><div key={entry.id}>
        <b>{entry.outcome} · {entry.current ? 'Current' : 'Earlier evidence'}</b>
        <span>{task[entry.action]} · {teams[entry.by]} → {teams[requestOwner(entry.action)]}</span>
        <small>{new Date(entry.at).toLocaleString()} · Review confirmed</small>
        {entry.replies.map(r=><small key={r.id}>{teams[r.by]} · {new Date(r.at).toLocaleString()} · {replyText(r.decision)}</small>)}
      </div>)}
    </details>}
  </div>;
}
