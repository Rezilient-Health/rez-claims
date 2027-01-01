import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {browserSandbox} from './lab-db.mjs';
import {withControlBrowser} from './control-browser.mjs';
import {managedRuntime,createScheduleStore,createLocalClaims,createReceiptStore} from '@rez-claims/db';
import {managedTick} from '@rez-claims/worker';
import {file,policy,schedule} from './schedule-task-fixtures.mjs';

await browserSandbox(async ({url,root,db})=>{
  const receipts=createReceiptStore(url), local=createLocalClaims(url), schedules=createScheduleStore(url,'synthetic-fixtures');
  const person=role=>({role,employeeId:randomUUID(),workspaceKey:randomUUID(),expiresAt:Date.now()+240000});
  const admin=person('admin'), finance=person('finance');
  const files=new Map(), readVerifiedArchive=async hash=>files.get(hash);
  const settings={profiles:[policy],receipts:[],testMailbox:{mailbox:'SYN-INBOX',contacts:
    [['BANK','SETTLEMENT'],['FINTHRIVE','DELIVERY']].map(([partner,issue])=>({
      partner,issue,organization:policy.organization,group:policy.group,approval:randomUUID(),
      recipient:'SYN-'+partner,from:'2020-01-01',through:'2099-12-31',
    }))}};
  let runtime;
  try {
    const sid=await schedules.importProposal({...schedule,status:'PROPOSED',signedBy:null});
    await db.query("UPDATE fee_schedules SET status='SIGNED',signed_by='SYN-TEST' WHERE id=$1",[sid]);
    for(const i of [1,2,3]){
      const payerControl='SYN-PRIOR-'+i,trace='TRACE-'+i;
      const bytes=Buffer.from(file('P-void').toString().replaceAll('000000932','00000094'+i).replace('SYN-ORIGINAL',payerControl));
      const sha256=createHash('sha256').update(bytes).digest('hex');
      files.set(sha256,bytes);
      await receipts.record({sourceHash:sha256,sha256,size:bytes.length,archiveRef:sha256+'.bin'});
      settings.receipts.push({id:(await receipts.list())[0].id,ordinal:1,sha256,prior:{
        submittedReference:'SYN-P-'+i,provider:'SYN-PROVIDER',billed:10000,original:'SYN-P-'+i,
        payerControl,form:'837P',trace,expected:7500,paid:7500,payment:7500,
        bank:{trace:i===3?'BAD':trace,amount:7500,state:i===2?'SETTLED':'PENDING'},acknowledged:false,issues:[],
      }});
    }
    runtime=managedRuntime(url,settings,readVerifiedArchive);
    const w=runtime.workspace;
    await w.command(admin,{action:'ACTIVATE',previous:0,fingerprint:(await w.inbox(admin)).choices[0].fingerprint,confirmed:true});
    const config=(await w.inbox(admin)).mailboxSetup;
    await w.command(admin,{action:'CONFIGURE_MAILBOX',enable:true,confirmed:true,fingerprint:config.fingerprint,sequence:config.sequence});
    await managedTick(runtime,receipts,{readVerifiedArchive})();
    const snapshot=async()=> (await db.query('SELECT id,fingerprint FROM local_schedule_tasks ORDER BY id')).rows;
    const before=await snapshot();
    assert.equal(before.length,3);
    assert.equal((await w.inbox(person('reviewer'))).sourceRequests,undefined);
    for(const [actor,external,recipient,i] of [[finance,'SETTLEMENT','SYN-BANK',0],[admin,'DELIVERY','SYN-FINTHRIVE',1]]){
      const requests=async()=> (await w.inbox(actor)).sourceRequests;
      const cases=await requests();
      assert.equal(cases?.length,1,external);
      const [{requestId,contact}]=cases;
      assert.equal(cases[0].external,external);
      assert.equal(contact.recipient,recipient);
      const cmd={requestId,context:contact.context,sequence:0,action:'SAVE_CONTACT_DRAFT',option:'REQUEST_TIMELINE'};
      await assert.rejects(w.command(i?finance:admin,cmd),/NOT_ALLOWED/);
      const hash=settings.receipts[i].sha256, original=files.get(hash);
      files.set(hash,Buffer.from('wrong'));
      await assert.rejects(w.command(actor,cmd),/ARCHIVE_READ_FAILED/);
      files.set(hash,original);
      await w.command(actor,cmd);
      await assert.rejects(w.command(actor,cmd),/STALE_REVIEW/);
      assert.equal((await requests())[0].contact.option,cmd.option);
      await withControlBrowser(root,receipts,async(page,origin)=>{
        await page.goto(origin+(i?'/operations?tab=Reference%20data':'/operations?tab=Payments&view=Finance'));
        const panel=page.getByRole('region',{name:i?'Delivery follow-up':'Settlement follow-up'});
        await panel.waitFor({timeout:6000});
        await panel.locator('summary').click();
        for (const width of [1440,320]){
          await page.setViewportSize({width,height:880});
          assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
          if(process.env.SCOPE_SHOTS)await panel.screenshot({path:process.env.SCOPE_SHOTS+external+width+'.png'});
        }
      },local,'dist',{access:async()=>actor,schedule:()=>w});
      const send={...cmd,sequence:1,confirmed:true,...(i?{action:'RECORD_SECURE_REQUEST',reference:'SYN-ACK1'}:{action:'SUBMIT_TEST_REQUEST'})};
      await assert.rejects(w.command(actor,send),/STALE_REVIEW/);
      send.windowChecked=true;
      await w.command(actor,send);
      await assert.rejects(w.command(actor,send),/STALE_REVIEW/);
      assert.equal((await requests())[0].contact.state,i?'MANUAL':'SUBMITTED');
    }
    assert.deepEqual(await snapshot(),before);
    console.log('Bank and FinThrive routes verified. No task changes.');
  }finally{await Promise.all([runtime?.close(),schedules.close(),local.close(),receipts.close()]);}
});
