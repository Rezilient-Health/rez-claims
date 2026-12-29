import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { referenceTemplate, planNote, planProgress, reviewAuditCsv } from '@rez-claims/contracts';
import { createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { withControlBrowser } from './control-browser.mjs';

await browserSandbox(lab => stage(lab, 5, async ({store, ids}) => {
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
    // A balanced-looking zero total can hide a stale line. Reproduce a
    // restored review without changing the original 837 or the signed rate.
    const withStaleAdjustment = async (id, act) => {
      const { review } = (await lab.db.query('SELECT review FROM local_claims WHERE id=$1', [id])).rows[0];
      assert.notEqual(review.lines[0].adjustment, 1);
      await lab.db.query("UPDATE local_claims SET review=jsonb_set(review,'{lines,0,adjustment}','1') WHERE id=$1", [id]);
      try {
        await act();
      } finally {
        await lab.db.query('UPDATE local_claims SET review=$1 WHERE id=$2', [review,id]);
      }
    };
    await withStaleAdjustment(first.id, () =>
      assert.rejects(store.command(request, 'reviewer'), /REPRICE_REQUIRED/));
    assert.deepEqual(await current(ids[0]), first);
    const open = async batch => {
      const c = await current(batch);
      await page.goto(origin+'/runs?batch='+batch+'&claim='+c.id);
      await page.locator('.claim-id-tools').waitFor();
    };
    const written = {authority:'SYN-PLAN',source:'SYN-TERM',received:'2026-04-11'};
    const fillSource = async () => {
      await box.getByLabel('Responding authority').fill(written.authority);
      await box.getByLabel('Response reference').fill(written.source);
      await box.getByLabel('Received on').fill(written.received);
    };
    const enter = async kind => {
      await fillSource();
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
      if(step==='CLARIFY') await box.getByText('Awaiting clarification').waitFor();
      if(step==='CANCEL') await page.getByText(/Request withdrawn/).first().waitFor();
      if(['MATCH','DRAFT','CORRECT'].includes(step)) await box.getByLabel('Verification outcome').waitFor();
      const next = await current(batch);
      assert.equal(planProgress(next.updates),step);
      assert.deepEqual([next.claim,next.payment,next.remit],['HELD','NONE','NONE']);
      await open(batch);
    };
    for (const [batch,role] of [[ids[2],'reviewer'],[ids[3],'benefits']]) {
      const initial=await current(batch);
      if(role==='benefits') await store.command({id:initial.id,version:initial.version,action:'review_update',
        owner:'BENEFITS',operation:'ESCALATE',note:'Verify the plan.'},'reviewer');
      await open(batch);
      const toggle=page.locator('button.review-path');
      if(role==='reviewer')await page.getByLabel('What needs resolution?').selectOption('PLAN');
      else await button('Check with plan administrator').click();
      await toggle.click();
      await click(batch,'Record external request','REQUEST');
      await button('Prepare enrollment request').click();
      assert.equal(await box.getByLabel('What needs clarification?').inputValue(),'ENROLLMENT');
      await box.getByLabel('External response').selectOption('NO_RULE');
      await box.getByLabel('Response reference').fill('SYN-REPLY');
      await box.getByLabel('Received on').fill('2026-04-11');
      await box.getByLabel('Responding authority').fill('SYN-ADMIN');
      await toggle.click();
      assert.equal(await box.getByLabel('Responding authority').inputValue(),'SYN-ADMIN');
      assert.equal(await box.getByLabel('Response reference').inputValue(),'SYN-REPLY');
      const pending=await current(batch);
      const absence={authority:'SYN-ADMIN',source:'SYN-REPLY',received:'2026-04-11',service:'ZERO',serviceDate:'2026-04-10'};
      const cmd={...request,id:pending.id,version:pending.version,owner:role.toUpperCase(),operation:'NOTE',
        note:planNote('NO_RULE'),planCheck:{step:'NO_RULE',confirmed:true,absence}};
      await assert.rejects(store.command(cmd,role==='reviewer'?'benefits':'reviewer'));
      for (const invalid of [undefined,{...absence,authority:undefined},{...absence,service:'OTHER'},{...absence,received:'2099-01-01'}])
        await assert.rejects(store.command({...cmd,planCheck:{...cmd.planCheck,absence:invalid}},role));
      for(const width of [390,1440]){
        await page.setViewportSize({width,height:900});
        if(width===390) await button('Claim actions').click();
        await box.waitFor();
        assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if(process.env.PLAN_SHOTS) await box.screenshot({path:process.env.PLAN_SHOTS+role+width+'.png'});
      }
      await click(batch,'Record no governing rule','NO_RULE');
      await assert.rejects(store.command(cmd,role));
      if(role==='benefits'){
        await page.getByLabel(/I reviewed the claim evidence/).check();
        await button('Resolve and return to review').click();
      }
      await button('Review new written evidence').waitFor({timeout:5000});
      const held=await current(batch);
      assert.deepEqual([held.owner,held.escalated,held.claim,held.payment,held.remit],['REVIEWER',false,'HELD','NONE','NONE']);
      assert.match(reviewAuditCsv((await store.list(undefined,batch))[0],held.id),/SYN-ADMIN.*SYN-REPLY.*2026-04-11/);
      await page.goto(origin+'/?team=reviewer&search=Manual%20policy%20review');
      await page.getByRole('link',{name:held.id.slice(0,8).toUpperCase(),exact:true}).waitFor({timeout:5000});
    }
    await open(ids[0]);
    await page.locator('button.review-path').click();
    await page.getByLabel('What needs resolution?').selectOption('PLAN');
    await click(ids[0],'Record external request','REQUEST');
    await assert.rejects(store.command(request,'reviewer'));
    const waitingForRule = await current(ids[0]);
    const draft = {...request,operation:'NOTE',version:waitingForRule.version,note:planNote('DRAFT'),
      planCheck:{step:'DRAFT',confirmed:true}};
    await assert.rejects(store.command(draft,'reviewer'));
    const ref={kind:'BUNDLE',plan:'A',section:'S',version:'V',start:'2026-01-01',end:'2026-12-31'};
    for(const response of [undefined,{...written,received:'2099-01-01'}])
      await assert.rejects(store.command({...draft,planCheck:{...draft.planCheck,reference:ref,written:response}},'reviewer'));
    for (const [step,reason] of [['CLARIFY',undefined],['CANCEL','DATES'],['CLARIFY','RATE']]) {
      await assert.rejects(store.command({...draft,note:planNote(step),planCheck:{step,reason,confirmed:true}},'reviewer'));
    }
    await assert.rejects(store.command({...draft,planCheck:{...draft.planCheck,written,reference:{
      kind:'BUNDLE',plan:'A',section:'S',version:'V',start:'2025-01-01',end:'2025-12-31'}}},'reviewer'));
    await box.getByRole('combobox').selectOption('MATCH');
    await box.getByText(/Missing enrollment/).waitFor();
    await button('Prepare clarification').click();
    await box.getByLabel('What needs clarification?').selectOption('DATES');
    for (const width of [1440,768,390,320]) {
      await page.setViewportSize({width,height:900});
      if(width===768) await button('Claim actions').click();
      assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if (process.env.PLAN_SHOTS) await box.screenshot({path:process.env.PLAN_SHOTS+'clarify-'+width+'.png'});
    }
    await page.setViewportSize({width:1440,height:900});
    assert.match(await box.getByRole('textbox').inputValue(), /2026-04-10/);
    await box.getByRole('checkbox').check();
    await box.getByLabel('External response').selectOption('CANCEL');
    await box.getByLabel('Reason for withdrawal').selectOption('WRONG_SOURCE');
    if (process.env.PLAN_SHOTS) await box.screenshot({path:process.env.PLAN_SHOTS+'cancel.png'});
    await click(ids[0],'Confirm withdrawal','CANCEL');
    await page.getByText(/Request withdrawn/).first().waitFor();
    await page.getByLabel('What needs resolution?').selectOption('PLAN');
    await click(ids[0],'Record external request','REQUEST');
    await box.getByRole('combobox').selectOption('DRAFT');
    await enter('BUNDLE');
    for(const width of [1440,320]){
      await page.setViewportSize({width,height:900});
      if(width===320)await button('Claim actions').click();
      const response=box.locator('.zero-finding').filter({hasText:'Written response'});
      await response.scrollIntoViewIfNeeded();
      assert.ok(await response.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if(process.env.PLAN_SHOTS)await response.screenshot({path:process.env.PLAN_SHOTS+'written-'+width+'.png'});
    }
    await page.setViewportSize({width:1440,height:900});
    await box.getByText('How to handle ZERO').waitFor();
    await click(ids[0],'Save rule draft','DRAFT');
    await box.getByText(/Missing enrollment/).waitFor();
    const trail = (await store.planHistory(first.id,'reviewer')).correspondence;
    assert.deepEqual(trail.map(r=>r.step),['DRAFT','REQUEST','CANCEL','REQUEST']);
    assert.equal(trail[2].reason,'WRONG_SOURCE');
    assert.deepEqual(trail[0].written,written);
    assert.ok(trail.every(r=>r.team==='REVIEWER' && !('employee' in r)));
    assert.equal(await box.locator('option[value=SUBMIT]').count(),0);
    await box.getByRole('combobox').selectOption('VERIFY');
    await box.getByRole('checkbox').check();
    await box.getByRole('combobox').selectOption('REJECT');
    await click(ids[0],'Return for clarification','REJECT');
    const rejected = await current(ids[0]);
    const unchanged = {
      ...draft, version:rejected.version, note:planNote('CORRECT'),
      planCheck:{step:'CORRECT', confirmed:true, reference:trail[0].reference, written},
    };
    await assert.rejects(store.command(unchanged,'reviewer'), /INVALID_REVIEW_UPDATE/);
    assert.deepEqual(await current(ids[0]), rejected);
    await box.getByRole('combobox').selectOption('CORRECT');
    await fillSource();
    assert.ok(await box.getByRole('checkbox').isDisabled());
    assert.equal(await box.getByLabel('Section',{exact:true}).inputValue(),'B-5');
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
    const beforeVerification = await current(ids[0]);
    await withStaleAdjustment(first.id, async () => {
      await box.getByRole('checkbox').check();
      await button('Use rule for this claim').click();
      const alert = page.getByText(/The recorded decision could not be reproduced/).first();
      await alert.waitFor({timeout:5000});
      if (process.env.PLAN_SHOTS) await alert.screenshot({path:process.env.PLAN_SHOTS+'changed.png'});
    });
    assert.deepEqual(await current(ids[0]), beforeVerification);
    await open(ids[0]);
    await box.getByRole('combobox').selectOption('VERIFY');
    await click(ids[0],'Use rule for this claim','VERIFY');
    await page.getByText(/Plan reference verified/).waitFor();
    assert.equal(await page.locator('option[value=PLAN]').count(),0);
    await page.getByText(/Check the deductible/).first().waitFor();
    await button('Request accumulator evidence').click();
    const reason = page.getByLabel('What evidence is missing?');
    assert.match(await reason.inputValue(),/deductible balances/);
    assert.ok(await button('Save and keep on hold').isDisabled());
    await page.locator('button.review-path').click();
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
    const verifyQueue = async (title, width) => {
      await page.setViewportSize({width, height:900});
      await page.goto(origin+'/?team=reviewer&search='+encodeURIComponent(title));
      const link = page.getByRole('link',{name:first.id.slice(0,8).toUpperCase(),exact:true});
      await link.waitFor({timeout:10000});
      await page.getByText('Claims reviewer · '+title,{exact:true}).waitFor({timeout:5000});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      if(process.env.PLAN_SHOTS) await page.screenshot({path:process.env.PLAN_SHOTS+'queue-'+width+'.png',fullPage:true});
      await link.click();
      await page.locator('.claim-id-tools').waitFor();
      assert.equal(new URL(page.url()).searchParams.get('claim'), first.id);
      await page.setViewportSize({width:1440,height:900});
      await support.waitFor();
    };
    const followUp = async () => {
      const claim = await current(ids[0]);
      await store.command({
        action:'review_update', id:claim.id, version:claim.version, operation:'NOTE',
        owner:'REVIEWER', note:'Checked correspondence with the plan.',
      }, 'reviewer');
    };
    await followUp();
    await verifyQueue('Awaiting written evidence',1440);
    await support.getByText(/deductible balances/).waitFor();
    assert.equal(await button('Request accumulator evidence').count(), 0);
    assert.equal(await page.getByText(/Source · Member cost share/).count(), 0);
    if(process.env.PLAN_SHOTS) await support.screenshot({path:process.env.PLAN_SHOTS+'after-note.png'});
    const attest = support.getByRole('checkbox');
    const enterReply = async (source,outcome) => {
      await button('Record response').click();
      for (const [name,value] of Object.entries({'Response reference':source,
        'Service date':held.submission.lines[0].serviceDate,'Received date':new Date().toISOString().slice(0,10),
        'Plan ID':'ALPHA','Document section':'B-5','Source version':'V3'}))
        await support.getByLabel(name,{exact:true}).fill(value);
      await support.getByLabel('Evidence type').selectOption('COST_SHARE');
      await support.getByLabel('Response outcome').selectOption(outcome);
      assert.ok(await (outcome==='SUPPORTS' ? button('Check deductible balances') : attest).isDisabled());
      await support.getByLabel('Source version').fill('V2');
      if (outcome==='SUPPORTS') {
        await button('Check deductible balances').click();
        assert.ok(await attest.isDisabled());
        await support.getByLabel('Deductible structure').selectOption('EMBEDDED');
        for(const [name,value] of Object.entries({'Benefit period start':'2026-01-01','Benefit period end':'2026-12-31',
          'Opening balance date':'2026-04-10','Individual deductible':'1500','Individual credit':'500',
          'Family deductible':'3000','Family credit':'3000','Written allowed amount':'125',
          'Member coinsurance (%)':'20','Reported member share':'125'}))
          await support.getByLabel(name,{exact:true}).fill(value);
        assert.ok(await attest.isDisabled());
        await support.getByLabel('Family credit').fill('1000');
        await attest.check();
        await support.getByLabel('Family credit').fill('1100');
        assert.equal(await attest.isChecked(),false);
        await support.getByText('Member $125.00 · Plan $0.00').waitFor();
      }
      await attest.check();
      if(outcome==='SUPPORTS') await button('Edit response').click();
      await support.getByLabel('Response reference').fill(source+'A');
      if(outcome==='SUPPORTS') await button('Check deductible balances').click();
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
    await verifyQueue('Compare evidence response',390);
    assert.equal(await button('Confirm evidence').count(),0);
    await attest.check();
    await button('Dispute response').click();
    await support.getByText('Clarification requested').waitFor();
    await verifyQueue('Awaiting corrected evidence',768);
    await enterReply('SYN-SECOND','SUPPORTS');
    await open(ids[0]);
    for(const width of [1440,768,390,320]) {
      await page.setViewportSize({width,height:900});
      if(width===768) await button('Claim actions').click();
      await support.getByText('Member $125.00 · Plan $0.00').waitFor();
      assert.ok(await support.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if(process.env.PLAN_SHOTS) await support.screenshot({path:process.env.PLAN_SHOTS+'balances-'+width+'.png'});
    }
    await page.setViewportSize({width:1440,height:900});
    assert.ok(await button('Confirm evidence').isDisabled());
    await attest.check();
    await button('Confirm evidence').click();
    await support.getByText('Pricing review needed').waitFor();
    await followUp();
    await verifyQueue('Pricing review needed',320);
    const resolved=await current(ids[0]);
    assert.deepEqual([resolved.claim,resolved.payment,resolved.remit],['HELD','NONE','NONE']);
    const csv = reviewAuditCsv((await store.list(undefined,ids[0]))[0],first.id);
    assert.match(csv,/PLAN_EVIDENCE_VERIFY/);
    assert.match(csv,/PLAN_SUPPORT_DISPUTE/);
    assert.match(csv,/PLAN_SUPPORT_CONFIRM/);
    assert.match(csv,/SYN-SECONDA/);
    assert.match(csv,/Family 110000 of 300000/);
    assert.equal(csv.split(held.updates.at(-1).support_record.request).length>=6,true);
    await assert.rejects(lab.db.query("UPDATE local_review_actions SET note='Edited' WHERE claim_id=$1 AND support_record IS NOT NULL",[first.id]), /immutable/);
    assert.match(csv,/Section B-5/);
    assert.match(csv,/Authority SYN-PLAN · Reference SYN-TERM · Received 2026-04-11/);
    await assert.rejects(lab.db.query("UPDATE local_review_actions SET note='Edited' WHERE claim_id=$1 AND plan_record IS NOT NULL",[first.id]), /immutable/);
    await button('Audit trail').click();
    await page.getByRole('dialog').getByText(/I rejected the proposed rule/).waitFor();
    await page.keyboard.press('Escape');
    assert.ok(await button('Send to Pricing').isDisabled());
    await attest.check();
    await button('Send to Pricing').click();
    await page.getByText(/Written allowance · SYN-SECONDA/).first().waitFor();
    const assigned = await current(ids[0]);
    assert.deepEqual([assigned.owner,assigned.escalated,assigned.claim,assigned.payment,assigned.remit],
      ['PRICING',true,'HELD','NONE','NONE']);
    const price = page.getByRole('region',{name:'Allowance review'});
    const finding = price.getByLabel('Pricing finding');
    await price.getByText('Difference · $125.00').waitFor();
    await price.getByText('Suggested check').waitFor();
    assert.equal(await button('Investigate with AI').count(),0);
    for (const width of [1440,768,390,320]) {
      await page.setViewportSize({width,height:900});
      if(width===768) await button('Claim actions').click();
      assert.ok(await price.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if(process.env.PLAN_SHOTS) await price.screenshot({path:process.env.PLAN_SHOTS+'pricing-'+width+'.png'});
    }
    await page.setViewportSize({width:1440,height:900});
    await finding.selectOption('SOURCE_DISPUTE');
    await price.getByRole('checkbox').check();
    await finding.selectOption('RATE_DISPUTE');
    assert.ok(await button('Record schedule discrepancy').isDisabled());
    await price.getByRole('checkbox').check();
    await button('Record schedule discrepancy').click();
    await price.getByText('Schedule correction pending').waitFor();
    await open(ids[0]);
    await price.getByText('Schedule correction pending').waitFor();
    const correction = price.getByRole('link',{name:'Compare corrected schedule'});
    await correction.waitFor();
    assert.ok((await correction.getAttribute('href')).includes(first.id));
    const disputed = await current(ids[0]);
    const disputeEvent = disputed.updates.at(-1).support_record.event;
    for (const [version,rateCents] of [['SYN-LAB-WRONG',9500],['SYN-LAB-RIGHT',12500]]) {
      await store.importReference({...referenceTemplate,version,
        entries:referenceTemplate.entries.map(e=>e.codeStart==='ZERO'?{...e,rateCents}:e)});
    }
    const replay = {action:'start',trigger:'SETTLEMENT',id:randomUUID(),replayOf:first.id,
      disputeEvent,referenceVersion:'SYN-LAB-RIGHT'};
    const importAudit = (await lab.db.query(
      "SELECT a.id FROM audit_events a JOIN local_references r ON r.id=a.entity_id WHERE r.version=$1 AND a.action='DRAFT_IMPORTED'",
      [replay.referenceVersion])).rows[0].id;
    const visible = async version => (await store.references()).some(r => r.version === version);
    const holdImport = async () => {
      assert.equal(await visible('SYN-LAB-RIGHT'), false);
      assert.equal(await visible('SYN-LAB-WRONG'), true);
      await assert.rejects(store.command(replay), /REFERENCE_CHANGED/);
      assert.equal((await lab.db.query('SELECT id FROM local_batches WHERE id=$1',[replay.id])).rowCount, 0);
    };
    await lab.db.query("UPDATE audit_events SET action='UNVERIFIED' WHERE id=$1",[importAudit]);
    await holdImport();
    await lab.db.query("UPDATE audit_events SET action='DRAFT_IMPORTED' WHERE id=$1",[importAudit]);
    const repeated = await lab.db.query(
      'INSERT INTO audit_events(actor,entity,entity_id,action) SELECT actor,entity,entity_id,action FROM audit_events WHERE id=$1 RETURNING id',
      [importAudit]);
    await holdImport();
    await lab.db.query('DELETE FROM audit_events WHERE id=$1',[repeated.rows[0].id]);
    assert.equal(await visible('SYN-LAB-RIGHT'), true);
    await assert.rejects(store.command({...replay,referenceVersion:'SYN-LAB-WRONG'}),/STALE/);
    await assert.rejects(store.command({...replay,disputeEvent:undefined}),/STALE/);
    await assert.rejects(store.command({...replay,disputeEvent:randomUUID()}),/STALE/);
    await correction.click();
    const picker = page.getByRole('combobox',{name:'Replay reference'});
    await picker.fill('WRONG');
    await page.getByRole('option',{name:'SYN-LAB-WRONG'}).click();
    await page.getByText(/The proposed rate differs/).waitFor();
    const startReplay = button('Replay with references');
    assert.ok(await startReplay.isDisabled());
    for(const width of [1440,320]) {
      await page.setViewportSize({width,height:850});
      const chooser = page.locator('.replay-picker');
      assert.ok(await chooser.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if(process.env.PLAN_SHOTS) await chooser.screenshot({path:process.env.PLAN_SHOTS+'disputed-'+width+'.png'});
    }
    await page.setViewportSize({width:1440,height:900});
    await picker.fill('RIGHT');
    await page.getByRole('option',{name:'SYN-LAB-RIGHT'}).click();
    assert.ok(await startReplay.isEnabled());
    await store.command(replay);
    await lab.db.query("UPDATE audit_events SET actor='unknown' WHERE id=$1",[importAudit]);
    await assert.rejects(store.reference(replay.id), /REFERENCE_CHANGED/);
    await lab.db.query("UPDATE audit_events SET actor='simulated reviewer' WHERE id=$1",[importAudit]);
    assert.equal((await store.reference(replay.id)).version, replay.referenceVersion);
    assert.equal((await current(ids[0])).version,disputed.version);
    await page.goto(origin+'/?team=admin&search=Compare%20corrected%20schedule');
    await page.getByText('Operations · Compare corrected schedule',{exact:true}).waitFor();
    await page.getByRole('link',{name:first.id.slice(0,8).toUpperCase(),exact:true}).click();
    await price.getByText('Schedule correction pending').waitFor();
    await page.locator('button.review-path').click();
    await finding.selectOption('SOURCE_DISPUTE');
    assert.ok(await button('Return for clarification').isDisabled());
    await price.getByRole('checkbox').check();
    await button('Return for clarification').click();
    await support.getByText('Clarification requested').waitFor();
    await verifyQueue('Obtain corrected allowance',390);
    await assert.rejects(store.command({...replay,id:randomUUID()}),/STALE/);
    const correctedSource = await current(ids[0]);
    assert.deepEqual([correctedSource.owner,correctedSource.escalated,correctedSource.claim,correctedSource.payment],
      ['REVIEWER',false,'HELD','NONE']);
    const log = reviewAuditCsv((await store.list(undefined,ids[0]))[0],first.id);
    for (const step of ['PRICE_REVIEW','RATE_DISPUTE','SOURCE_DISPUTE']) assert.match(log,new RegExp('PLAN_SUPPORT_'+step));
    await enterReply('SYN-THIRD','INCOMPLETE');
    await page.locator('button.review-path').click();
    const second = await current(ids[1]);
    await store.command({id:second.id,version:second.version,action:'review_update',owner:'BENEFITS',
      operation:'ESCALATE', note:'Verify the plan.'},'reviewer');
    await open(ids[1]);
    await page.locator('button.review-path').click();
    await button('Check with plan administrator').click();
    await click(ids[1],'Record external request','REQUEST');
    const waiting = await current(ids[1]);
    await assert.rejects(store.command({id:waiting.id,version:waiting.version,action:'review_update',
      operation:'RETURN',confirmedReview:'CLAIM_EVIDENCE',owner:'REVIEWER',note:'Done.'},'benefits'));
    await box.getByRole('combobox').selectOption('CLARIFY');
    await box.getByLabel('What needs clarification?').selectOption('VERSION');
    const benefitsMessage = await box.getByLabel('Request for the plan administrator').inputValue();
    await click(ids[1],'Record clarification request','CLARIFY');
    await box.getByText(benefitsMessage,{exact:true}).waitFor();
    assert.ok(reviewAuditCsv((await store.list(undefined,ids[1]))[0],(await current(ids[1])).id).includes(benefitsMessage));
    await box.getByText('Awaiting clarification').waitFor();
    const group='SYN-A', plan='SYN-P', start='2026-01-01',end='2026-12-31';
    await store.operate({action:'register_employer',revision:0,group,issuer:'SYN-I',roster:'SYN-R'});
    await store.operate({action:'add_route',revision:1,group,plan,start,end,system:'SYN-X',location:'SYN-N',schedule:'SYN-V1',contract:'SYN-C',funding:'SYN-F'});
    await store.operate({action:'add_coverage',revision:2,group,plan,start,end,eligibilityId:'SYN-M',individual:'SYN-I',personId:second.personId});
    const reference={plan, start,end,kind:'EXCLUSION',section:'B-5',version:'V2'};
    const proposal=await store.planChange({action:'propose',confirmed:true,written,line:{group,service:'ZERO',reference},base:0},'benefits');
    const {digest}=await store.planImpact(proposal.id,'sandbox');
    await store.planChange({action:'publish',confirmed:true,target:proposal.id,digest},'sandbox');
    await open(ids[1]);
    const waitingToLink = await current(ids[1]);
    for (const step of ['DRAFT','CORRECT']) {
      await assert.rejects(store.command({id:waitingToLink.id,version:waitingToLink.version,
        action:'review_update',operation:'NOTE',owner:'BENEFITS',note:planNote(step),
        planCheck:{step,confirmed:true,reference,written}},'benefits'), /STALE/);
    }
    assert.deepEqual(await current(ids[1]),waitingToLink);
    await box.getByRole('combobox').selectOption('DRAFT');
    await fillSource();
    await box.getByLabel('Rule type').selectOption(reference.kind);
    for (const [label,value] of Object.entries({'Plan ID':plan,Section:reference.section,
      'Document version':reference.version,'Effective from':start,Through:end}))
      await box.getByLabel(label,{exact:true}).fill(value);
    const existing = box.getByRole('button',{name:'Review existing rule'});
    await existing.waitFor();
    assert.equal(await box.getByRole('checkbox').count(),0);
    for (const width of [320,1440]) {
      await page.setViewportSize({width,height:900});
      if(width===320) await button('Claim actions').click();
      await existing.waitFor();
      const notice = box.getByRole('status').filter({hasText:'Existing rule · v1'});
      assert.ok(await notice.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if(process.env.PLAN_SHOTS) await notice.screenshot({path:process.env.PLAN_SHOTS+'existing-'+width+'.png'});
    }
    await existing.click();
    assert.equal(await box.getByRole('checkbox').isChecked(),false);
    assert.equal(await box.getByLabel('Response reference').inputValue(),written.source);
    await box.getByText(/Plan manager revision 1/).waitFor();
    if (process.env.PLAN_SHOTS) await box.screenshot({path:process.env.PLAN_SHOTS+'link.png'});
    const latest=await current(ids[1]);
    await assert.rejects(store.command({id:latest.id,version:latest.version,action:'review_update',operation:'NOTE',
      owner:'BENEFITS',note:planNote('MATCH'),planCheck:{step:'MATCH',confirmed:true,ruleId:proposal.id,written,
        reference:{...reference,section:'WRONG'}}},'benefits'));
    await fillSource();
    await click(ids[1],'Link the existing rule','MATCH');
    await box.getByRole('combobox').selectOption('VERIFY');
    await click(ids[1],'Confirm rule reference','VERIFY');
    const verifiedHistory = await store.planHistory(second.id,'benefits');
    const benefitsTrail = verifiedHistory.correspondence;
    assert.equal(verifiedHistory.verified[0].publication.request,proposal.id);
    assert.equal(verifiedHistory.verified[0].publication.version,1);
    assert.deepEqual(benefitsTrail.map(r=>r.step),['VERIFY','MATCH','CLARIFY','REQUEST']);
    assert.equal(benefitsTrail[2].clarification.text,benefitsMessage);
    assert.equal(benefitsTrail[2].reason,'VERSION');
    assert.ok(benefitsTrail.every(r=>r.team==='BENEFITS'));
    assert.equal((await current(ids[1])).updates.at(-1).plan_record.ruleId,proposal.id);
    assert.match(await page.getByLabel('Specialist note',{exact:true}).inputValue(), /Benefits verified/);
    await page.getByLabel(/I reviewed the claim evidence/).check();
    await button('Resolve and return to review').click();
    await page.getByText(/Plan reference verified/).waitFor();
    await button('Request exception evidence').waitFor();
    const returned = await current(ids[1]);
    assert.deepEqual([returned.owner,returned.escalated,returned.claim,returned.payment],['REVIEWER',false,'HELD','NONE']);
    // Keep a separate linked but unverified claim on the same enrollment.
    const pending = await current(ids[4]);
    assert.equal(pending.personId,second.personId);
    await store.command({...request,id:pending.id,version:pending.version},'reviewer');
    await store.command({...request,id:pending.id,version:(await current(ids[4])).version,
      operation:'NOTE',note:planNote('MATCH'),
      planCheck:{step:'MATCH',confirmed:true,ruleId:proposal.id,written,reference}},'reviewer');
    // Publishing a newer section must never turn the old claim link into a rollback proposal.
    const amendment=await store.planChange({action:'propose',confirmed:true,
      written:{...written,source:'SYN-AMEND'},base:1,
      line:{group,service:'ZERO',reference:{...reference,section:'B-6',version:'V3'}}},'benefits');
    const preview=await store.planImpact(amendment.id,'sandbox');
    await store.planChange({action:'publish',confirmed:true,target:amendment.id,digest:preview.digest},'sandbox');
    const amendedFinding=await store.planFinding(second.id,'reviewer');
    assert.equal(amendedFinding.request,amendment.id);
    assert.equal(amendedFinding.canLink,false);
    await assert.rejects(store.planChange({action:'link',group,base:2,confirmed:true,claim:second.id,revision:amendedFinding.revision},'reviewer'),/STALE/);
    const preserved=await current(ids[1]);
    assert.equal(preserved.updates.find(u=>u.plan_record?.step==='VERIFY').plan_record.ruleId,proposal.id);
    assert.deepEqual([preserved.claim,preserved.payment,preserved.remit],['HELD','NONE','NONE']);
    const afterAmendment=await store.planHistory(second.id,'reviewer');
    assert.deepEqual(afterAmendment.verified,verifiedHistory.verified);
    for (const width of [1440,390]) {
      await page.setViewportSize({width,height:900});
      await open(ids[1]);
      if (width===390) await button('Claim actions').click();
      const past=page.locator('.plan-history:visible').first();
      await past.getByText('Claim plan history',{exact:true}).click();
      await past.getByText('Plan revision 1',{exact:true}).waitFor();
      await past.getByText(/^Published /).first().waitFor();
      assert.ok(await past.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if(process.env.PLAN_SHOTS)await past.locator('.history-list > div').first()
        .screenshot({path:process.env.PLAN_SHOTS+'verified-'+width+'.png'});
    }
    const stale = await current(ids[4]);
    await assert.rejects(store.command({...request,id:pending.id,version:stale.version,
      operation:'NOTE',note:planNote('VERIFY'),planCheck:{step:'VERIFY',confirmed:true}},'reviewer'),/STALE/);
    for (const width of [1440,768,320]) {
      await page.setViewportSize({width,height:900});
      await open(ids[4]);
      if(width!==1440) await button('Claim actions').click();
      await box.getByText('Linked rule no longer matches').waitFor({timeout:5000});
      await box.getByText(/Current revision 2 .*B-6/).waitFor();
      const verify = box.getByLabel('Verification outcome').locator('option[value="VERIFY"]');
      assert.ok(await verify.evaluate(option=>option.disabled && option.matches(':disabled')),
        await box.getByLabel('Verification outcome').evaluate(el=>el.outerHTML));
      assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if(process.env.PLAN_SHOTS)await box.screenshot({path:process.env.PLAN_SHOTS+'changed-'+width+'.png'});
    }
    await page.setViewportSize({width:1440,height:900});
    await open(ids[4]);
    await box.getByLabel('Verification outcome').selectOption('REJECT');
    await click(ids[4],'Return for clarification','REJECT');
    await box.getByLabel('External response').selectOption('CLARIFY');
    await box.getByLabel('What needs clarification?').selectOption('CONFLICT');
    const claimsMessage = await box.getByLabel('Request for the plan administrator').inputValue();
    await click(ids[4],'Record clarification request','CLARIFY');
    await box.getByText(claimsMessage,{exact:true}).waitFor();
    assert.ok(reviewAuditCsv((await store.list(undefined,ids[4]))[0],(await current(ids[4])).id).includes(claimsMessage));
    const trailAfter = (await store.planHistory(pending.id,'reviewer')).correspondence;
    assert.deepEqual(trailAfter.map(r=>r.step),['CLARIFY','REJECT','MATCH','REQUEST']);
    assert.equal(trailAfter[0].clarification.text,claimsMessage);
    if(process.env.PLAN_SHOTS) for(const width of [1440,320]){
      await page.setViewportSize({width,height:900});
      if(width===320) await button('Claim actions').click();
      assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await box.screenshot({path:process.env.PLAN_SHOTS+'saved-'+width+'.png'});
    }
    assert.equal(trailAfter[0].reason,'CONFLICT');
    assert.equal(trailAfter[2].ruleId,proposal.id);
    assert.deepEqual(trailAfter[2].written,written);
    // A readable clarification is insufficient if its audit link did not survive restore.
    const auditId = trailAfter[0].event;
    const priorDigest = (await lab.db.query('SELECT review_digest FROM audit_events WHERE id=$1',[auditId])).rows[0].review_digest;
    const heldPlan = await current(ids[4]);
    const cancel = {id:pending.id,version:heldPlan.version,action:'review_update',operation:'NOTE',
      owner:'REVIEWER',note:planNote('CANCEL'),planCheck:{step:'CANCEL',reason:'WRONG_SOURCE',confirmed:true}};
    await lab.db.query('ALTER TABLE audit_events DISABLE TRIGGER preserve_review_link, DISABLE TRIGGER preserve_plan_event');
    try {
      await lab.db.query("UPDATE audit_events SET review_digest=repeat('0',64) WHERE id=$1",[auditId]);
      await assert.rejects(store.planHistory(pending.id,'reviewer'), /INVALID_HISTORY/);
      await assert.rejects(store.planFinding(pending.id,'reviewer'), /INVALID_HISTORY/);
      await assert.rejects(store.command(cancel,'reviewer'), /INVALID_HISTORY/);
      assert.equal((await current(ids[4])).version,heldPlan.version);
    } finally {
      await lab.db.query('UPDATE audit_events SET review_digest=$2 WHERE id=$1',[auditId,priorDigest]);
      await lab.db.query('ALTER TABLE audit_events ENABLE TRIGGER preserve_review_link, ENABLE TRIGGER preserve_plan_event');
    }
    assert.deepEqual((await store.planHistory(pending.id,'reviewer')).correspondence,trailAfter);
    await store.command(cancel,'reviewer');
    const withdrawn = await current(ids[4]);
    assert.deepEqual([withdrawn.claim,withdrawn.payment,withdrawn.remit],['HELD','NONE','NONE']);
    assert.equal((await store.planHistory(pending.id,'reviewer')).correspondence[0].step,'CANCEL');
    console.log('Two internal paths, audit, source correction, role checks and held return verified.');
  },store).finally(()=>receipts.close());
}));
