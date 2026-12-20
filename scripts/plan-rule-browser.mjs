import assert from 'node:assert/strict';
import { planNote, planProgress, reviewAuditCsv } from '@rez-claims/contracts';
import { createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { withControlBrowser } from './control-browser.mjs';

await browserSandbox(lab => stage(lab, 2, async ({store, ids}) => {
  const current = async batch => (await store.list(undefined,batch))[0].claims.find(c=>c.scenario==='zero-pay');
  const receipts = createReceiptStore(lab.url);
  await withControlBrowser(lab.root, receipts, async (page,origin) => {
    const box = page.getByRole('region',{name:'Plan rule review'});
    const button = name => page.getByRole('button',{name,exact:true});
    const first = await current(ids[0]);
    const request = {id:first.id,version:first.version,action:'review_update',operation:'ASSIGN',
      owner:'REVIEWER',note:planNote('REQUEST'),planCheck:{step:'REQUEST',confirmed:true}};
    for (const role of ['admin','finance','observer','benefits','pricing'])
      await assert.rejects(store.command(request,role));
    await assert.rejects(store.command({...request,planCheck:undefined},'reviewer'));
    await assert.rejects(store.command({...request,planCheck:{step:'VERIFY',confirmed:true},note:planNote('VERIFY')},'reviewer'));
    const open = async batch => {
      const c = await current(batch);
      await page.goto(origin+'/runs?batch='+batch+'&claim='+c.id);
      await page.locator('.claim-id-tools').waitFor();
    };
    const enter = async kind => {
      await box.getByLabel('Rule type').selectOption(kind);
      for (const [label,value] of Object.entries({'Plan ID':'ALPHA',Section:'B-4','Document version':'V2',
        'Effective from':'2026-01-01',Through:'2026-01-31'})) await box.getByLabel(label,{exact:true}).fill(value);
      assert.ok(await box.getByRole('checkbox').isDisabled());
      await box.getByLabel('Through').fill('2026-12-31');
      await box.getByRole('checkbox').check();
      await box.getByLabel('Section',{exact:true}).fill('B-5');
      assert.ok(!await box.getByRole('checkbox').isChecked());
    };
    const click = async (batch,name,step) => {
      const action = box.getByRole('button',{name,exact:true});
      assert.ok(await action.isDisabled());
      await box.getByRole('checkbox').check();
      const saved = page.waitForResponse(r=>r.url().endsWith('/api/local-runs') && r.request().method()==='POST' && r.ok(),
        {timeout:5000});
      await action.click();
      await saved;
      const next = await current(batch);
      assert.equal(planProgress(next.updates),step);
      assert.deepEqual([next.claim,next.payment,next.remit],['HELD','NONE','NONE']);
      await open(batch);
    };
    await open(ids[0]);
    await page.getByRole('switch').click();
    await page.getByLabel('What needs resolution?').selectOption('PLAN');
    await click(ids[0],'Record external request','REQUEST');
    await assert.rejects(store.command(request,'reviewer'));
    const waitingForRule = await current(ids[0]);
    const draft = {...request,operation:'NOTE',version:waitingForRule.version,note:planNote('DRAFT'),
      planCheck:{step:'DRAFT',confirmed:true}};
    await assert.rejects(store.command(draft,'reviewer'));
    await assert.rejects(store.command({...draft,planCheck:{...draft.planCheck,reference:{
      kind:'BUNDLE',plan:'A',section:'S',version:'V',start:'2025-01-01',end:'2025-12-31'}}},'reviewer'));
    await box.getByRole('combobox').selectOption('DRAFT');
    await enter('BUNDLE');
    if (process.env.PLAN_SHOTS) await box.screenshot({path:process.env.PLAN_SHOTS+'entry.png'});
    await click(ids[0],'Add missing rule reference','DRAFT');
    await box.getByRole('combobox').selectOption('VERIFY');
    await box.getByRole('checkbox').check();
    await box.getByRole('combobox').selectOption('REJECT');
    await click(ids[0],'Return for clarification','REJECT');
    await box.getByRole('combobox').selectOption('CORRECT');
    await enter('COST_SHARE');
    await click(ids[0],'Correct rule reference','CORRECT');
    await box.getByRole('combobox').selectOption('VERIFY');
    for (const width of [1440,768,430,390,320]) {
      await page.setViewportSize({width,height:900});
      if (width===768) await button('Claim actions').click();
      assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if (process.env.PLAN_SHOTS) await box.screenshot({path:process.env.PLAN_SHOTS+width+'.png'});
    }
    await page.setViewportSize({width:1440,height:900});
    await click(ids[0],'Confirm rule reference','VERIFY');
    await page.getByText(/Plan reference verified/).waitFor();
    assert.equal(await page.locator('option[value=PLAN]').count(),0);
    await page.getByText(/Check the deductible/).first().waitFor();
    await button('Request accumulator evidence').click();
    const reason = page.getByLabel('What evidence is missing?');
    assert.match(await reason.inputValue(),/deductible balances/);
    assert.ok(await button('Save and keep on hold').isDisabled());
    await page.getByRole('switch').click();
    await page.getByText(/Source · Member cost share/).waitFor();
    assert.equal(await button('Investigate with AI').count(),0);
    if(process.env.PLAN_SHOTS) await page.getByRole('region',{name:'Zero payment resolution'}).screenshot({path:process.env.PLAN_SHOTS+'evidence.png'});
    await page.getByLabel('I reviewed the findings.').check();
    await button('Save and keep on hold').click();
    await page.getByText('Waiting for evidence',{exact:true}).waitFor();
    assert.equal(await button('Request accumulator evidence').count(),0);
    assert.equal(await page.getByText(/Source · Member cost share/).count(),0);
    const held=await current(ids[0]);
    assert.match(held.updates.at(-1).note,/deductible balances/);
    assert.deepEqual([held.claim,held.payment,held.remit],['HELD','NONE','NONE']);
    const support = page.getByRole('region',{name:'Supporting evidence'});
    const attest = support.getByRole('checkbox');
    const enterReply = async (source,outcome) => {
      await button('Record response').click();
      for (const [name,value] of Object.entries({'Response reference':source,
        'Service date':held.submission.lines[0].serviceDate,'Received date':new Date().toISOString().slice(0,10),
        'Plan ID':'ALPHA','Document section':'B-5','Source version':'V3'}))
        await support.getByLabel(name,{exact:true}).fill(value);
      await support.getByLabel('Evidence type').selectOption('COST_SHARE');
      await support.getByLabel('Response outcome').selectOption(outcome);
      assert.ok(await attest.isDisabled());
      await support.getByLabel('Source version').fill('V2');
      await attest.check();
      await support.getByLabel('Response reference').fill(source+'A');
      assert.equal(await attest.isChecked(),false);
      assert.ok(await button('Save response').isDisabled());
      await attest.check();
      if(outcome==='INCOMPLETE'){
        for (const width of [1440,768,430,390,320]) {
          await page.setViewportSize({width,height:900});
          if(width===768) await button('Claim actions').click();
          assert.ok(await support.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
          if(process.env.PLAN_SHOTS) await support.screenshot({path:process.env.PLAN_SHOTS+'support-'+width+'.png'});
        }
        await page.setViewportSize({width:1440,height:900});
      }
      const saved=page.waitForResponse(r=>r.url().endsWith('/api/local-runs') && r.request().method()==='POST');
      await button('Save response').click();
      assert.equal((await saved).status(),200);
      await support.getByText('Compare response',{exact:true}).waitFor();
      assert.equal(await attest.isChecked(),false);
    };
    await enterReply('SYN-FIRST','INCOMPLETE');
    assert.equal(await button('Confirm evidence').count(),0);
    await attest.check();
    await button('Dispute response').click();
    await support.getByText('Clarification requested').waitFor();
    await enterReply('SYN-SECOND','SUPPORTS');
    await open(ids[0]);
    assert.ok(await button('Confirm evidence').isDisabled());
    await attest.check();
    await button('Confirm evidence').click();
    await support.getByText('Policy disposition pending').waitFor();
    const resolved=await current(ids[0]);
    assert.deepEqual([resolved.claim,resolved.payment,resolved.remit],['HELD','NONE','NONE']);
    const csv = reviewAuditCsv((await store.list(undefined,ids[0]))[0],first.id);
    assert.match(csv,/PLAN_EVIDENCE_VERIFY/);
    assert.match(csv,/PLAN_SUPPORT_DISPUTE/);
    assert.match(csv,/PLAN_SUPPORT_CONFIRM/);
    assert.match(csv,/SYN-SECONDA/);
    assert.equal(csv.split(held.updates.at(-1).support_record.request).length>=6,true);
    await assert.rejects(lab.db.query("UPDATE local_review_actions SET note='Edited' WHERE claim_id=$1 AND support_record IS NOT NULL",[first.id]), /immutable/);
    assert.match(csv,/Section B-5/);
    await assert.rejects(lab.db.query("UPDATE local_review_actions SET note='Edited' WHERE claim_id=$1 AND plan_record IS NOT NULL",[first.id]), /immutable/);
    await button('Audit trail').click();
    await page.getByRole('dialog').getByText(/I rejected the proposed rule/).waitFor();
    await page.keyboard.press('Escape');
    const second = await current(ids[1]);
    await store.command({id:second.id,version:second.version,action:'review_update',owner:'BENEFITS',
      operation:'ESCALATE', note:'Verify the plan.'},'reviewer');
    await open(ids[1]);
    await page.getByRole('switch').click();
    await button('Check with plan administrator').click();
    await click(ids[1],'Record external request','REQUEST');
    const waiting = await current(ids[1]);
    await assert.rejects(store.command({id:waiting.id,version:waiting.version,action:'review_update',
      operation:'RETURN',confirmedReview:'CLAIM_EVIDENCE',owner:'REVIEWER',note:'Done.'},'benefits'));
    await box.getByRole('combobox').selectOption('CLARIFY');
    await click(ids[1],'Request clarification','CLARIFY');
    await box.getByRole('combobox').selectOption('MATCH');
    await enter('EXCLUSION');
    await click(ids[1],'Link the existing rule','MATCH');
    await box.getByRole('combobox').selectOption('VERIFY');
    await click(ids[1],'Confirm rule reference','VERIFY');
    assert.match(await page.getByLabel('Specialist note',{exact:true}).inputValue(), /Benefits verified/);
    await page.getByLabel(/I reviewed the claim evidence/).check();
    await button('Resolve and return to review').click();
    await page.getByText(/Plan reference verified/).waitFor();
    await button('Request exception evidence').waitFor();
    const returned = await current(ids[1]);
    assert.deepEqual([returned.owner,returned.escalated,returned.claim,returned.payment],['REVIEWER',false,'HELD','NONE']);
    console.log('Two internal paths, audit, source correction, role checks and held return verified.');
  },store).finally(()=>receipts.close());
}));
