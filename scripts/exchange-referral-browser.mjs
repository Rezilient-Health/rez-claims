import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { claimTasks } from '../apps/web/src/claimTasks.ts';

await browserSandbox(lab=>stage(lab,1,async ({store,ids:[batch],rows:[{id}],worker})=>{
  const current = async () => (await store.list(undefined,batch))[0].claims.find(c=>c.id===id);
  const original=await current();
  const {rows:[saved]}=await lab.db.query('SELECT canonical FROM local_claims WHERE id=$1',[id]);
  await lab.db.query(`UPDATE local_claims SET canonical=jsonb_set(canonical,'{lines,0,units}','"9"') WHERE id=$1`,[id]);
  const cmd={action:'refer_exchange',id,version:original.version,issue:'SOURCE',stage:'OPERATIONS',receipt:original.receipt,document:null,previous:null,confirmed:true};
  assert.equal(claimTasks(await current())[0].title,'Verify original 837');
  for (const role of ['reviewer','finance']) await assert.rejects(store.command(cmd,role),/ROLE_DENIED/);
  for (const change of [{version:999},{receipt:randomUUID()},{issue:'INTAKE'},{stage:'REQUESTED'},{previous:randomUUID()}])
    await assert.rejects(store.command({...cmd,...change},'admin'),/STALE/);
  await assert.rejects(store.command(cmd,'admin',undefined,async()=>false),/SERVICE_DENIED/);
  assert.deepEqual((await current()).exchangeReferrals,[]);
  const analyzed=[];
  store.approvalAdvisor={complete:async({evidence})=>{
    analyzed.push(evidence);
    const internal=evidence.comparison==='UNVERIFIED';
    return JSON.stringify({destination:internal?'OPERATIONS':'FINTHRIVE',reason:internal?'VERIFY_RECORDS':'NEW_CONTROL',
      template:internal?'INTERNAL_CHECK':'ISA13_REUSE',sections:internal?[]:['IDENTIFY','REJECTION','COMPARE','RENUMBER','CONFIRM'],
      citations:['envelope','comparison','acknowledgment']});
  }};
  await withControlBrowser(lab.root,undefined,async(page,origin)=>{
    const click=name=>page.getByRole('button',{name,exact:true}).click();
    // Verification of a disputed original takes priority over reviewing a rejection.
    const rejected=(await store.list(undefined,batch))[0].claims.find(c=>c.scenario==='reused-control');
    const {rows:[source]}=await lab.db.query('SELECT canonical FROM local_claims WHERE id=$1',[rejected.id]);
    const rejectedUrl=origin+'/runs?batch='+batch+'&claim='+rejected.id;
    await lab.db.query(`UPDATE local_claims SET canonical=jsonb_set(canonical,'{lines,0,units}','"9"') WHERE id=$1`,[rejected.id]);
    await page.goto(rejectedUrl);
    await page.getByRole('button',{name:'Resolution paths'}).waitFor();
    assert.equal(await page.getByRole('link',{name:'Review exception'}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Review exception'}).count(),0);
    await lab.db.query('UPDATE local_claims SET canonical=$2 WHERE id=$1',[rejected.id,source.canonical]);
    await page.reload();
    await page.getByRole('button',{name:'Review exception'}).waitFor();
    const reject={...cmd,id:rejected.id,receipt:rejected.receipt,version:rejected.version,issue:'REJECTION',stage:'REQUESTED',reference:'CASE-837'};
    await assert.rejects(store.command(reject,'finance'),/ROLE_DENIED/);
    await assert.rejects(store.command({...reject,reference:undefined},'admin'),/STALE/);
    await assert.rejects(store.command({...cmd,issue:'REJECTION'},'admin'),/STALE/);
    await click('Review exception');
    assert.equal(await page.getByText('Open exception records').count(),0);
    assert.equal(await page.getByText('Flag for Operations').count(),0);
    await page.getByText(/Could not verify a unique earlier file/).waitFor();
    assert.equal(analyzed.length,0);
    await click('Escalate');
    await page.getByText('AI recommendation · Operations',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('Draft for FinThrive').count(),0);
    assert.equal((await store.list(undefined,batch))[0].claims.find(c=>c.id===rejected.id).exchangeReferrals.length,0);
    await assert.rejects(store.command(reject,'admin'),/STALE/);
    await lab.db.query('UPDATE local_claims SET canonical=$2 WHERE id=$1',[id,saved.canonical]);
    await page.reload();
    await click('Review exception');
    await page.getByText('Same ISA13 · 000000001',{exact:true}).waitFor();
    await click('Escalate');
    await page.getByText('AI recommendation · FinThrive',{exact:true}).waitFor();
    const draft=page.getByLabel('Draft for FinThrive');
    const text=await draft.inputValue();
    const fields=[rejected.submission.claimReference,'ISA13 000000001','GS06 9','ST02 01',
      ...[original.events[0].at,rejected.events[0].at,rejected.documents[0].sentAt].map(t=>new Date(t).toISOString().replace('T',' ').replace('Z',' UTC')),
      'TA1 rejection','fingerprints differ','resend only the rejected file','expected delivery time'];
    for(const f of fields) assert.ok(text.includes(f),f);
    assert.ok(text.indexOf('TA1 rejection')<text.indexOf('fingerprints differ'));
    for(const f of [original.submission.claimReference,rejected.id,rejected.receipt,rejected.submission.source.sha256,'[approved reference]'])
      assert.ok(!text.includes(f));
    assert.deepEqual(analyzed,[{envelope:'REUSED_CONTROL',comparison:'UNVERIFIED',acknowledgment:'TA1_PUBLISHED'},
      {envelope:'REUSED_CONTROL',comparison:'SAME_CONTROL_DISTINCT_FILES',acknowledgment:'TA1_PUBLISHED'}]);
    if(process.env.CLAIMS_UI_CAPTURE) await page.locator('.resolution-paths').screenshot({path:'/private/tmp/assisted521.png'});
    await click('Cancel');
    const analysisRoute='**/api/escalation-analysis?*';
    await page.route(analysisRoute,r=>r.fulfill({status:503,body:'{}'}));
    await click('Escalate');
    await page.getByText(/AI review unavailable/).waitFor();
    assert.equal(await page.getByLabel('Draft for FinThrive').count(),0);
    await click('Cancel');
    await page.unroute(analysisRoute);
    await click('Escalate');
    await click('Change route');
    const finding=page.getByLabel('What did you verify?');
    await finding.selectOption('OPERATIONS');
    await page.getByRole('button',{name:'Send to Operations'}).waitFor();
    await finding.selectOption('REQUESTED');
    for(const f of fields) assert.ok((await draft.inputValue()).includes(f),f);
    const request=page.getByRole('article',{name:'Evidence handoff'});
    await request.getByLabel('Secure correspondence reference').fill('CASE-837');
    for(const width of [1360,768,375]){
      await page.setViewportSize({width,height:840});
      await request.scrollIntoViewIfNeeded();
      assert.ok(await request.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
      if(process.env.CLAIMS_UI_CAPTURE) await request.screenshot({path:'/private/tmp/rejected-'+width+'.png'});
    }
    await request.getByRole('button',{name:'Record sent request'}).click();
    await page.getByText('Awaiting FinThrive',{exact:true}).first().waitFor();
    await assert.rejects(store.command(reject,'admin'),/STALE/);
    const lookup=async scenario=>(await store.list(undefined,batch))[0].claims.find(c=>c.scenario===scenario);
    const requestId=(await lookup('reused-control')).exchangeReferrals[0].audit;
    await page.goto(rejectedUrl);
    await click('Claim actions');
    await click('Review exception');
    await click('Record response');
    await request.getByLabel('Secure correspondence reference').fill('REPLY-837');
    await click('Confirm handoff');
    await request.getByRole('heading',{name:'Verify FinThrive reply'}).waitFor();
    const previous=(await lookup('reused-control')).exchangeReferrals[0].audit;
    const route={...reject,previous,reference:undefined,stage:'OPERATIONS'};
    const replyReview={request:requestId,finding:'MATCHED'};
    for(const review of [undefined,{...replyReview,request:randomUUID()},{...replyReview,finding:'UNVERIFIED'}])
      await assert.rejects(store.command({...route,replyReview:review},'admin'),/STALE/);
    await assert.rejects(store.command({...route,replyReview},'reviewer'),/ROLE_DENIED/);
    await request.getByText('Request · CASE-837').waitFor();
    await request.getByText('Reply · REPLY-837').waitFor();
    assert.equal(await request.getByRole('button').count(),0);
    const review=request.getByRole('combobox');
    await review.selectOption('UNVERIFIED');
    await request.getByRole('button',{name:'Escalate to Operations lead'}).waitFor();
    for(const width of [1360,768,375]){
      await page.setViewportSize({width,height:840});
      await request.scrollIntoViewIfNeeded();
      assert.ok(await request.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
      if(process.env.CLAIMS_UI_CAPTURE) await request.screenshot({path:'/private/tmp/reply523-'+width+'.png'});
    }
    await review.selectOption('MATCHED');
    assert.equal(await request.getByRole('button').count(),1);
    await click('Confirm and route to Operations');
    await request.getByRole('heading',{name:'Reply matched · Operations verification'}).waitFor();
    await assert.rejects(store.command({...route,replyReview},'admin'),/STALE/);
    await page.goto(origin+'/operations');
    await page.locator('#referrals').getByText('Reply matched · Operations verification',{exact:false}).waitFor();
    for(const stage of ['LEAD','INTEGRATION']){
      const previous=(await lookup('reused-control')).exchangeReferrals[0].audit;
      await store.command({...reject,previous,stage,reference:undefined},'admin');
      const after=await lookup('reused-control');
      assert.equal(after.exchangeReferrals[0].stage,stage);
      assert.equal(after.exchangeReferrals.find(r=>r.stage==='OPERATIONS').finding,'MATCHED');
      assert.equal(!!claimTasks(after)[0].operationsReferral,stage==='LEAD');
      assert.deepEqual({...after,exchangeReferrals:[]},rejected);
    }
    for(const scenario of ['exact-duplicate','bad-isa']){
      const other=await lookup(scenario);
      const action={...reject,id:other.id,receipt:other.receipt,version:other.version};
      if(scenario==='exact-duplicate') await assert.rejects(store.command(action,'admin'),/STALE/);
      else await store.command(action,'admin');
    }
    await page.setViewportSize({width:1360,height:850});
    await lab.db.query(`UPDATE local_claims SET canonical=jsonb_set(canonical,'{lines,0,units}','"9"') WHERE id=$1`,[id]);
    await page.goto(origin+'/runs?batch='+batch+'&claim='+id);
    await click('Resolution paths');
    await click('Flag for Operations');
    await click('Confirm handoff');
    await page.getByText('Blocked pending Operations',{exact:true}).first().waitFor();
    await page.goto(origin+'/operations');
    await page.locator('#referrals').getByText(/Original 837/).first().click();
    await click('Resolution paths');
    await page.getByRole('heading',{name:'Operations review',exact:true}).waitFor();
    await click('Route to Integration');
    await click('Confirm handoff');
    await page.getByText('Blocked pending Integration',{exact:true}).first().waitFor();
    await click('Resolution paths');
    await click('Record external request');
    const confirm=page.getByRole('button',{name:'Confirm handoff'});
    assert.ok(await confirm.isDisabled());
    await page.getByLabel('Secure correspondence reference').fill('CASE-ONE');
    for (const width of [1360,768,375]){
      await page.setViewportSize({width,height:850});
      const panel=page.getByRole('article',{name:'Evidence handoff'});
      await panel.scrollIntoViewIfNeeded();
      assert.ok(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
      if(process.env.CLAIMS_UI_CAPTURE) await page.screenshot({path:'/private/tmp/referral-'+width+'.png'});
    }
    await confirm.click();
    await page.getByRole('heading',{name:'Awaiting FinThrive',exact:true}).waitFor();
    await page.goto(origin+'/operations');
    await page.locator('#referrals').getByText('No referrals awaiting Operations.').waitFor();
  },store);
  await assert.rejects(store.command(cmd,'admin'),/STALE/);
  for (const [stage,reference] of [['RECEIVED','REPLY-ONE'],['LEAD'],['OPERATIONS']]){
    const previous=(await current()).exchangeReferrals[0].audit;
    const next={...cmd,stage,previous,reference};
    if(stage==='LEAD') next.replyReview={request:(await current()).exchangeReferrals[1].audit,finding:'UNVERIFIED'};
    if(reference) await assert.rejects(store.command({...next,reference:undefined},'admin'),/STALE/);
    await store.command(next,'admin');
    const record=await current();
    assert.equal(record.exchangeReferrals[0].stage,stage);
    if(stage==='LEAD') assert.equal(record.exchangeReferrals[0].finding,'UNVERIFIED');
    assert.equal(record.version,original.version);
    assert.equal(claimTasks(record).some(t=>t.operationsReferral),['OPERATIONS','LEAD'].includes(stage));
  }
  await lab.db.query('UPDATE local_claims SET canonical=$2 WHERE id=$1',[id,saved.canonical]);
  const {exchangeReferrals,...restored}=await current();
  assert.equal(exchangeReferrals.length,6);
  assert.ok(!claimTasks(restored).some(t=>t.operationsReferral));
  await assert.rejects(store.command({...cmd,previous:exchangeReferrals[0].audit},'admin'),/STALE/);
  assert.deepEqual(restored,original);
  await assert.rejects(lab.db.query('DELETE FROM local_exchange_referrals WHERE claim_id=$1',[id]),/append only/);
  const ack=original.documents.find(d=>d.kind==='277CA');
  const {rows:[prior]}=await lab.db.query('SELECT sha256 FROM local_documents WHERE id=$1',[ack.id]);
  const setDigest=value=>lab.db.query('UPDATE local_documents SET sha256=$2 WHERE id=$1',[ack.id,value]);
  const duplicate=async()=> (await store.list(undefined,batch))[0].claims.find(c=>c.scenario==='exact-duplicate');
  const before=await duplicate();
  assert.equal(before.duplicateOf,id);
  const close={...cmd,id:before.id,receipt:before.receipt,version:before.version,issue:'REJECTION',
    stage:'DUPLICATE_CONFIRMED',priorClaim:id};
  await assert.rejects(store.command(close,'finance'),/ROLE_DENIED/);
  for(const change of [{priorClaim:randomUUID()},{priorClaim:undefined},{stage:'OPERATIONS'}])
    await assert.rejects(store.command({...close,...change},'admin'),/STALE/);
  await setDigest('0'.repeat(64));
  await assert.rejects(store.command(close,'admin'),/STALE/);
  await setDigest(prior.sha256);
  await withControlBrowser(lab.root,undefined,async(page,origin)=>{
    const button=name=>page.getByRole('button',{name,exact:true});
    await page.goto(origin+'/runs?batch='+batch+'&claim='+before.id);
    await button('Review exception').click();
    await button('Confirm exact duplicate').click();
    const panel=page.getByRole('article',{name:'Evidence handoff'});
    const confirm=button('Close duplicate review');
    assert.ok(await confirm.isDisabled());
    await panel.getByRole('checkbox').check();
    for(const width of [1360,768,375]){
      await page.setViewportSize({width,height:840});
      await panel.scrollIntoViewIfNeeded();
      assert.ok(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
      assert.ok(await panel.locator('.encounter-check').evaluate(el=>Math.abs(el.firstElementChild.getBoundingClientRect().top-el.lastElementChild.getBoundingClientRect().top)<5));
      if(process.env.CLAIMS_UI_CAPTURE)await panel.screenshot({path:'/private/tmp/duplicate518-'+width+'.png'});
    }
    await confirm.click();
    await page.getByRole('heading',{name:'Duplicate review complete'}).waitFor();
    await page.reload();
    await page.getByRole('heading',{name:'Duplicate review complete'}).waitFor();
    assert.equal(await button('Review exception').count(),0);
  },store);
  const queueDuplicate=async()=> (await store.overview()).rows.find(r=>r.id===before.id);
  assert.equal(claimTasks(await queueDuplicate())[0].stage,'Complete');
  const closedDuplicate=await duplicate();
  assert.deepEqual({...closedDuplicate,exchangeReferrals:[]},before);
  assert.equal(closedDuplicate.exchangeReferrals[0].priorClaim,id);
  assert.equal(claimTasks(closedDuplicate)[0].stage,'Complete');
  await assert.rejects(store.command(close,'admin'),/STALE/);
  await setDigest('0'.repeat(64));
  assert.notEqual(claimTasks(await queueDuplicate())[0].stage,'Complete');
  assert.notEqual(claimTasks(await duplicate())[0].stage,'Complete');
  const intake={...cmd,issue:'INTAKE'};
  await store.command(intake,'admin');
  assert.ok(claimTasks(await current()).some(t=>t.operationsReferral && t.title==='Verify acknowledgment'));
  await setDigest(prior.sha256);
  assert.ok(!claimTasks(await current()).some(t=>t.operationsReferral));

  const act=async(action,role,more={})=>store.command({id,version:(await current()).version,action,...more},role);
  await act('approve','reviewer');
  await act('reserve','finance');
  await act('initiate','finance');
  await act('settle','finance',{confirmedCents:12500,bankReference:randomUUID()});
  await worker.tick();
  const doc=(await current()).documents.find(d=>d.kind==='835');
  await act('acknowledge','admin',{documentId:doc.id,response:'999_ACCEPTED'});
  await act('reconcile','finance');
  const paid=await current();
  const accept={...cmd,issue:'ACCEPTANCE',version:paid.version,document:doc.id};
  await assert.rejects(store.command(accept,'admin'),/STALE/);
  await lab.db.query('UPDATE local_documents SET response_kind=NULL,response_result=NULL,responded_at=NULL WHERE id=$1',[doc.id]);
  await assert.rejects(store.command({...accept,document:randomUUID()},'admin'),/STALE/);
  await store.command(accept,'admin');
  assert.ok(claimTasks(await current()).some(t=>t.operationsReferral && t.title==='Verify 999 acceptance'));
  await lab.db.query("UPDATE local_documents SET response_kind='999',response_result='ACCEPTED',responded_at=$1 WHERE id=$2",[paid.documents.find(d=>d.kind==='835').respondedAt,doc.id]);
  const closed=await current();
  assert.ok(!claimTasks(closed).some(t=>t.operationsReferral));
  assert.deepEqual({...closed,exchangeReferrals:closed.exchangeReferrals.slice(1)},paid);
  console.log('Verified exchange referrals, stale and denied actions, restoration and independent payment history.');
}));
