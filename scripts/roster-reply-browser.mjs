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
    rosterStep:{method:'MANUAL',provider:'1234567893',step:'RECEIVED',confirmed:true,
      periods:[{start:'2026-01-01',end:'2026-03-31'}]}};
  for(const role of ['admin','finance','observer','pricing','reviewer'])
    await assert.rejects(store.command(receive,role));
  const receipts = createReceiptStore(lab.url);
  await withControlBrowser(lab.root,receipts,async(page,origin)=>{
    const open = async () => {
      await page.goto(origin+'/runs?batch='+batch+'&claim='+first.id);
      await page.locator('.claim-id-tools').waitFor();
    };
    async function queue(work, title) {
      const snapshot = (await store.overview()).rows.find(r => r.id === first.id);
      assert.equal(snapshot.rosterWork, work);
      assert.ok(!JSON.stringify(snapshot).includes('1234567893'));
      assert.ok(!JSON.stringify(snapshot).includes('SYN-ROSTER-'));
      const team = work === 'RETURNED' ? 'reviewer' : 'benefits';
      await page.goto(origin + '/?team=' + team + '&search=' + first.id);
      const label = (team === 'reviewer' ? 'Claims reviewer' : 'Benefits') + ' · ' + title;
      await page.getByText(label, {exact:true}).waitFor();
      if (work === 'NEW_RESPONSE') {
        for (const width of [1440,768,320]) {
          await page.setViewportSize({width,height:900});
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
          if (process.env.ROSTER_SHOTS) await page.locator('tbody tr').first().screenshot({
            path:process.env.ROSTER_SHOTS+'queue-'+width+'.png'});
        }
        await page.setViewportSize({width:1440,height:900});
      }
      await page.getByRole('link',{name:first.id.slice(0,8).toUpperCase()}).click();
      await page.getByRole('region',{name:'Claim responsibilities'}).getByText(title,{exact:true}).waitFor();
    }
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
    assert.deepEqual(await box.locator('summary').allTextContents(),['Updated provider roster','Escalation and notes']);
    assert.ok(await box.locator('details + details').count());
    if (process.env.ROSTER_SHOTS) await box.screenshot({path:process.env.ROSTER_SHOTS+'saved.png'});
    await box.getByRole('link',{name:'Back to review queue'}).click();
    await page.waitForURL(url=>url.pathname==='/review');
    await open();
    await page.locator('button.review-path').click();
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
    await box.getByLabel('Effective from').fill('2026-01-01');
    await box.getByLabel('Through').fill('2026-03-31');
    assert.ok(await button('Record roster response').isDisabled());
    await button('Resume follow-up').click();
    assert.equal(await draft.inputValue(),'Checking the service date.');
    await button('Discard draft').click();
    await box.getByRole('link',{name:'Back to review queue'}).waitFor();
    assert.equal((await current()).version,recorded.version);
    await box.getByLabel('Effective from').fill('2026-01-01');
    await box.getByLabel('Through').fill('2026-03-31');
    assert.equal(await box.getByLabel(/Discard my unsaved/).count(),0);
    await button('Record roster response').click();
    await button('Confirm and save finding').waitFor();
    const waiting = await current();
    await queue('PENDING','Compare the dated roster');
    await assert.rejects(store.command({...base,version:waiting.version, operation:'RETURN',
      confirmedReview:'CLAIM_EVIDENCE',owner:'REVIEWER',note:'Done.'},'benefits'));
    await assert.rejects(store.command({...receive,version:waiting.version,
      rosterStep:{version:waiting.updates.at(-1).roster_record.version,confirmed:true,step:'CHECKED'},note:rosterNotes.RECHECK_PROVIDER},'benefits'));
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
    await box.getByLabel('Effective from').fill('2026-01-01');
    await box.getByLabel('Through').fill('2026-03-31');
    await box.getByText(/already reviewed/).waitFor();
    assert.ok(await button('Record roster response').isDisabled());
    await button('Audit trail').click();
    await page.getByRole('dialog').getByText('Benefits confirmed roster review').waitFor();
    const checked = await current();
    await assert.rejects(store.command({...base,version:checked.version, operation:'RETURN',
      confirmedReview:'CLAIM_EVIDENCE',owner:'REVIEWER',note:'Done.'},'benefits'));
    await assert.rejects(lab.db.query("UPDATE local_review_actions SET note='Edited' WHERE claim_id=$1 AND roster_record IS NOT NULL",[first.id]), /immutable/);
    assert.equal(checked.updates.at(-1).roster_record.result,'REQUEST_ROSTER');
    await assert.rejects(store.command({...receive,version:checked.version},'benefits'));
    await page.keyboard.press('Escape');
    await queue('REQUEST_ROSTER','Await corrected provider dates');
    const upload = box.locator('input[type=file]');
    await upload.setInputFiles({name:'provider.csv',mimeType:'text/csv',
      buffer:Buffer.from('provider,npi,start,end\nSYN-P,0000000006,2026-01-01,2026-12-31')});
    await box.getByText(/Use a CSV/).waitFor();
    assert.ok(await button('Record roster response').isDisabled());
    for(const outcome of ['CONFLICT','RECHECK_PROVIDER']){
      if(outcome==='CONFLICT') await upload.setInputFiles({name:'provider.csv',mimeType:'text/csv',
        buffer:Buffer.from('provider,npi,start,end\nSYN-P,1234567893,2026-01-01,2026-09-30\nSYN-P,1234567893,2026-02-01,2026-11-30')});
      else await upload.setInputFiles('fixtures/provider/roster.csv');
      await button('Remove CSV').waitFor();
      await button('Record roster response').click();
      await button('Confirm and save finding').waitFor();
      await box.getByText(rosterNotes[outcome]).waitFor();
      const response = await current();
      const record = response.updates.at(-1).roster_record;
      assert.equal(record.method,'CSV');
      const check = {...base,version:response.version,rosterStep:{version:record.version,
        step:'CHECKED',confirmed:true},note:rosterNotes[outcome]};
      const results = await Promise.allSettled([store.command(check,'benefits'),store.command(check,'benefits')]);
      assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
      assert.equal((await current()).updates.at(-1).roster_record.result,outcome);
      await queue(outcome,outcome==='CONFLICT' ? 'Clarify overlapping provider entries' : 'Return verified match to Claims');
      await open();
    }
    await open();
    await box.locator("p").filter({hasText:/One active entry found/}).waitFor();
    await box.getByText(/Original roster/).waitFor();
    assert.equal(await page.getByText('Why this was escalated').count(),0);
    await box.getByText('Escalation and notes').click();
    assert.equal(await box.getByText('Review confirmed',{exact:true}).count(),3);
    await box.getByText('Escalation and notes').click();
    const note = page.getByLabel('Specialist note',{exact:true});
    assert.match(await note.inputValue(), /Recheck the provider/);
    await page.getByLabel(/I reviewed the claim evidence/).check();
    await button('Resolve and return to review').click();
    await page.getByText(/Returned by Benefits/).first().waitFor();
    await open();
    const followUp = page.getByRole('region',{name:'Specialist follow-up'});
    for (const width of [1440,320]) {
      await page.setViewportSize({width,height:900});
      if (width===320) await button('Claim actions').click();
      await followUp.getByText(/Compare the dated provider roster/).waitFor();
      assert.equal(await page.getByRole('region',{name:'Manual evidence check'}).count(),0);
      await button('Review manually').waitFor();
      assert.equal(await button('Escalate with AI').count(),0);
      assert.equal(await button('Investigate with AI').count(),0);
      assert.ok(await followUp.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if (process.env.ROSTER_SHOTS) await page.getByRole('region',{name:'Claim actions'}).screenshot({
        path:process.env.ROSTER_SHOTS+'return-'+width+'.png'});
    }
    const csv = reviewAuditCsv((await store.list(undefined,batch))[0],first.id);
    assert.equal(csv.match(/ROSTER_CHECKED/g)?.length,3);
    assert.equal(csv.match(/ROSTER_RECEIVED/g)?.length,3);
    assert.ok(!csv.includes('Benefits verified one active'));
    const returned = await current();
    await page.setViewportSize({width:1440,height:900});
    await queue('RETURNED','Recheck provider after Benefits review');
    const audited = returned;
    for(const full of [false,true]){
      const timeline = await store.reviewTimeline({
        action:'EXPORT_REVIEW_HISTORY',confirmed:true,batch:batch,claim:audited.id,
        version:audited.version,updates:audited.updates.length,
        investigations:audited.investigationSteps?.length??0,
        ...(full && {lifecycle:{events:audited.events.length,serviceReviews:audited.serviceReviews?.length??0}}),
      },'sandbox');
      for(const result of ['REQUEST_ROSTER','CONFLICT','RECHECK_PROVIDER'])
        assert.ok(timeline.includes('Roster '+result+' / SYN-ROSTER-'));
      assert.ok(!timeline.includes('1234567893') && !timeline.includes('Benefits verified one active'));
    }
    assert.deepEqual([returned.owner,returned.escalated,returned.claim,returned.payment,returned.remit],
      ['REVIEWER',false,'HELD','NONE','NONE']);
    assert.equal(returned.updates.filter(u=>u.roster_record).length,6);
    // A separate manual referral can require a new dated source. The prior
    // match remains historical and must never be presented as a new finding.
    await store.command({...base,version:returned.version,operation:'ESCALATE',
      note:'New dated roster requested after review.'},'reviewer');
    const reopened = await current();
    await page.setViewportSize({width:1440,height:900});
    await queue('NEW_RESPONSE','Obtain a new dated roster');
    await box.getByText(/New referral/).waitFor();
    assert.equal(await button('Investigate with AI').count(),0);
    assert.equal(await button('Resolve and return to review').count(),0);
    await assert.rejects(store.command({...base,version:reopened.version,operation:'RETURN',
      confirmedReview:'CLAIM_EVIDENCE',owner:'REVIEWER',note:'Reuse the old match.'},'benefits'));
    for (const width of [1440,768,320]) {
      await page.setViewportSize({width,height:900});
      if(width===768) await button('Claim actions').click();
      assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if (process.env.ROSTER_SHOTS) await box.screenshot({
        path:process.env.ROSTER_SHOTS+'new-'+width+'.png'});
    }
    await assert.rejects(store.command({...receive,version:reopened.version},'benefits'));
    const period = i => box.getByRole('group',{name:'Period '+i, exact:true});
    async function enter(i, start, end) {
      await period(i).getByLabel('Effective from').fill(start);
      await period(i).getByLabel('Through').fill(end);
    }
    const recordResponse = button('Record roster response');
    await enter(1,'2026-02-01','2026-11-30');
    await button('Add period').click();
    assert.ok(await recordResponse.isDisabled());
    await enter(2,'2026-02-01','2026-11-30');
    await box.getByText(/already listed/).waitFor();
    assert.ok(await recordResponse.isDisabled());
    // Identical periods in a different order must not replay the earlier CSV.
    await enter(2,'2026-01-01','2026-09-30');
    await box.getByText(/already reviewed/).waitFor();
    assert.ok(await recordResponse.isDisabled());
    await button('Add period').click();
    assert.equal(await button('Add period').count(),0);
    await enter(3,'2026-04-01','2026-03-01');
    await box.getByText(/end date must/).waitFor();
    assert.ok(await recordResponse.isDisabled());
    await enter(3,'2026-04-01','2026-06-30');
    assert.ok(await recordResponse.isEnabled());
    await button('Remove period 2').click();
    assert.equal(await period(2).getByLabel('Effective from').inputValue(),'2026-04-01');
    await upload.setInputFiles('fixtures/provider/roster.csv');
    await button('Remove CSV').click();
    assert.equal(await period(1).getByLabel('Through').inputValue(),'2026-11-30');
    for (const width of [320,768,1440]) {
      await page.setViewportSize({width,height:900});
      await period(2).waitFor();
      assert.ok(await period(2).locator('.period-heading').evaluate(el => {
        const [title, remove] = Array.from(el.children, node => node.getBoundingClientRect());
        return title.right <= remove.left && title.top >= remove.top && title.bottom <= remove.bottom;
      }));
      assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if (process.env.ROSTER_SHOTS) await box.locator('.roster-body').first().screenshot({
        path:process.env.ROSTER_SHOTS+'periods-'+width+'.png'});
    }
    await recordResponse.click();
    await button('Confirm and save finding').waitFor();
    const reply = (await current()).updates.at(-1).roster_record;
    assert.equal(reply.method,'MANUAL');
    assert.equal(reply.result,'PENDING');
    assert.deepEqual(reply.periods,[{start:'2026-02-01',end:'2026-11-30'},{start:'2026-04-01',end:'2026-06-30'}]);
    await box.getByText(rosterNotes.CONFLICT,{exact:true}).first().waitFor();
    await box.getByLabel(/I compared the provider/).check();
    await button('Confirm and save finding').click();
    await box.getByText('Roster reviewed').waitFor();
    const conflict = await current();
    assert.equal(conflict.updates.at(-1).roster_record.result,'CONFLICT');
    assert.deepEqual([conflict.owner,conflict.escalated,conflict.claim,conflict.payment],['BENEFITS',true,'HELD','NONE']);
    assert.equal(await button('Resolve and return to review').count(),0);
    const fresh = {...receive,version:conflict.version,rosterStep:{...receive.rosterStep,
      periods:[{start:'2026-04-01',end:'2026-06-30'}]}};
    await store.command(fresh,'benefits');
    assert.equal((await current()).updates.at(-1).roster_record.result,'PENDING');
    console.log('Roster inspection, reload, dated outcomes, role gates, concurrent submission and held return passed.');
  },store).finally(()=>receipts.close());
}));
