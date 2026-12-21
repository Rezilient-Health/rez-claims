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
      console.log('Versioned roster cutoff held an otherwise eligible service without payment.');
    },store);
  } finally {
    await worker.close();
    await store.close();
    await receipts.close();
  }
});
