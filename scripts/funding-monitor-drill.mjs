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
    const route=await active();
    const policy={account:batch,connection:route.id,revision:route.revision,profileRevision:route.profileRevision,
      action:'set_funding_policy',group:scope.group,confirmed:true,policyRevision:0,
      target:1000000,threshold:300000,reserve:250000};
    const save=(person,override={})=>registry.access(person,async()=>true,{...policy,...override});
    await assert.rejects(save(admin),/ROLE_DENIED/);
    await assert.rejects(save(finance,{group:'SYN-OTHER'}));
    await assert.rejects(save(finance,{reserve:310000}));
    assert.equal((await ledger()).policyRevision,0);
    await save(finance);
    await assert.rejects(save(finance,{reserve:100000}));
    assert.equal((await ledger()).policyRevision,1);
    assert.equal((await ledger()).reserve,250000);
    mock.funds=250000+c.review.total-1;
    await registry.monitorFunding();
    assert.equal((await ledger()).open.cents,1000000-mock.funds);
    const balance=()=>registry.access(finance,async()=>true,{account:batch,connection:route.id,
      revision:route.revision,profileRevision:route.profileRevision,action:'balance',confirmed:true});
    await balance();
    assert.equal((await active()).stripe.position.shortage,1);
    const reserve=()=>api.run('finance',{id:c.id,version:c.version+1,action:'reserve'});
    await assert.rejects(reserve());
    if (process.env.CLAIMS_PAYOUT_BROWSER==='1') await policyBrowser(api);
    else await save(finance,{policyRevision:1,reserve:100000,threshold:150000});
    assert.equal((await ledger()).policyRevision,2);
    assert.equal((await ledger()).open,null);
    await registry.monitorFunding();
    assert.equal((await ledger()).open,null);
    await balance();
    assert.equal((await active()).stripe.position.shortage,0);
    await reserve();
    assert.equal((await active()).stripe.position.reserved,c.review.total);
    assert.equal(writes,0);
    console.log('Funding monitor passed. Threshold, concurrency, permissions, outage, recovery and zero provider writes.');
  } finally { api.close(); await local.close(); await registry.close(); }
}));

async function policyBrowser(api) {
  const { chromium } = await import('playwright');
  const { preview } = await import('vite');
  const viewer = await api.issue('finance');
  const browser = await chromium.launch();
  const web = await preview({
    configFile: false,
    root: 'apps/web',
    preview: {
      host: '127.0.0.1',
      port: 0,
      proxy: {
        '/api/': {
          target: new URL(api.endpoint).origin,
          configure(proxy) {
            proxy.on('proxyReq', (out) => out.setHeader('authorization', 'Bearer ' + viewer.jwt));
          },
        },
      },
    },
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(9000);

  try {
    await page.goto('http://127.0.0.1:'+web.httpServer.address().port+'/operations?tab=Settings&section=funding-policy&view=Finance');
    const settings=page.url();
    await page.goto(new URL('/operations?tab=Payments&view=Finance',settings).href);
    const queue=page.locator('.request-board');
    await queue.getByText('Funding requests · 1 open').waitFor();
    await queue.getByRole('heading',{name:/WakeMed/}).waitFor();
    await queue.getByRole('searchbox').fill('other');
    await queue.getByText('No matching requests.').waitFor();
    await queue.getByRole('searchbox').fill('SYN-GROUP');
    for(const width of [1280,390,320]){
      await page.setViewportSize({width,height:940});
      if(process.env.SCOPE_SHOTS) await queue.screenshot({path:process.env.SCOPE_SHOTS+'/requests'+width+'.png'});
      assert.ok(await queue.evaluate(el=>el.scrollWidth<=el.clientWidth));
    }
    await queue.getByRole('link',{name:'View account'}).click();
    await page.locator('#payer-account .refresh-request').waitFor();
    await page.goto(settings);
    const panel=page.locator('.finance-policy');
    const employer=panel.getByRole('combobox',{name:'Employer group'});
    await employer.waitFor();
    assert.equal(await employer.locator('option:checked').innerText(),'WakeMed · SYN-GROUP');
    await panel.getByText(/No employer notice is sent/).waitFor();
    await panel.getByLabel('Protected reserve').fill('1000.00');
    await panel.getByLabel('Refresh threshold').fill('1500.00');
    for (const width of [1440,768,430,390,320]) {
      await page.setViewportSize({width,height:940});
      if(process.env.SCOPE_SHOTS) await page.screenshot({path:process.env.SCOPE_SHOTS+'/policy'+width+'.png',fullPage:true});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await panel.getByText('Review changes').click();
    await panel.getByText('Confirm policy').click();
    await panel.getByText(/Policy saved/).waitFor();
    await page.reload();
    await panel.getByText(/Revision 2/).waitFor();
    assert.equal(await panel.getByLabel('Protected reserve').inputValue(),'1000.00');
  } finally {
    await browser.close();
    web.httpServer.close();
  }
}
