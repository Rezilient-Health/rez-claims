import assert from 'node:assert/strict';
import {test} from 'node:test';
import {stripeOperations} from '@rez-claims/integrations';

const platform='acct_Platform1';
const request=crypto.randomUUID();
const reference='pi_Original';
function inspect(change: Record<string,unknown>={}, posting:Record<string,unknown>={},
  intent:Record<string,unknown>={}, owner=platform) {
  const adapter=stripeOperations({
    platform, reference:crypto.randomUUID(),account:'acct_Recipient1',testBank:'ba_Example1',
    key:'sk_test_'+'x'.repeat(24), email:'fixture@example.com'
  },12500,async (target,options)=>{
    assert.equal(options?.body,undefined);
    assert.equal(options?.method??'GET','GET');
    assert.equal(new Headers(options?.headers).has('Stripe-Account'),false);
    const url=new URL(String(target));
    if (url.pathname==='/v1/account') return Response.json({object:'account',id:owner});
    assert.equal(url.pathname,'/v1/payment_intents/'+reference);
    assert.equal(url.searchParams.get('expand[]'),'latest_charge.balance_transaction');
    return Response.json({object:'payment_intent',id:reference,livemode:false,status:'succeeded',
      currency:'usd',amount:13000,amount_received:13000,metadata:{funding:request},
      latest_charge:{object:'charge',id:'ch_One',payment_intent:reference,status:'succeeded',
        paid:true,captured:true,amount_captured:13000,amount:13000,currency:'usd',livemode:false,
        disputed:false,refunded:false,amount_refunded:0,balance_transaction:{
          object:'balance_transaction',source:'ch_One',id:'txn_One',currency:'usd',type:'charge',
          amount:13000,net:12593,fee:407,status:'available',...posting},...change},...intent});
  });
  return adapter.readDeposit(request,reference,13000);
}
test('deposit evidence separates pending, cleared, refunded and disputed funds without issuing a charge',async()=>{
  assert.deepEqual(await inspect(),{posting:'txn_One',net:12593,fee:407,refunded:0,cleared:true,disputed:false});
  assert.equal((await inspect({}, {status:'pending'})).cleared,false);
  assert.equal((await inspect({amount_refunded:125})).refunded,125);
  assert.equal((await inspect({amount_refunded:13000,refunded:true})).refunded,13000);
  assert.equal((await inspect({disputed:true})).disputed,true);
});
test('reject mismatched payer, refresh, charge, posting, currency, fee and environment',async()=>{
  await assert.rejects(inspect({},{},{},'acct_Another1'));
  for(const change of [{paid:false},{currency:'eur'},{amount_refunded:-1},{refunded:true},
    {livemode:true},{payment_intent:'pi_Other'},{amount_captured:12000},{balance_transaction:null}])
    await assert.rejects(inspect(change));
  for(const change of [{source:'ch_Other'},{net:13000},{currency:'eur'},{status:'unknown'},{fee:-1}])
    await assert.rejects(inspect({},change));
  for(const change of [{metadata:{funding:'other'}},{livemode:true},{id:'pi_Other'},{amount:100}])
    await assert.rejects(inspect({},{},change));
});

test('test refresh distinguishes corrected parameters, dynamic methods and no redirect or automatic retry',async()=>{
  let posts=0;
  const adapter=stripeOperations({
    platform,reference:crypto.randomUUID(),account:'acct_Recipient1',testBank:'ba_Example1',
    key:'sk_test_'+'x'.repeat(24),email:'fixture@example.com'
  },12500,async(target,options)=>{
    const path=new URL(String(target)).pathname;
    if(path==='/v1/account') return Response.json({object:'account',id:platform});
    if(path==='/v1/accounts/acct_Recipient1') return Response.json({object:'account',id:'acct_Recipient1',
      email:'fixture@example.com',capabilities:{transfers:'active'},settings:{payouts:{schedule:{interval:'manual'}}}});
    if(path==='/v1/balance') return Response.json({object:'balance',livemode:false,available:[{currency:'usd',amount:0}]});
    if(path==='/v1/payment_intents/search') return Response.json({object:'search_result',has_more:false,data:[{},{}]});
    assert.equal(path,'/v1/payment_intents');
    assert.equal(new Headers(options?.headers).get('Idempotency-Key'),'refresh-'+request+(posts===0?'':'-dynamic-v1'));
    assert(options?.body instanceof URLSearchParams);
    assert.deepEqual(Object.fromEntries(options.body),{amount:'1000000',currency:'usd',confirm:'true',
      payment_method:'pm_card_bypassPending','automatic_payment_methods[enabled]':'true',
      'automatic_payment_methods[allow_redirects]':'never','metadata[funding]':request});
    posts++;
    if(posts===1) return Response.json({}, {status:400});
    if(posts===2) throw Error('timeout');
    return Response.json({object:'payment_intent',id:reference,livemode:false,status:'succeeded',
      currency:'usd',amount:1000000,amount_received:1000000,metadata:{funding:request}});
  });
  await assert.rejects(adapter.lookupFunding(request,1000000),/UNVERIFIED/);
  await assert.rejects(adapter.fund(1000000,{id:request,cash:100}),/ALREADY_FUNDED/);
  assert.equal(posts,0);
  const submit=()=>adapter.fund(1000000,{id:request,cash:0,...(posts>0 && {correctRejected:true as const})});
  await assert.rejects(submit(),/PROVIDER_UNAVAILABLE/);
  assert.equal(posts,1);
  await assert.rejects(submit(),/timeout/);
  assert.equal(posts,2);
  assert.equal(await submit(),reference);
  assert.equal(posts,3);
});
