import assert from 'node:assert/strict';
import { confirmEvidence } from './investigation-steps.mjs';

export async function manualContinuation(page, origin, store, batch) {
  const button = name => page.getByRole('button', { name, exact: true });
  const panel = page.getByRole('dialog', { name: 'AI investigation' });
  const claims = async () => (await store.list(undefined, batch))[0].claims;
  const preference = () => page.evaluate(() => localStorage.getItem('rez-claims:synthetic-guidance'));
  for (const [scenario, width, fault] of [
    ['unknown-provider', 320, 'decline'],
    ['unlisted', 1440, 'lost'],
    ['zero-pay', 320, 'rejected'],
    ['below-rate', 320, 'conflict'],
  ]) {
    const claim = (await claims()).find(c => c.scenario === scenario);
    let writes = 0;
    const intercept = async route => {
      const request = route.request();
      if (request.method() !== 'POST' || request.postDataJSON().action !== 'investigation_step')
        return route.continue();
      writes++;
      if (fault === 'rejected') return route.fulfill({status:503,json:{}});
      if (fault === 'conflict') {
        const response = await route.fetch();
        assert.ok(response.ok());
        await page.route('**/api/local-runs?**', async refresh => {
          const original = await refresh.fetch();
          const runs = await original.json();
          const current = runs.find(r=>r.id===batch).claims.find(c=>c.id===claim.id);
          current.investigationSteps[0].evidence.source = 'f'.repeat(64);
          await refresh.fulfill({json:runs});
        });
        return route.abort();
      }
      if (fault === 'lost' && request.postDataJSON().step === 'DECLINED') {
        const response = await route.fetch();
        assert.ok(response.ok());
        return route.abort();
      }
      return route.continue();
    };
    await page.route('**/api/local-runs', intercept);
    await page.setViewportSize({width,height:850});
    await page.goto(origin + '/runs?batch=' + batch + '&claim=' + claim.id);
    if (width === 320) await button('Claim actions').click();
    const before = await preference();
    await button('Review exception').click();
    if (fault === 'rejected' || fault === 'conflict') {
      await button('Show evidence').click();
      await panel.getByRole('checkbox',{name:/I reviewed the evidence/}).check();
      await button('Confirm review and continue').click();
      if (fault === 'conflict') {
        await panel.getByText(/audit record does not match/).waitFor();
        assert.equal(await panel.getByRole('button',{name:/Continue manual review|Approve suggestion/}).count(),0);
        if (process.env.CONTINUE_SHOTS) await panel.screenshot({path:process.env.CONTINUE_SHOTS+'conflict.png'});
        assert.equal(writes,1);
        const after = (await claims()).find(c=>c.id===claim.id);
        assert.equal(after.version,claim.version);
        assert.deepEqual(after.updates,claim.updates);
        assert.deepEqual(after.investigationSteps.map(s=>s.step),['REVIEWED']);
        await page.unroute('**/api/local-runs?**');
        await page.unroute('**/api/local-runs',intercept);
        continue;
      }
      await panel.getByText(/not found in the refreshed audit trail/).waitFor();
    } else {
      await confirmEvidence(panel);
      await button('Decline suggestion').click();
      await panel.getByText(fault === 'lost' ? /Decline saved/ : /Suggestion declined/).waitFor();
    }
    if (process.env.CONTINUE_SHOTS) await panel.screenshot({path:process.env.CONTINUE_SHOTS+fault+'.png'});
    await button('Continue manual review').click();
    await panel.waitFor({state:'hidden'});
    const box = page.getByRole('region',{name:'Claim actions'});
    await box.waitFor();
    if (scenario === 'zero-pay') {
      const decision = box.getByLabel('What needs resolution?');
      await decision.waitFor();
      assert.equal(await decision.inputValue(),'');
    } else {
      await box.getByRole('button',{name:'Close manual review'}).waitFor();
      await box.locator('select[name=team]').waitFor();
      assert.equal(await box.locator('input[name=note]').inputValue(),'');
    }
    assert.equal(await preference(),before);
    assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if (process.env.CONTINUE_SHOTS) await box.screenshot({path:process.env.CONTINUE_SHOTS+fault+'-form.png'});
    const current = (await claims()).find(c=>c.id===claim.id);
    assert.equal(writes, fault === 'rejected' ? 1 : 2);
    assert.deepEqual((current.investigationSteps ?? []).map(s=>s.step).sort(),
      fault === 'rejected' ? [] : ['DECLINED','REVIEWED']);
    assert.deepEqual(current.updates,claim.updates);
    assert.equal(current.version,claim.version);
    assert.equal(current.claim,'HELD');
    assert.equal(current.payment,'NONE');
    await page.unroute('**/api/local-runs',intercept);
    if (scenario !== 'zero-pay') {
      const owner = scenario === 'unknown-provider' ? 'BENEFITS' : 'PRICING';
      await box.locator('select[name=team]').selectOption(owner);
      await box.locator('input[name=note]').fill('Verify the dated source.');
      await button('Escalate to selected specialist').click();
      await page.getByText('Escalated to '+(owner==='BENEFITS'?'Benefits':'Pricing'),{exact:true}).first().waitFor();
      const sent = (await claims()).find(c=>c.id===claim.id);
      assert.equal(sent.owner,owner);
      assert.equal(sent.updates.length,1);
      assert.equal(sent.payment,'NONE');
    }
  }
  console.log('Manual routing after decline, lost response and failed review verified.');
}
