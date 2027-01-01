import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { PaymentSetupBoard } from '@rez-claims/contracts';
import { money } from './demoModel.js';

type Route = PaymentSetupBoard[number];
type Policy = NonNullable<NonNullable<Route['stripe']>['refresh']>;
type Entry = NonNullable<Policy['history']>[number];
type RequestRow = {
  route:Route;
  entry:Pick<Entry,'id'|'cents'|'deposit'|'reference'> & {at?:string};
  active:boolean;
  label:string;
  due?:string;
  href?:string;
};

function status(entry:Entry, open:Policy['open']) {
  if (entry.stage==='superseded') return 'Superseded';
  if (entry.deposit?.disputed) return 'Disputed';
  if (entry.deposit?.refunded) return 'Refund recorded';
  if (entry.stage==='confirmed') return entry.deposit?.cleared ? 'Cleared' : 'Awaiting clearance';
  if (open?.correctable) return 'Correction needed';
  return entry.stage==='sending' ? 'Verify deposit' : 'Requested';
}

export function FundingRequests({routes,sources,organization,unavailable}:{
  routes:PaymentSetupBoard; sources:Map<string,PaymentSetupBoard>; organization:string;
  unavailable:boolean;
}) {
  const [recent,setRecent]=useState(false);
  const [filter,setFilter]=useState('');
  const groups=new Map<string,RequestRow[]>();
  const seen=new Set<string>();
  let truncated=false;
  const currentRequests=new Map<string,{group:string; item:RequestRow}>();
  const matches=(group:string)=>group.toLowerCase().includes(filter.trim().toLowerCase());
  function add(group:string,item:RequestRow) {
    if(seen.has(item.entry.id)) return;
    seen.add(item.entry.id);
    if((!recent && !item.active) || !matches(group)) return;
    const items=groups.get(group) ?? [];
    items.push(item);
    groups.set(group,items);
  }
  for (const route of routes) {
    const source=route.stripe;
    const policy=source?.refresh;
    if (!source || !policy) continue;
    const key=['payer',route.organization,route.provisionedGroup,source.payer].join('/');
    if (organization && key!==organization) continue;
    const group=[source.payer,policy.group,route.organization].filter(Boolean).join(' · ');
    const accounts=sources.get(key) ?? [];
    const verified=accounts.some(a=>a.id===route.id) && accounts.filter(a=>a.account===route.account).length===1 &&
      policy.group===route.provisionedGroup;
    const href=verified ? '/operations?'+new URLSearchParams({tab:'Payments',view:'Finance',organization:key,ledger:route.account})+'#payer-account' : undefined;
    if (!policy.history || policy.history.length===50) truncated=true;
    const entries=policy.history ?? [];
    const open=policy.open;
    // The account-wide open request can outlive its connection's history window.
    // Prefer the actual request record and never infer an action link for a missing record.
    if(open) currentRequests.set(open.id,{group,item:{
      route,entry:{id:open.id,cents:open.cents,reference:null},active:true,
      label:'Verify request history',due:open.due,
    }});
    for(const entry of entries) {

      const current=open?.id===entry.id ? open : null;
      const label=status(entry,current);
      const active=entry.stage!=='superseded' && (entry.stage!=='confirmed' ||
        !!entry.deposit?.disputed || (!entry.deposit?.cleared && !entry.deposit?.refunded));
      add(group,{route,entry,active,label,due:current?.due,href});
    }
  }
  for (const {group,item} of currentRequests.values()) add(group,item);
  const count=[...groups.values()].flat().filter(item=>item.active).length;
  return <section className="panel request-board" aria-label="Funding requests">
    <div className="cash-tools">
      <div><h2>Funding requests{!unavailable &&  ' · '+count+' open'}</h2>
        <small>Internal Finance requests. Employer delivery is off.</small></div>
      {!unavailable && <>
        {(count>0 || recent || filter) && <input type="search" aria-label="Filter funding requests by employer or group ID"
          placeholder="Employer or group ID" value={filter} onChange={e=>setFilter(e.target.value)}/>}
        <button className="claim-button" aria-pressed={recent} onClick={()=>setRecent(!recent)}>
          {recent?'Show open only':'View recent requests'}
        </button>
      </>}
    </div>
    {unavailable ? <p role="status">Funding requests unavailable. Refresh Finance to verify.</p> : <>
      {truncated && <p role="status">Request history may be incomplete. Check the payer account for current funding activity.</p>}
      {!groups.size && (filter || recent) && <p role="status">{filter?'No matching requests.':'No recent requests.'}</p>}
      {[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([group,items])=>
        <section key={group} aria-label={group}>
          <h3>{group}</h3>
          {items.sort((a,b)=>(b.entry.at ?? '').localeCompare(a.entry.at ?? '')).map(({route,entry,label,due,href,active})=>
            <div className="request-line" key={entry.id}>
              <div><strong>{money(entry.cents)}</strong>
                <small>Request {entry.id.slice(0,8).toUpperCase()}{entry.at && ' · '+new Date(entry.at).toLocaleString()}</small>
                <small>{route.stripe!.offline?'Offline test':'Stripe sandbox'} · …{route.stripe!.platformSuffix}</small>
              </div>
              <div><strong>{label}</strong>
                {due && <small>{Date.parse(due)<Date.now()?'Follow-up overdue':'Follow up by'} · {new Date(due).toLocaleString()}</small>}
                {entry.deposit && <small>Net {money(entry.deposit.net)} · Fees {money(entry.deposit.fee)}</small>}
                {entry.reference && <small>{entry.reference}</small>}
              </div>
              {href ? <Link className="claim-button" to={href}>View account</Link> :
                active && <small>Ask Integration to verify the account.</small>}
            </div>)}
        </section>)}
    </>}
  </section>;
}
