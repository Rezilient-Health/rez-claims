import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createLocalClaims, paymentRuntime } from '@rez-claims/db';
import { stripeOperations } from '@rez-claims/integrations';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';

import { wire } from './operations-stripe-drill.mjs';

// Disposable database and GET-only in-process transport. No provider credentials.
const env = {
  CLAIMS_FUNDING_MONITOR: 'on',
  CLAIMS_PAYMENT_REGISTRY: 'sandbox',
  CLAIMS_MANAGED_TEST: 'on',
  CLAIMS_ENV: 'local',
  CLAIMS_DATA_MODE: 'synthetic',
  CLAIMS_OPERATIONS_STRIPE: 'test',
};
const scope = { organization: 'SYN-TEST', group: 'SYN-GROUP' };
const staff = (role) => ({
  role,
  employeeId: randomUUID(),
  workspaceKey: randomUUID(),
  expiresAt: Date.now() + 180000,
});

await browserSandbox(lab=>stage(lab,1,async ({ids:[batch],store})=>{
  const c=(await store.list(undefined,batch))[0].claims.find(c=>c.scenario==='professional');
  const sandboxOperator=randomUUID();
  const grant={...scope,sandboxOperator,claim:c.id,batch,schedule:c.review.schedule,
    amount:c.review.total,billingNpi:c.submission.billingNpi,payer:'WakeMed',
    fundingPolicy:{initial:1000000,target:1000000,threshold:250000,formula:'restore',maxAgeMs:120000,
      approvals:1,noticeMs:3600000,recipients:['finance'],sandboxLimit:1000000},
    authorized:true,key:'sk_test_'+'x'.repeat(24),email:'fixture@rezilienthealth.com',
    platform:'acct_Platform1',account:'acct_Recipient1',testBank:'ba_Example1'};
  const mock=wire(grant);
  let fail=false,writes=0;
  const read=async (url,opts)=>{
    if ((opts.method??'GET')!=='GET') { writes++; throw Error('unexpected mutation'); }
    if (fail) throw Error('offline');
    return mock.send(url,opts);
  };
  const registry=await paymentRuntime(env,lab.url,scope,()=>({...scope,accounts:[batch]}),undefined,{
    read:()=>grant,open:(cfg,cents)=>({...stripeOperations(cfg,cents,read),offline:true})});
  const local=createLocalClaims(lab.url,undefined,false,registry);
  const api=await operatorLab(local,sandboxOperator);
  const finance={...staff('finance'),employeeId:sandboxOperator};
  const admin={...staff('admin'),employeeId:sandboxOperator};
  const active=async (person=finance)=>(await registry.access(person,async()=>true)).find(r=>r.stripe);
  const ledger=async()=> (await active()).stripe.refresh;
  try {
    await api.run('reviewer',{id:c.id,version:c.version,action:'approve'});
    await registry.monitorFunding();
    assert.equal((await ledger())?.monitor,undefined);
    for (const action of ['connect','test','verify','select']) {
      const row=await active();
      await registry.access(action==='verify'?finance:admin,async()=>true,{
        account:batch,connection:row.id,revision:row.revision,profileRevision:row.profileRevision,
        action,confirmed:true,...(action==='verify'?{automatic:true}:{})});
    }
    mock.funds=250000;
    await registry.monitorFunding();
    assert.equal((await ledger()).monitor.state,'current');
    assert.equal((await ledger()).history.length,0);
    mock.funds--;
    await Promise.all([registry.monitorFunding(),registry.monitorFunding()]);
    const {open,history}=await ledger();
    assert.equal(open.cents,750001);
    assert.equal(open.allowed,true);
    assert.equal(history.length,1);
    assert.equal(history[0].automated,true);
    assert.equal(history[0].available,249999);
    assert.equal((await active(staff('finance'))).stripe.refresh.open.allowed,false);
    fail=true;
    await registry.monitorFunding();
    assert.deepEqual((await ledger()).monitor,{state:'unavailable'});
    fail=false;
    await registry.monitorFunding();
    assert.equal((await ledger()).open.id,open.id);
    mock.funds=300000;
    await registry.monitorFunding();
    assert.equal((await ledger()).history[0].stage,'superseded');
    assert.equal((await ledger()).open,null);
    assert.equal(writes,0);
    console.log('Funding monitor passed. Threshold, concurrency, permissions, outage, recovery and zero provider writes.');
  } finally { api.close(); await local.close(); await registry.close(); }
}));
