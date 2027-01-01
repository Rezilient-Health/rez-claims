import { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PaymentSetupBoard } from '@rez-claims/contracts';
import { checkCommandAccess, VerificationError, immediateCommand, useWorkspaceSubmit } from './commandAccess.js';
import { money } from './demoModel.js';

type Route = PaymentSetupBoard[number];

export function useExpiredBalance(expires?: string) {
  const [expired, setExpired] = useState('');
  useEffect(() => {
    if (!expires) return;
    const timeout = setTimeout(() => setExpired(expires), Math.max(0, Date.parse(expires) - Date.now()));
    return () => clearTimeout(timeout);
  }, [expires]);
  return !!expires && (expired === expires || Date.parse(expires) <= Date.now());
}

export function PayerFunding({ route, claim, disabled }: {
  route: Route;
  claim?: { amount: number; dispatched: boolean };
  disabled: boolean;
}) {
  const submit = useWorkspaceSubmit();
  const cache = useQueryClient();
  const check = useMutation({
    ...immediateCommand,
    mutationFn: async () => {
      const response = await submit('/api/payment-integrations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-synthetic-run': '1' },
        body: JSON.stringify({
          action: 'balance', account: route.account, connection: route.id,
          revision: route.revision, profileRevision: route.profileRevision, confirmed: true,
        }),
      });
      if (!response.ok) { await checkCommandAccess(response); throw Error(); }
      PaymentSetupBoard.parse(await response.json());
    },
    onSettled: async () => {
      await Promise.all(['payment-routing','payout'].map(key =>
        cache.invalidateQueries({ queryKey: ['operations', key] })));
    },
  });
  const source = route.stripe;
  const position = source?.position;
  const expired = useExpiredBalance(position?.expires);
  const monitor = source?.refresh?.monitor;
  const oldMonitor = useExpiredBalance(monitor?.at && new Date(Date.parse(monitor.at)+120000).toISOString());
  if (!source) return null;
  const fresh = position?.fresh && !expired && !check.isError && !check.isPending;
  const available = fresh && !position.unknown ? source.available : null;
  const observedCash = fresh ? position.cash :
    monitor?.state === 'current' && !oldMonitor && monitor.at ? monitor.cash : undefined;
  const protectedAmount = source.refresh?.reserve;
  const lastCash = observedCash == null && position && !fresh;
  const uncertain = claim && position && position.unknown > 0;
  const canRefresh = !claim || claim.dispatched || !!source.events.length;
  const preview = claim && !claim.dispatched && !source.events.length;
  const after = preview && available !== null ? available - (source.bound ? 0 : claim.amount) : null;
  return <>
  <section className="payer-funding" aria-label="Payer funding">
    <div><strong>{source.payer} · {source.offline ? 'Offline test' : 'Stripe sandbox'} · …{source.platformSuffix}</strong>
      {canRefresh && route.current && route.available && <button className="claim-button" disabled={disabled || check.isPending}
        onClick={() => check.mutate()}>Check payer balance</button>}
    </div>
    <dl aria-live="polite">
      {claim && <>
        <div><dt>{source.offline ? 'Test balance' : 'Stripe balance'}{lastCash && ' at last check'}</dt><dd>{lastCash ? money(position.cash) : observedCash == null ? 'Unverified' : money(observedCash)}</dd></div>
        <div><dt>Protected reserve</dt><dd>{protectedAmount == null ? '—' : money(protectedAmount)}</dd></div>
        <div><dt>Reserved for claims{position && !fresh && ' at last check'}</dt><dd>{position ? money(position.reserved) : 'Unverified'}</dd></div>
        {uncertain && <div><dt>Unconfirmed transfers</dt><dd>{money(position.unknown)}</dd></div>}
      </>}
      <div><dt>{claim ? 'Available for claims' : 'Available at last check'}</dt><dd>{available === null ? 'Unverified' : money(available)}</dd></div>
      {claim && <div><dt>Claim amount</dt><dd>{money(claim.amount)}</dd></div>}
      {preview && <div><dt>{after !== null && after < 0 ? 'Funding needed' : 'Projected after transfer'}</dt>
        <dd>{after === null ? '—' : money(Math.abs(after))}</dd></div>}
    </dl>
    {uncertain && <small role="status">Finance must verify the existing transfer before funds can be used. Do not resend payment.</small>}
    {claim && !fresh && <small>{observedCash != null && monitor?.at && <>Balance observed {new Date(monitor.at).toLocaleString()} before reservations. </>}Check the payer balance to verify current reservations and available funds.</small>}
    {position && <>
      <small>Checked {new Date(position.observed).toLocaleString()} · {expired ? 'Refresh required' : position.unknown ? 'Transfer outcome unconfirmed' : 'Payer account'}</small>
      <details>
        <summary>Funding breakdown</summary>
        <dl>
          {([['Cleared balance',position.cash],['Pending deposits',position.pending],
            ['Protected reserve',source.refresh?.reserve ?? null],['Reserved',position.reserved],['Committed',position.committed],['Settled',position.settled],
            ['Returned',position.returned],['Unconfirmed',position.unknown]] as const).map(([label,cents]) =>
              <div key={label}><dt>{label}</dt><dd>{cents === null ? '—' : money(cents)}</dd></div>)}
        </dl>
        <small>Available funds exclude untransferred reservations and the protected reserve. Pending deposits cannot fund claims.</small>
      </details>
    </>}
    {check.isError ? <p role="alert">{check.error instanceof VerificationError ? check.error.message : 'Balance unavailable. Check again.'}</p> :
      preview && <small>Reservation holds funds locally. Only the transfer reduces the payer balance.</small>}
  </section>
  {!claim && <RefreshRequest route={route} disabled={disabled || check.isPending || check.isError}/> }
  </>;
}


export function RefreshRequest({route,disabled}:{route:Route;disabled:boolean}) {
  const source = route.stripe;
  const policy = source?.refresh;
  const open = policy?.open;
  const monitor = policy?.monitor;
  const old = useExpiredBalance(monitor?.at && new Date(Date.parse(monitor.at)+120000).toISOString());
  const [expanded, show] = useState('');
  const [review, select] = useState<string>();
  const [watch, track] = useState<{key:string; count:number}>();
  const key = [route.account,route.id,route.revision,route.profileRevision,open?.id,open?.cents].join('/');
  const approval = key + (open?.correctable ? '/correction' : '/initial');
  const expired = useExpiredBalance(source?.position?.expires);
  const submit = useWorkspaceSubmit();
  const cache = useQueryClient();
  const request = useMutation({
    ...immediateCommand,
    mutationFn: async () => {
      if (!open || (open.sending && !open.correctable) || !open.allowed || review!==approval || disabled || expired) throw Error();
      track({key,count:0});
      const response = await submit('/api/payment-integrations',{
        method:'POST',headers:{'content-type':'application/json','x-synthetic-run':'1'},
        body:JSON.stringify({action:'refresh_funds',account:route.account,connection:route.id,
          revision:route.revision,profileRevision:route.profileRevision,confirmed:true,
          request:open.id,cents:open.cents,...(open.correctable && {correctRejected:true})}),
      });
      if (!response.ok) throw Error();
      PaymentSetupBoard.parse(await response.json());
    },
    onSettled:async()=>{
      select(undefined);
      await Promise.all(['payout','payment-routing'].map(key=>cache.invalidateQueries({queryKey:['operations',key]})));
    }
  });
  // Only follow a submission from this view. A balance check can recover a
  // delayed receipt by reference. It cannot submit the funding command.
  const receipt = useMutation({
    ...immediateCommand,
    mutationFn: async () => {
      const response = await submit('/api/payment-integrations', {
        method:'POST', headers:{'content-type':'application/json','x-synthetic-run':'1'},
        body:JSON.stringify({action:'balance',account:route.account,connection:route.id,
          revision:route.revision,profileRevision:route.profileRevision,confirmed:true}),
      });
      if (!response.ok) throw Error();
      PaymentSetupBoard.parse(await response.json());
    },
    onError: () => track(undefined),
    onSettled: () => Promise.all(['payout','payment-routing'].map(
      name => cache.invalidateQueries({queryKey:['operations',name]}))),
  });
  const attempt = watch?.key===key ? watch.count : undefined;
  const checking = attempt!==undefined && (attempt<3 || receipt.isPending) &&
    open?.sending && !open.correctable && route.current && source?.enabled;
  const lookup = receipt.mutate;
  useEffect(() => {
    if (!checking || disabled || receipt.isPending || request.isPending || attempt===undefined) return;
    const timer = setTimeout(() => {
      track({key,count:attempt+1});
      lookup();
    }, 3000 * (attempt+1));
    return () => clearTimeout(timer);
  },[checking,disabled,receipt.isPending,request.isPending,attempt,key,lookup]);
  if (!source || !policy || !route.current) return null;
  const stale = expired || source.available===null || disabled;
  const deposit = policy.deposit;
  const shortage = source.position?.shortage;
  const exceedsLimit = open && policy.limit && open.cents > policy.limit;
  return <section className="refresh-request" aria-label="Payer replenishment">
    <strong>{source.payer} funding policy</strong>
    {!!policy.reserve && <p>Protected reserve · {money(policy.reserve)}</p>}
    {monitor && <div className="funding-observation" role="status">
      {old || monitor.state==='unavailable' ? 'Automatic check unavailable. Check the payer balance before continuing.' :
        monitor.state==='checking' ? 'Checking funding…' : <>
          <strong>{source.offline ? 'Offline balance' : 'Stripe balance'} · {money(monitor.cash!)}</strong>
          <small>Checked automatically at {new Date(monitor.at!).toLocaleTimeString()} · Before local reservations</small>
          {monitor.state==='held' ? <span>{source.events.at(-1)?.stage==='sending' ?
            'Finance must verify the transfer outcome before another request can be calculated.' :
            'Funding calculation paused. Verify pending activity and deposit evidence.'}</span> :
            !open && <span>No funding request needed.</span>}
        </>}
    </div>}
    {policy.formula==='shortfall' ? <p>Request only the amount needed to cover the shortfall.</p> :
      <p>Target {money(policy.target)} · Refresh below {money(policy.threshold)} or if the claim exceeds available funds.</p>}
    {policy.lastReference && deposit && <>
      <p>{deposit.disputed ? 'Deposit disputed' : deposit.refunded ? 'Deposit refund recorded' :
        deposit.cleared ? 'Test funding confirmed' : 'Awaiting deposit clearance'} · {policy.lastReference}</p>
      <p>Original net {money(deposit.net)} · Fees {money(deposit.fee)}
        {deposit.refunded > 0 && ' · Refunded '+money(deposit.refunded)}</p>
      {deposit.disputed && <p role="status">Finance must verify the dispute with Stripe. Payment remains on hold.</p>}
    </>}
    {policy.lastReference && !deposit && <p>Check the payer balance to verify deposit {policy.lastReference}.</p>}
    {open && <>
      <strong>Funding request · {money(open.cents)}</strong>
      <small>Internal request only. No notice sent to the employer.</small>
      {!stale && !open.sending && !!shortage && shortage < open.cents &&
        <p>{money(shortage)} covers the shortfall. The remaining {money(open.cents-shortage)} restores the available balance.</p>}
      <p>{open.id.slice(0,8).toUpperCase()} · {open.recipients.join(', ')} · Due {new Date(open.due).toLocaleString()}</p>
      {open.correctable && <p role="status">Stripe rejected the original request before processing. Review the corrected request once before resubmitting.</p>}
      {open.sending && !open.correctable ? <p role="status">Deposit unconfirmed. {checking ? 'Checking for the original receipt. No new funding will be sent.' : 'Select Check payer balance to look up the original request. If it remains unconfirmed, Finance must verify the request in Stripe. Do not resend.'}</p> :
       exceedsLimit ? <p role="status">Above the {money(policy.limit!)} sandbox limit. Finance must verify cleared deposits or obtain revised funding authority. Do not split this request.</p> :
       !open.allowed ? <p>Finance must verify the approved limit, connection and signing authority.</p> :
       stale ? <p>Check the payer balance before confirming this request.</p> :
       review === approval ? <>
        <p>Fund {source.payer} · …{source.platformSuffix} with {money(open.cents)} using {source.offline ? 'offline test funds' : 'the Stripe test card'}? Fees may reduce the cleared balance. This does not pay a claim.</p>
        <button className="claim-button primary" disabled={request.isPending} onClick={()=>request.mutate()}>{open.correctable ? 'Confirm corrected funding' : 'Confirm test funding'}</button>
        <button className="claim-button" disabled={request.isPending} onClick={()=>select(undefined)}>Cancel</button>
       </> : <button className="claim-button primary" disabled={request.isPending} onClick={()=>select(approval)}>Review funding request</button>}
    </>}
    {policy.history && <>
      <button className="claim-button" aria-expanded={expanded===route.id}
        onClick={()=>show(expanded===route.id?'':route.id)}>
        {expanded===route.id?'Hide funding history':'Funding history'}
      </button>
      {expanded===route.id && <div className="funding-history" aria-label="Funding history" role="region">
        {!policy.history.length && <p>No funding requests recorded.</p>}
        {policy.history.length===50 && <small>Latest 50 requests</small>}
        {policy.history.map(row=><article key={row.id}>
          <strong>{money(row.cents)} · {({requested:'Requested',sending:'Awaiting confirmation',
            superseded:'Superseded',confirmed:'Confirmed'})[row.stage]}</strong>
          <span>{row.automated?'Automation':'Finance'} · {new Date(row.at).toLocaleString()}</span>
          <span>Request {row.id.slice(0,8).toUpperCase()} · {money(row.available)} available at request</span>
          {row.reference && <span>{row.reference} · {row.deposit?.disputed?'Disputed':row.deposit?.cleared?'Cleared':'Pending verification'}</span>}
          {row.deposit && <span>Net {money(row.deposit.net)} · Fees {money(row.deposit.fee)}
            {!!row.deposit.refunded && ' · Refunded '+money(row.deposit.refunded)}</span>}
        </article>)}
      </div>}
    </>}
    {request.isError && watch?.key===key && !open?.sending && <p role="alert">Funding could not be verified. Check the balance and original request before continuing.</p>}
  </section>;
}
