import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AmountBoard, type AmountCommand, type AmountRule, type Operator } from '@rez-claims/contracts';
import { useWorkspaceSubmit, useWorkspaceEvidence } from './commandAccess.js';
import { money } from './demoModel.js';

function RuleEditor({group,rule,busy,save}:{group:string;rule:AmountRule|undefined;busy:boolean;save:(command:AmountCommand)=>void}) {
  const [threshold,amount] = useState(rule ? (rule.threshold/100).toFixed(2) : '');
  const [basis,setBasis] = useState<AmountRule['basis']>(rule?.basis ?? 'approved');
  const [recipient,sendTo] = useState<AmountRule['recipient']>(rule?.recipient ?? 'finance');
  const [enabled,enable] = useState(rule?.enabled ?? true);
  const [review,confirm] = useState(false);
  const cents = /^\d{1,10}(\.\d{1,2})?$/.test(threshold) ? Math.round(Number(threshold)*100) : 0;
  const unchanged = rule && rule.threshold===cents && rule.basis===basis && rule.recipient===recipient && rule.enabled===enabled;
  return <>
    <div className="op-fields daily-filters" onChange={()=>confirm(false)}>
      <label>Amount basis<select value={basis} onChange={e=>setBasis(e.target.value as AmountRule['basis'])}>
        <option value="approved">Approved amount</option><option value="billed">Billed amount</option>
      </select></label>
      <label>Notify at or above (USD)<input inputMode="decimal" value={threshold} onChange={e=>amount(e.target.value)}/></label>
      <label>Internal inbox<select value={recipient} onChange={e=>sendTo(e.target.value as AmountRule['recipient'])}>
        <option value="finance">Finance</option><option value="admin">Operations admin</option>
      </select></label>
      <label>Notifications<select value={enabled?'on':'off'} onChange={e=>enable(e.target.value==='on')}>
        <option value="on">Enabled</option><option value="off">Disabled</option>
      </select></label>
    </div>
    <div className="op-line">
      {review ? <>
        <span>{group} · {enabled ? 'Notify '+(recipient==='finance'?'Finance':'Operations admin')+' once per claim at '+money(cents)+' or more '+basis+' including existing claims.' : 'Stop new alerts and keep history.'}</span>
        <button disabled={busy} className="claim-button" onClick={()=>confirm(false)}>Cancel</button>
        <button disabled={busy} className="run-button" onClick={()=>save({
          action:'configure',confirmed:true,group,revision:(rule?.revision ?? 0)+1,threshold:cents,basis,recipient,enabled,
        })}>Confirm alert rule</button>
      </> : <>
        <span>{threshold && !cents ? 'Enter a positive USD amount with up to two decimal places.' : rule ? 'Revision '+rule.revision : 'No alert rule saved'}</span>
        <button disabled={busy||!cents||!!unchanged} className="claim-button" onClick={()=>confirm(true)}>Review alert rule</button>
      </>}
    </div>
  </>;
}

export function AmountAlerts({role}:{role:Operator}) {
  const submit = useWorkspaceSubmit();
  const {read} = useWorkspaceEvidence();
  const [group,choose] = useState('');
  const [limit,show] = useState(10);
  async function request(command:AmountCommand,signal?:AbortSignal) {
    const result = await submit('/api/amount-alerts',{method:'POST',cache:'no-store',signal:signal??null,
      headers:{'Content-Type':'application/json','X-Synthetic-Run':'1'},body:JSON.stringify(command)});
    if (!result.ok) throw Error('Alert history unavailable');
    return AmountBoard.parse(await result.json());
  }
  const board = useQuery({queryKey:['amount-alerts',role],retry:false,
    queryFn:async({signal})=>{
      const response = await read('/api/amount-alerts',{signal,cache:'no-store'});
      if (!response.ok) throw Error('Alert history unavailable');
      const current = AmountBoard.parse(await response.json());
      return current.rules.some(rule=>rule.enabled) ? request({action:'refresh'},signal) : current;
    }});
  const save = useMutation({mutationFn:(cmd:AmountCommand)=>request(cmd),retry:false,
    onSuccess:async()=>{await board.refetch();}});
  const data = board.isError ? undefined : board.data;
  const rule = data?.rules.find(r=>r.group===group);
  const history = data?.delivered.filter(e=>!group || e.notice.group===group) ?? [];
  return <section className="panel" aria-label="High-dollar notifications">
    <div className="tools"><h2>High-dollar notifications</h2>
      <button className="claim-button" disabled={board.isFetching||save.isPending} onClick={()=>{save.reset();void board.refetch();}}>Refresh alerts</button>
    </div>
    <p>Internal inbox only. Refresh checks all runs against current rules. Alerts never approve payment or contact an employer.</p>
    {(board.isError||save.isError) && <p role="alert">Could not verify the latest alert rules. Refresh alerts before trying again.</p>}
    {data && role!=='admin' && <div className="op-fields daily-filters">
      <label>Alert employer group<select value={group} onChange={e=>{choose(e.target.value);show(10);}}>
        <option value="">All groups</option>
        {data.groups.map(g=><option key={g.id} value={g.id}>{[g.name,g.id].filter(Boolean).join(' · ')}</option>)}
      </select></label>
    </div>}
    {data?.groups.some(g=>g.id===group) && !save.isError &&
      <RuleEditor key={group+':'+rule?.revision} group={group} rule={rule} busy={board.isFetching||save.isPending} save={save.mutate}/>}
    {data && <div className="op-line"><strong>Inbox history · {history.length}</strong>
      {!history.length && <span>No matching notifications</span>}</div>}
    {history.slice(0,limit).map(({notice:n,at})=><div className="op-line" key={[n.group,n.claim,n.revision].join(':')}>
      <span>{n.group} · {money(n.amount)} {n.basis}<br/>
        <small>{n.recipient==='finance'?'Finance':'Operations admin'} · {new Date(at).toLocaleString()} · Rule {n.revision} · {money(n.threshold)}</small></span>
      <Link className="claim-button" to={'/runs?batch='+n.batch+'&claim='+n.claim}>Claim {n.claim.slice(0,8).toUpperCase()}</Link>
    </div>)}
    {history.length>limit && <button className="claim-button" onClick={()=>show(limit+10)}>Show more notifications</button>}
  </section>;
}
