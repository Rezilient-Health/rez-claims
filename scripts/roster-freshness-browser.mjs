import { referenceTemplate } from '@rez-claims/contracts';
import { confirmEvidence } from './investigation-steps.mjs';
import { browserSandbox } from './lab-db.mjs';
import { createReceiptStore, createLocalClaims } from '@rez-claims/db';
import { withControlBrowser } from './control-browser.mjs';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

await browserSandbox(async ({ url, root }) => {
  const receipts = createReceiptStore(url), store = createLocalClaims(url);
  const worker = await localRuns(url, root);
  try {
    await withControlBrowser(root, receipts, async (page, origin) => {
      const referenceVersion = 'SYN-LAB-STALE';
      await page.goto(origin + '/operations?tab=Reference%20data');
      await page.getByLabel('Draft version').fill(referenceVersion);
      const field = page.getByLabel('Roster verified through', {exact:true});
      await field.fill('2026-04-09');
      await page.getByRole('button',{name:/Members ·/}).click();
      await page.getByLabel('Find a record').fill('SYN-M0');
      await page.getByText('Request updated roster', {exact:true}).waitFor();
      for (const width of [1280,320]) {
        await page.setViewportSize({width,height:850});
        const form = field.locator('xpath=ancestor::fieldset');
        assert.ok(await form.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if (process.env.PLAN_SHOTS) await form.screenshot({path:process.env.PLAN_SHOTS+'freshness-'+width+'.png'});
      }
      await page.getByRole('button',{name:'Save test version'}).click();
      await page.getByText(/Saved. Use Run saved version/).waitFor();
      const id = randomUUID();
      await store.command({action:'start', id, trigger:'SETTLEMENT',referenceVersion});
      for(let i=0;i<60 && (await store.pending()).length;i++) {
        await worker.tick();
        await delay(100);
      }
      const [run] = await store.list(undefined,id);
      assert.equal(run.problem,null);
      const c = run.claims.find(row=>row.scenario==='professional');
      assert.equal(c.claim,'HELD');
      assert.equal(c.review.eligible,false);
      assert.equal(c.review.evidence[0].verifiedThrough,'2026-04-09');
      assert.equal(c.payment,'NONE');
      assert.ok(c.reasons.includes('NOT_ELIGIBLE_ON_DOS'));
      const button = name => page.getByRole('button',{name, exact:true});
      const panel = page.getByRole('dialog',{name:'AI investigation'});
      const current = async () => (await store.list(undefined,id))[0].claims.find(row=>row.id===c.id);
      const open = async width => {
        await page.setViewportSize({width,height:900});
        await page.goto(origin+'/runs?batch='+id+'&claim='+c.id);
        await page.locator('.claim-id-tools').waitFor();
      };
      const checkCutoff = async region => {
        const cutoff = region.locator('.roster-cutoff');
        await cutoff.getByText(/Line 1 · Service/).waitFor();
        assert.deepEqual(await cutoff.locator('time').allTextContents(),['2026-04-10','2026-04-09']);
        assert.ok(await cutoff.locator('time').evaluateAll(dates=>dates.every(d=>d.getClientRects().length===1)));
      };
      const combined = run.claims.find(row=>row.scenario==='unknown-provider');
      assert.deepEqual([...combined.reasons].sort(), ['NOT_ELIGIBLE_ON_DOS','PROVIDER_NOT_ON_LIST']);
      for (const width of [320,1440]) {
        await page.setViewportSize({width,height:900});
        await page.goto(origin+'/runs?batch='+id+'&claim='+combined.id);
        if (width===320) await button('Claim actions').click();
        await page.locator('.review-options > summary').click();
        const toggle = page.locator('button.review-path');
        await toggle.waitFor();
        if (await toggle.innerText()!=='Use manual workflow') await toggle.click();
        const combinedReview=page.getByRole('region',{name:'Roster and provider review'});
        await checkCutoff(combinedReview);
        await combinedReview.getByText('Provider check · Line 1').waitFor();
        assert.equal(await page.locator('.ai-launch').count(),0);
        if (process.env.PLAN_SHOTS) await combinedReview.screenshot({path:process.env.PLAN_SHOTS+'combined-'+width+'.png'});
        await button('Continue manual review').click();
        await checkCutoff(combinedReview);
        assert.equal(await button('Continue manual review').count(),0);
        assert.ok(await combinedReview.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      }
      const unchanged=(await store.list(undefined,id))[0].claims.find(row=>row.id===combined.id);
      assert.equal(unchanged.updates.length,0);
      assert.equal(unchanged.claim,'HELD');
      assert.equal(unchanged.payment,'NONE');
      for (const width of [320,1440]) {
        await open(width);
        if (width===320) await button('Claim actions').click();
        await page.locator('.review-options > summary').click();
        const toggle = page.locator('button.review-path');
        if (await toggle.innerText()==='Use manual workflow') await toggle.click();
        const manual = page.getByRole('region',{name:'Manual evidence check'});
        await checkCutoff(manual);
        assert.ok(await manual.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if (process.env.PLAN_SHOTS) await manual.screenshot({path:process.env.PLAN_SHOTS+'manual-'+width+'.png'});
        if (width===1440) await toggle.click();
      }
      assert.equal((await current()).updates.length,0);
      await button('Review exception').click();
      await confirmEvidence(panel);
      await checkCutoff(panel);
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if(process.env.PLAN_SHOTS) await panel.screenshot({path:process.env.PLAN_SHOTS+'assisted-1440.png'});
      await button('Approve suggestion').click();
      assert.equal((await current()).escalated,false);
      const handoff = page.waitForResponse(r=>r.request().method()==='POST' && r.url().includes('/api/local-runs'));
      await button('Send escalation to Benefits').click();
      assert.ok((await handoff).ok());
      await page.getByRole('heading',{name:'Escalated to Benefits',exact:true}).waitFor();
      const referred = await current();
      assert.equal(referred.owner,'BENEFITS');
      assert.match(referred.updates.at(-1).note,/updated eligibility roster/);
      await open(320);
      await button('Claim actions').click();
      await button('Review exception').click();
      await confirmEvidence(panel);
      await checkCutoff(panel);
      assert.match(await panel.getByLabel('Specialist note draft').inputValue(),/updated eligibility roster/);
      if(process.env.PLAN_SHOTS) await panel.screenshot({path:process.env.PLAN_SHOTS+'assisted-320.png'});
      await button('Approve suggestion').click();
      const recorded = page.waitForResponse(r=>r.request().method()==='POST' && r.url().includes('/api/local-runs'));
      await panel.getByRole('button',{name:'Save specialist note'}).click();
      assert.ok((await recorded).ok());
      await panel.waitFor({state:'hidden'});
      const saved = await current();
      assert.equal(saved.updates.length,2);
      assert.equal(saved.investigationSteps.length,2);
      assert.equal(saved.updates.at(-1).action,'NOTE');
      assert.equal(saved.claim,'HELD');
      assert.equal(saved.payment,'NONE');
      const mixedId = randomUUID();
      const mixedVersion = 'SYN-LAB-ZEROLINE';
      await store.importReference({...referenceTemplate,version:mixedVersion,
        entries:referenceTemplate.entries.map(row=>row.codeStart==='LAB'?{...row,rateCents:0}:row)});
      await store.command({action:'start',id:mixedId,trigger:'SETTLEMENT',referenceVersion:mixedVersion});
      for(let i=0;i<60 && (await store.pending()).length;i++) {
        await worker.tick();
        await delay(100);
      }
      const [mixedRun] = await store.list(undefined,mixedId);
      const mixed = mixedRun.claims.find(row=>row.scenario==='multi-line');
      assert.deepEqual(mixed.reasons,['ZERO_PAY_REVIEW']);
      assert.deepEqual(mixed.review.lines.map(line=>line.paid),[12500,0]);
      assert.equal(mixed.review.total,12500);
      assert.equal(mixed.claim,'HELD');
      assert.equal(mixed.payment,'NONE');
      for (const width of [320,1440]) {
        await page.setViewportSize({width,height:900});
        await page.goto(origin+'/runs?batch='+mixedId+'&claim='+mixed.id);
        if (width===320) await button('Claim actions').click();
        await page.locator('.review-options > summary').click();
        const toggle = page.locator('button.review-path');
        await toggle.waitFor();
        if ((await toggle.innerText()==='Use manual workflow') !== (width===1440)) await toggle.click();
        const card=page.getByRole('region',{name:'Zero-pay services'});
        await card.getByText(/Line 2 · LAB/).waitFor();
        assert.equal(await card.getByText(/VISIT/).count(),0);
        assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if (process.env.PLAN_SHOTS) await card.screenshot({path:process.env.PLAN_SHOTS+'mixed-'+width+'.png'});
      }
      console.log('Versioned roster cutoff held an otherwise eligible service without payment.');
    },store);
  } finally {
    await worker.close();
    await store.close();
    await receipts.close();
  }
});
