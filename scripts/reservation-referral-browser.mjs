import assert from 'node:assert/strict';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';
import { withControlBrowser } from './control-browser.mjs';

await browserSandbox(lab=>stage(lab,1,async({store,ids:[batch]})=>{
  const read=async()=> (await store.list(undefined,batch))[0];
  const original=await read();
  const members=['facility','multi-line'].map(s=>original.claims.find(c=>c.scenario===s));
  for(const {id,version} of members) await store.command({action:'approve',id,version},'reviewer');
  await store.operate({action:'group',batch,total:55000,items:members.map(c=>({id:c.id,version:c.version+1}))});
  const id=members[0].id;
  const current=async()=> (await read()).claims.find(c=>c.id===id);
  const before=await current();
  const change=amount=>lab.db.query("UPDATE local_events SET amount=$1 WHERE claim_id=$2 AND action='RESERVE'",[amount,members[1].id]);
  const flag={action:'flag_audit',id,version:before.version,confirmed:true,reservationReceipt:before.receipt};
  await assert.rejects(store.command(flag,'finance'),/STALE/);
  await change(14999);
  for(const role of ['reviewer','admin']) await assert.rejects(store.command(flag,role),/ROLE_DENIED/);
  await assert.rejects(store.command({...flag,version:999},'finance'),/STALE/);
  await assert.rejects(store.command({...flag,reservationReceipt:members[1].receipt},'finance'),/STALE/);
  const api=await operatorLab(store);
  try{
    await withControlBrowser(lab.root,undefined,async(page,origin)=>{
      let session=await api.issue('finance');
      await page.route('**/api/**',async route=>{
        const req=route.request(), url=new URL(req.url());
        const response=await api.request(session.jwt,req.method()==='POST'?req.postDataJSON():undefined,url.pathname.slice(5)+url.search);
        await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
      });
      try {
      const panel=page.getByRole('region',{name:'Reservation evidence'});
      const click=name=>page.getByRole('button',{name,exact:true}).click();
      const url=origin+'/runs?batch='+batch+'&claim='+id;
      for(const width of [375,768,1440]){
        await page.setViewportSize({width,height:920});
        await page.goto(url);
        if(width<1100) await click('Claim actions');
        await panel.getByText(/This amount matches/).waitFor();
        await panel.getByText(/150.00 approved · .149.99 reserved/).waitFor();
        assert.equal(await page.getByRole('button',{name:'Initiate payout'}).count(),0);
        assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if(process.env.CLAIMS_UI_CAPTURE) await panel.screenshot({path:'/private/tmp/reservation-review-'+width+'.png'});
      }
      await click('Flag for Operations');
      await click('Confirm handoff');
      await panel.getByText('View Operations queue').waitFor();
      await assert.rejects(store.command(flag,'finance'),/STALE/);
      session=await api.issue('admin');
      await page.goto(origin+'/operations');
      await page.locator('#referrals').getByText(/Reservation evidence/).first().click();
      await click('Flag for Operations lead');
      await click('Confirm handoff');
      await panel.getByText(/Operations lead must obtain/).waitFor();
      const after=await current();
      assert.deepEqual(after.exchangeReferrals.map(r=>r.stage),['LEAD','OPERATIONS']);
      assert.deepEqual(after.events,before.events);
      assert.equal(after.version,before.version);
      await change(15000);
      await page.goto(origin+'/operations');
      await page.locator('#referrals').getByText('No referrals awaiting Operations.').waitFor();
      assert.deepEqual((await current()).exchangeReferrals,after.exchangeReferrals);
      } finally { await page.unrouteAll({behavior:'wait'}); }
    },store);
  } finally {api.close();}
  console.log('Reservation conflict, signed roles, handoff, lead escalation and correction verified.');
}));
