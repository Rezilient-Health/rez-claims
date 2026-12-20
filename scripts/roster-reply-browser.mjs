import { confirmEvidence } from './investigation-steps.mjs';
import assert from 'node:assert/strict';
import { rosterNotes, reviewAuditCsv } from '@rez-claims/contracts';
import { createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { withControlBrowser } from './control-browser.mjs';

await browserSandbox(lab => stage(lab, 1, async ({store, ids:[batch]}) => {
  const current = async () => (await store.list(undefined,batch))[0].claims.find(c=>c.scenario==='unknown-provider');
  const first = await current();
  const base = {id:first.id,action:'review_update',owner:'BENEFITS',operation:'NOTE'};
  await store.command({...base,version:first.version,operation:'ESCALATE',note:'Verify provider.'},'reviewer');
  const initial = await current();
  const receive = {...base,version:initial.version, note:rosterNotes.PENDING,
    rosterStep:{version:'SYN-ROSTER-B',step:'RECEIVED',confirmed:true}};
  for(const role of ['admin','finance','observer','pricing','reviewer'])
    await assert.rejects(store.command(receive,role));
  const receipts = createReceiptStore(lab.url);
  await withControlBrowser(lab.root,receipts,async(page,origin)=>{
    const open = async () => {
      await page.goto(origin+'/runs?batch='+batch+'&claim='+first.id);
      await page.locator('.claim-id-tools').waitFor();
    };
    const box = page.getByRole('region',{name:'Provider roster response'});
    const button = name => page.getByRole('button',{name,exact:true});
    await page.setViewportSize({width:1440,height:900});
    await open();
    const panel = page.getByRole('dialog',{name:'AI investigation'});
    await button('Investigate with AI').click();
    await confirmEvidence(panel);
    await button('Approve suggestion').click();
    await panel.getByRole('button',{name:'Save specialist note'}).click();
    await box.getByText(/Specialist finding saved/).waitFor();
    const recorded = await current();
    assert.ok(recorded.updates.at(-1).investigation);
    await open();
    await box.getByText(/Specialist finding saved/).waitFor();
    assert.equal(await button('Investigate with AI').count(),0);
    if (process.env.ROSTER_SHOTS) await box.screenshot({path:process.env.ROSTER_SHOTS+'saved.png'});
    await box.getByRole('link',{name:'Back to review queue'}).click();
    await page.waitForURL(url=>url.pathname==='/');
    await open();
    await page.getByRole('switch').click();
    await page.setViewportSize({width:320,height:900});
    await button('Claim actions').click();
    await box.getByText(/Specialist finding saved/).waitFor();
    assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if (process.env.ROSTER_SHOTS) await box.screenshot({path:process.env.ROSTER_SHOTS+'phone.png'});
    await button('Write follow-up').click();
    await button('Back to roster review').click();
    await page.setViewportSize({width:1440,height:900});
    await button('Write follow-up').click();
    const draft = page.getByLabel('Specialist note',{exact:true});
    await draft.fill('Checking the service date.');
    await button('Back to roster review').click();
    await box.getByRole('combobox').selectOption('SYN-ROSTER-B');
    assert.ok(await button('Receive sample roster').isDisabled());
    await button('Resume follow-up').click();
    assert.equal(await draft.inputValue(),'Checking the service date.');
    await button('Discard draft').click();
    await box.getByRole('link',{name:'Back to review queue'}).waitFor();
    assert.equal((await current()).version,recorded.version);
    await box.getByRole('combobox').selectOption('SYN-ROSTER-B');
    assert.equal(await box.getByLabel(/Discard my unsaved/).count(),0);
    await button('Receive sample roster').click();
    await button('Confirm and save finding').waitFor();
    const waiting = await current();
    await assert.rejects(store.command({...base,version:waiting.version, operation:'RETURN',
      confirmedReview:'CLAIM_EVIDENCE',owner:'REVIEWER',note:'Done.'},'benefits'));
    await assert.rejects(store.command({...receive,version:waiting.version,
      rosterStep:{...receive.rosterStep,step:'CHECKED'},note:rosterNotes.RECHECK_PROVIDER},'benefits'));
    await open();
    for (const width of [1440,768,430,390,320]) {
      await page.setViewportSize({width,height:900});
      if(width===768) await button('Claim actions').click();
      await box.getByText(rosterNotes.REQUEST_ROSTER).waitFor();
      assert.ok(await button('Confirm and save finding').isDisabled());
      assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if (process.env.ROSTER_SHOTS) await box.screenshot({path:process.env.ROSTER_SHOTS+width+'.png'});
    }
    await box.getByRole('checkbox').check();
    const saved = page.waitForResponse(r=>r.url().endsWith('/api/local-runs') && r.request().method()==='POST' && r.ok());
    await button('Confirm and save finding').click();
    await saved;
    await page.setViewportSize({width:1440,height:900});
    await open();
    await box.getByText('Roster reviewed').waitFor();
    assert.equal(await box.locator('option[value="SYN-ROSTER-B"]').count(),0);
    await button('Audit trail').click();
    await page.getByRole('dialog').getByText('Benefits confirmed roster review').waitFor();
    const checked = await current();
    await assert.rejects(store.command({...base,version:checked.version, operation:'RETURN',
      confirmedReview:'CLAIM_EVIDENCE',owner:'REVIEWER',note:'Done.'},'benefits'));
    await assert.rejects(lab.db.query("UPDATE local_review_actions SET note='Edited' WHERE claim_id=$1 AND roster_record IS NOT NULL",[first.id]), /immutable/);
    assert.equal(checked.updates.at(-1).roster_record.result,'REQUEST_ROSTER');
    await assert.rejects(store.command({...receive,version:checked.version},'benefits'));
    for(const [version,outcome] of [['SYN-ROSTER-C','CONFLICT'],['SYN-ROSTER-A','RECHECK_PROVIDER']]){
      const step = {...receive.rosterStep,version};
      await store.command({...receive,version:(await current()).version,rosterStep:step},'benefits');
      const check = {...base,version:(await current()).version,rosterStep:{...step,step:'CHECKED'},note:rosterNotes[outcome]};
      const results = await Promise.allSettled([store.command(check,'benefits'),store.command(check,'benefits')]);
      assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
      assert.equal((await current()).updates.at(-1).roster_record.result,outcome);
    }
    await open();
    const note = page.getByLabel('Specialist note',{exact:true});
    assert.match(await note.inputValue(), /Recheck the provider/);
    await page.getByLabel(/I reviewed the claim evidence/).check();
    await button('Resolve and return to review').click();
    await page.getByText(/Returned by Benefits/).first().waitFor();
    const csv = reviewAuditCsv((await store.list(undefined,batch))[0],first.id);
    assert.equal(csv.match(/ROSTER_CHECKED/g)?.length,3);
    assert.equal(csv.match(/ROSTER_RECEIVED/g)?.length,3);
    assert.ok(!csv.includes('Benefits verified one active'));
    const returned = await current();
    assert.deepEqual([returned.owner,returned.escalated,returned.claim,returned.payment,returned.remit],
      ['REVIEWER',false,'HELD','NONE','NONE']);
    assert.equal(returned.updates.filter(u=>u.roster_record).length,6);
    console.log('Roster inspection, reload, dated outcomes, role gates, concurrent submission and held return passed.');
  },store).finally(()=>receipts.close());
}));
