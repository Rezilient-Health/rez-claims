import { confirmEvidence } from './investigation-steps.mjs';
import assert from 'node:assert/strict';
import { createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { withControlBrowser } from './control-browser.mjs';

await browserSandbox(lab => stage(lab, 1, async ({ store, ids: [batch] }) => {
  const receipts = createReceiptStore(lab.url);
  const current = async () => (await store.list(undefined, batch))[0].claims.find(c => c.scenario === 'zero-pay');
  const { id } = await current();
  await withControlBrowser(lab.root, receipts, async (page, origin) => {
    const button = name => page.getByRole('button', { name, exact: true });
    const panel = page.getByRole('dialog', { name: 'AI investigation' });
    const preview = 'http://127.0.0.1:4311';
    const live = process.env.CLAIMS_TEST_LIVE === 'yes';
    const calls = [];
    page.on('console', message => {
      if (message.text().includes('4312')) console.log(message.text().slice(0,300));
    });
    page.on('response', r => {
      if (r.url().startsWith('http://127.0.0.1:4312/')) console.log('Lab status', r.status());
    });
    page.on('requestfailed', r => {
      if (r.url().startsWith('http://127.0.0.1:4312/')) console.log('Lab failure', r.failure()?.errorText);
    });
    await page.route(preview + (live ? '/api/**' : '/**'), async route => {
      const response = await route.fetch({url:origin + route.request().url().slice(preview.length)});
      await route.fulfill({response});
    });
    page.on('request', req => {
      if (req.url().startsWith('http://127.0.0.1:4312/') && req.method() === 'POST') calls.push(req.postDataJSON());
    });
    let unavailable = false;
    if (!live) await page.route('http://127.0.0.1:4312/**', route =>
      unavailable ? route.fulfill({status:503,json:{}}) : route.fulfill({json:route.request().url().endsWith('/feedback') ? {saved:true} : {
        provider:'Test adapter', version:'claims-review-v1', topic:'ZERO_PAY_REVIEW',
        id:crypto.randomUUID(), result:{gap:'RATE', check:'MODIFIERS', process:'RATE_HISTORY'},
      }}));
    await page.setViewportSize({width:1440,height:900});
    const run = button('Run AI analysis');
    const provider = (await store.list(undefined, batch))[0].claims.find(c => c.scenario === 'unknown-provider');
    for (const claim of [provider, await current()]) {
      await page.goto(preview + '/runs?batch=' + batch + '&claim=' + claim.id);
      await button('Escalate with AI').click();
      await confirmEvidence(panel);
      await button('Approve suggestion').waitFor();
      assert.equal(await page.locator('.model-review').count(), 0);
      if (claim.id === provider.id) {
        await panel.getByText(/No active roster match/).waitFor();
        await panel.getByText('Escalate to Benefits.', {exact:true}).waitFor();
        for (const width of [1440,768,430,390,320]) {
          await page.setViewportSize({width,height:900});
          assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
          if (process.env.CLAIMS_ROLE_SHOTS)
            await panel.screenshot({path:process.env.CLAIMS_ROLE_SHOTS + 'provider' + width + '.png'});
        }
        await page.setViewportSize({width:1440,height:900});
      }
      await panel.getByRole('button', { name: /Review confirmed/ }).click();
      await button('Back to decision').click();
      await button('Decline suggestion').click();
      await panel.getByText(/Suggestion declined/).waitFor();
      assert.equal(await run.count(),0);
    }
    assert.equal(calls.length,0);
    const before = await current();
    await page.goto(preview + '/operations?tab=Tests');
    await run.waitFor();
    await run.click();
    const section = page.getByRole('region', {name:'AI analysis',exact:true});
    await section.getByText('Check next').or(section.getByRole('alert')).waitFor({timeout:70000});
    assert.equal(await section.getByRole('alert').count(),0);
    assert.deepEqual(calls,[{topic:'ZERO_PAY_REVIEW'}]);
    await section.locator('summary').click();
    for (const width of [1440,768,430,390,320]) {
      await page.setViewportSize({width,height:900});
      assert.ok(await section.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      if (process.env.CLAIMS_ROLE_SHOTS)
        await section.screenshot({path:process.env.CLAIMS_ROLE_SHOTS + width + '.png'});
    }
    if (!live) {
      await button('Wrong check').click();
      await section.getByText('Feedback saved locally.').waitFor();
      assert.deepEqual(Object.keys(calls[1]).sort(), ['id','rating']);
      const pricing = page.getByRole('region',{name:'Pricing investigation'});
      const investigate = pricing.getByRole('button',{name:'Investigate schedule evidence'});
      assert.ok(await investigate.isDisabled());
      await page.route('http://127.0.0.1:4312/rate', async route => {
        const {investigateRate} = await import('./analysis/rate-lab.mjs');
        const topic = route.request().postDataJSON().topic;
        if (topic === 'competing') return route.fulfill({status:503,json:{}});
        const result = await investigateRate(topic, {complete:async()=>JSON.stringify(
          topic === 'signed' ? {finding:'SUPPORTS',citations:[1,2,3],gaps:[]} :
            {finding:'INSUFFICIENT',citations:[1,2],gaps:[3]})});
        return route.fulfill({json:result});
      });
      for (const [topic, expected] of [['missing',/Insufficient evidence/],['signed',/Amendment ready/],['competing',/Manual review needed/]]) {
        await pricing.getByRole('combobox').selectOption(topic);
        await pricing.getByRole('checkbox').check();
        await investigate.click();
        await pricing.getByText(expected).waitFor();
        if (topic==='competing') await pricing.getByText(/No tie-breaking rule/).waitFor();
        else await pricing.getByText(/Cited evidence/).waitFor();
        assert.deepEqual(calls.at(-1),{topic});
        assert.equal(await investigate.count(),0);
        for (const width of [1440,768,320]) {
          await page.setViewportSize({width,height:900});
          assert.ok(await pricing.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
          if (process.env.CLAIMS_ROLE_SHOTS)
            await pricing.screenshot({path:process.env.CLAIMS_ROLE_SHOTS+topic+width+'.png'});
        }
      }
      await pricing.getByRole('combobox').selectOption('missing');
      assert.equal(await investigate.count(),0);
      unavailable = true;
      await page.getByLabel('Fictional scenario').selectOption('PROVIDER_NOT_ON_LIST');
      await run.click();
      await section.getByRole('alert').waitFor();
      assert.deepEqual(calls.at(-1), {topic:'PROVIDER_NOT_ON_LIST'});
      await page.reload();
      await pricing.getByRole('checkbox').check();
      const count = calls.length;
      await pricing.getByRole('button',{name:'Review manually'}).click();
      await pricing.getByText(/Manual review needed/).waitFor();
      assert.equal(calls.length,count);
      await page.route('http://127.0.0.1:4312/rate',async route=>{
        const {investigateRate} = await import('./analysis/rate-lab.mjs');
        const result = await investigateRate('signed',{complete:async()=>JSON.stringify({
          finding:'SUPPORTS',citations:[1,2,3],gaps:[]})});
        return route.fulfill({json:{...result,citations:[]}});
      });
      await pricing.getByRole('combobox').selectOption('signed');
      await pricing.getByRole('checkbox').check();
      await investigate.click();
      await pricing.getByText(/Manual review needed/).waitFor();
      await pricing.getByText(/An authorized amendment/).waitFor();
      assert.equal(await pricing.getByText(/Amendment ready/).count(),0);
    }
    assert.deepEqual(await current(),before);
    assert.equal((await current()).payment,'NONE');
    console.log('Analysis remained separate from the claim decision.',live ? 'Live adapter' : 'Test adapter');
  }, store, process.env.CLAIMS_ANALYSIS_DIST ?? "dist").finally(() => receipts.close());
}));
