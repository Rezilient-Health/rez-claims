import { test } from 'node:test';
import assert from 'node:assert/strict';
import { payerPosition } from '@rez-claims/domain';

const policy = {initial:50000,target:20000,threshold:1000,formula:'restore' as const,maxAgeMs:1000,
  recipients:['finance'], approvals:2,noticeMs:300};
const reserved = {account:'A',claim:'one',cents:12500,state:'reserved' as const};
const input = {account:'A',cash:20000,observed:500,now:1000,policy,pending:0,demand:12500,
  firstDeposit:false,obligations:[reserved]};

test('only unposted reservations reduce cleared cash and pending deposits cannot cover a shortfall',()=>{
  const summary=payerPosition({...input,obligations:[reserved,
    {...reserved,claim:'two',state:'committed'},{...reserved,claim:'three',state:'settled'},
    {...reserved,claim:'four',state:'returned'}]});
  assert.equal(summary.available,7500);
  assert.equal(summary.shortage,5000);
  assert.equal(summary.request,12500);
  assert.equal(summary.due,1300);
  assert.equal(payerPosition({...input,policy:{...policy,formula:'shortfall'}}).request,5000);
  assert.equal(payerPosition({...input,firstDeposit:true,cash:0,obligations:[]}).request,50000);
  const pending=payerPosition({...input,pending:25000});
  assert.equal(pending.request,null);
  assert.equal(pending.available,7500);
  assert.equal(pending.shortage,5000);
});
test('unknown postings and stale observations block even when the displayed cash is sufficient',()=>{
  for(const data of [{now:1501},{obligations:[{...reserved,state:'unknown' as const}]}]){
    const result=payerPosition({...input,cash:100000,...data});
    assert.equal(result.available,null);
    assert.equal(result.request,null);
  }
});
test('reject mixed employers, duplicate claims, unsafe amounts, future evidence and ambiguous policy',()=>{
  for(const data of [{obligations:[reserved,reserved]},{account:'B'},{cash:1.5},{now:499},
     {demand:Number.MAX_SAFE_INTEGER,cash:0},{policy:{...policy,approvals:0}},
     {policy:{...policy,recipients:[]}}]){
    assert.throws(()=>payerPosition({...input,...data}));
  }
});

test('WakeMed replenishes below the minimum or when an approved claim exceeds available funds',()=>{
  const forecast = (cash:number,demand=12500) => payerPosition({...input,obligations:[],cash,demand,
    firstDeposit:true,policy:{...policy,initial:1000000,target:1000000,threshold:250000}}).request;
  assert.equal(forecast(0),1000000);
  assert.equal(forecast(249999),750001);
  assert.equal(forecast(250000),0);
  assert.equal(forecast(380000,400000),620000);
  assert.equal(forecast(380000,1100000),720000);
  assert.equal(forecast(1000000),0);
});
