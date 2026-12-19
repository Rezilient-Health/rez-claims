import assert from 'node:assert/strict';
import { planNote, planProgress } from '@rez-claims/contracts';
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
    await box.getByRole('combobox').selectOption('DRAFT');
    await click(ids[0],'Add missing rule reference','DRAFT');
    await box.getByRole('combobox').selectOption('VERIFY');
    await box.getByRole('checkbox').check();
    await box.getByRole('combobox').selectOption('REJECT');
    await click(ids[0],'Return for clarification','REJECT');
    await box.getByRole('combobox').selectOption('CORRECT');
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
    await click(ids[1],'Link the existing rule','MATCH');
    await box.getByRole('combobox').selectOption('VERIFY');
    await click(ids[1],'Confirm rule reference','VERIFY');
    await page.getByLabel('Specialist note',{exact:true}).fill('Plan reference confirmed. Keep the zero rate on hold.');
    await page.getByLabel(/I reviewed the claim evidence/).check();
    await button('Resolve and return to review').click();
    await page.getByText(/Plan reference verified/).waitFor();
    const returned = await current(ids[1]);
    assert.deepEqual([returned.owner,returned.escalated,returned.claim,returned.payment],['REVIEWER',false,'HELD','NONE']);
    console.log('Two internal paths, audit, source correction, role checks and held return verified.');
  },store).finally(()=>receipts.close());
}));
