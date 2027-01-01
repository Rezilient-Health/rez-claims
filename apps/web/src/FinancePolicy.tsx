import {useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {useMutation,useQueryClient} from '@tanstack/react-query';
import {type Overview, PaymentSetupBoard, PaymentSetupCommand} from '@rez-claims/contracts';
import {useWorkspaceSubmit, immediateCommand} from './commandAccess.js';
import {usePaymentBoard} from './PaymentIntegrations.js';
import {money} from './demoModel.js';

const labels = ['Funding target','Refresh threshold','Protected reserve'];
function cents(value:string) {
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(value)) return NaN;
  const [whole, fraction='']=value.split('.');
  return Number(whole)*100+Number(fraction.padEnd(2,'0'));
}

export function FinancePolicy({disabled,employers}:{disabled:boolean; employers:Overview['financeEmployers']}) {
  const board=usePaymentBoard(['operations','payment-routing','finance']);
  const [params,setParams]=useSearchParams();
  const [saved,setSaved]=useState('');
  const routes=board.data?.rows.filter(r=>r.current && r.available && r.stripe?.refresh?.group &&
    r.stripe.refresh.formula==='restore' && r.capabilities.includes('funding')) ?? [];
  const [search,setSearch]=useState('');
  const names=new Map(employers?.map(g=>[g.id,g.name]));
  const options=routes.map(r=>{
    const group=r.stripe!.refresh!.group!;
    const payer=r.stripe!.payer;
    return {id:r.id,label:[payer,names.get(group)!==payer && names.get(group),group].filter(Boolean).join(' · '),
      suffix:r.stripe!.platformSuffix};
  });
  const unlinked=(employers ?? []).filter(g=>!routes.some(r=>r.stripe!.refresh!.group===g.id))
    .map(g=>({id:'group/'+g.id,label:[g.name,g.id].filter(Boolean).join(' · ')}))
    .sort((a,b)=>a.label.localeCompare(b.label));
  const id=params.get('connection') ?? params.get('employer') ?? (routes.length===1 ? routes[0]?.id : '');
  const row=routes.find(r=>r.id===id);
  const matches=(o:{id:string;label:string})=>o.label.toLowerCase().includes(search.trim().toLowerCase());
  const selected=[...options,...unlinked].find(o=>o.id===id);
  const visible=selected && matches(selected);
  const connected=options.filter(matches);
  const pending=unlinked.filter(matches);
  return <section className="panel finance-policy">
    <h2>Funding policy</h2>
    {board.isError ? <p role="alert">Unable to verify funding accounts. Refresh to retry.</p> :
      board.isPending ? <p>Checking funding accounts…</p> :
      <>
        <div className="policy-context">
          <div className="policy-picker">
            {options.length+unlinked.length>8 && <label>Find employer<input type="search" aria-label="Find employer by name or group ID"
              placeholder="Search name or group ID" value={search} onChange={e=>setSearch(e.target.value)}/></label>}
            <label>Employer group
              <select value={visible?id:''} onChange={e=>{
                const next=new URLSearchParams(params);
                next.delete('connection');
                next.delete('employer');
                next.set(e.target.value.startsWith('group/')?'employer':'connection',e.target.value);
                setParams(next);
                setSearch('');
                setSaved('');
              }}>
                <option value="" disabled>{connected.length+pending.length?'Choose an employer group':'No matching groups'}</option>
                {!!connected.length && <optgroup label="Funding configured">
                  {connected.map(o=><option key={o.id} value={o.id}>{o.label}{options.some(other=>other.id!==o.id && other.label===o.label)?' · …'+o.suffix:''}</option>)}
                </optgroup>}
                {!!pending.length && <optgroup label="Setup required">
                  {pending.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}
                </optgroup>}
              </select>
            </label>
          </div>
          {visible && row && <div>
            <small>{row.stripe!.offline?'Offline test':'Stripe sandbox'} · {row.organization}</small>
            <strong>Account …{row.stripe!.platformSuffix} · {row.stripe!.refresh!.policyRevision ? 'Revision '+row.stripe!.refresh!.policyRevision : 'Connection defaults'}</strong>
          </div>}
        </div>
        {!employers && <p role="status">Employer directory unavailable. Only verified funding connections are listed.</p>}
        {visible && !row && <p role="status">No active funding policy for {selected.label}. Integration needs to verify the payer connection in Connections setup.</p>}
        {!selected && id && <p role="status">Selected account unavailable. Choose a verified employer group.</p>}
        {visible && saved===id && <p role="status">Policy saved. Check the payer balance for updated availability.</p>}
        {row && <div className="policy-editor" hidden={!visible}><PolicyEditor key={row.id} row={row} disabled={disabled || board.isFetching}
          onSaved={()=>setSaved(row.id)} onEdit={()=>setSaved('')}/></div>}
      </>}
  </section>;
}

function PolicyEditor({row,disabled,onSaved,onEdit}:{row:PaymentSetupBoard[number];disabled:boolean;onSaved:()=>void;onEdit:()=>void}) {
  const policy=row.stripe!.refresh!;
  const original=[policy.target,policy.threshold,policy.reserve ?? 0];
  const [draft,setDraft]=useState<string[]>();
  const [revision,setRevision]=useState<number>();
  const [review,setReview]=useState(false);
  const values=draft ?? original.map(v=>(v/100).toFixed(2));
  const [target,threshold,reserve]=values.map(cents);
  const command=PaymentSetupCommand.safeParse({action:'set_funding_policy',account:row.account,connection:row.id,
    revision:row.revision,profileRevision:row.profileRevision,group:policy.group,policyRevision:revision,
    target,threshold,reserve,confirmed:true});
  const cache=useQueryClient();
  const submit=useWorkspaceSubmit();
  const save=useMutation({...immediateCommand,mutationFn:async (payload:PaymentSetupCommand)=>{
    const result=await submit('/api/payment-integrations',{method:'POST',
      headers:{'content-type':'application/json','x-synthetic-run':'1'},body:JSON.stringify(payload)});
    if(!result.ok) throw Error();
    const updated=PaymentSetupBoard.parse(await result.json()).find(r=>r.id===row.id);
    if(updated?.stripe?.refresh?.policyRevision!==(revision ?? 0)+1) throw Error();
  },onSuccess:()=>{setDraft(undefined);setReview(false);onSaved();},
  onSettled:()=>Promise.all(['payment-routing','payout'].map(name=>cache.invalidateQueries({queryKey:['operations',name]})))});
  const stale=!!draft && revision!==policy.policyRevision;
  const changed=values.some((v,i)=>cents(v)!==original[i]);
  const blocked=disabled || save.isPending || stale || !command.success || !changed || !!policy.open?.sending;
  return <>
    <div className="policy-fields">{labels.map((name,i)=><label key={name}>{name} (USD)
      {review ? <strong>{money(original[i]!)} → {money(cents(values[i]!))}</strong> :
        <input inputMode="decimal" value={values[i]} disabled={save.isPending || stale} onChange={e=>{
          if(!draft) setRevision(policy.policyRevision);
          setDraft(values.map((v,j)=>i===j?e.target.value:v));onEdit();save.reset();
        }}/>}
      <small>{['Refill to this balance.','Request funds below this balance.','Keep this much after payments.'][i]}</small>
    </label>)}</div>
    {stale ? <p role="alert">Another reviewer changed this policy. Discard edits to load the current amounts.</p> :
      draft && !command.success ? <p role="alert">Use positive target and nonnegative USD amounts with up to two decimals. Keep the reserve below the target and the threshold between them.</p> :
      policy.open?.sending ? <p role="status">Confirm the pending funding outcome before editing.</p> :
      <p>The next balance check updates this group’s internal funding request across runs. No employer notice is sent. Finance confirms test deposits separately.</p>}
    {save.isError && <p role="alert">Save could not be verified. Refresh and check the current revision before retrying.</p>}
    <div className="policy-actions">
      <button className="claim-button primary" disabled={blocked || save.isError}
        onClick={()=>{if(review && command.success)save.mutate(command.data);else setReview(true);}}>
        {review?'Confirm policy':'Review changes'}</button>
      {review && !stale && <button className="claim-button" disabled={save.isPending} onClick={()=>setReview(false)}>Edit</button>}
      {draft && <button className="claim-button" disabled={save.isPending} onClick={()=>{setDraft(undefined);setReview(false);save.reset();}}>Discard edits</button>}
    </div>
  </>;
}
