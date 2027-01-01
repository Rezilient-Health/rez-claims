import assert from 'node:assert/strict';
import { createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { withControlBrowser } from './control-browser.mjs';

// The browser sees each role in turn. Writes use only the disposable sandbox.
await browserSandbox(lab => stage(lab, 1, async ({ store, ids: [batch] }) => {
  const receipts = createReceiptStore(lab.url);
  const current = async () => (await store.list(undefined, batch))[0].claims.find(c => c.scenario === 'zero-pay');
  const { id } = await current();
  await withControlBrowser(lab.root, receipts, async (page, origin) => {
    const button = name => page.getByRole('button', { name, exact: true });
    const decision = page.getByRole('region', { name: 'Zero payment resolution' });
    let url = origin + '/runs?batch=' + batch + '&claim=' + id;
    const policy = process.env.CLAIMS_MANUAL_DIST;
    let role;
    await page.route('**/api/operator', route => route.fulfill({ json: { role } }));
    if (policy) await page.addInitScript(() => localStorage.setItem('rez-claims:synthetic-guidance', 'on'));
    async function open(next, width = 1440) {
      role = next;
      await page.setViewportSize({width, height: 900});
      await page.goto(url);
      await page.getByRole('group', {name: /^Viewing as /}).waitFor();
      if (width < 1100) await button('Claim actions').click();
      assert.equal(await page.locator('.ai-launch').count(), 0);
      assert.equal(await page.locator('.ai-controls').count(), 0);
      if (policy || ['finance','admin','observer'].includes(role)) assert.equal(await page.locator('.review-path').count(), 0);
    }
    const capture = async (name, target) => {
      assert.ok(await target.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      if (process.env.CLAIMS_ROLE_SHOTS) await target.screenshot({path: process.env.CLAIMS_ROLE_SHOTS + name + '.png'});
    };
    if (policy) {
      await page.goto(origin + '/demo/flow?claim=WM-10472');
      await button('Restart demo').waitFor();
      assert.equal(await page.locator('.ai-controls,.ai-launch').count(), 0);
    }
    if (!policy) {
      role = 'reviewer';
      const { claims } = (await store.list(undefined, batch))[0];
      const held = claims.find(c => c.scenario === 'unlisted');
      const clean = claims.find(c => c.scenario === 'multi-line');
      const view = origin + '/runs?batch=' + batch + '&claim=' + held.id;
      const actions = page.getByRole('region', {name:'Claim actions'});
      for (const width of [1440, 390]) {
        await page.setViewportSize({width, height:900});
        await page.goto(origin + '/runs?batch=' + batch + '&claim=' + clean.id);
        const rates = page.locator('.claim-evidence .rates');
        await rates.locator('> summary').click();
        await rates.getByText('View line 2 in 837').click();
        const source = page.getByRole('dialog', { name: 'Received 837' });
        await source.getByText('6 · LX · Service line').waitFor();
        await source.getByText(/Recorded service matches/).waitFor();
        await page.keyboard.press('Escape');
        await source.waitFor({state:'detached'});
        if (width < 1100) await button('Claim actions').click();
        await button('Approve as priced').waitFor();
        assert.equal(await actions.locator('.ai-launch,.review-path').count(), 0);
        assert.equal(await actions.getByText('What to verify').count(), 0);
        await actions.getByText('Are all prerequisites complete for human adjudication?').waitFor();
        await capture('clean-' + width, actions);
        await page.goto(view);
        if (width < 1100) await button('Claim actions').click();
        const options = actions.locator('.review-options > summary');
        await options.waitFor();
        assert.equal(await actions.getByRole('button',{name:'Review exception',exact:true}).count(),1);
        assert.equal(await actions.locator('.review-path:visible, a:visible').count(),0);
        if (width < 1100) await options.click();
        if (width < 1100) await button('Back to guidance').click();
        await actions.getByText('AI recommendation', {exact:true}).waitFor();
        assert.equal(await page.locator('.ai-controls').count(), 0);
        await capture('context-' + width, actions);
        if (width >= 1100) await options.click();
        await button('Use manual workflow').click();
        assert.equal(await actions.locator('.ai-launch').count(), 0);
        await button('Back to guidance').waitFor();
      }
      assert.equal((await store.list(undefined, batch))[0].claims.find(c => c.id === held.id).version, held.version);
    }
    await open('finance');
    await decision.waitFor();
    assert.equal(await decision.locator('select,textarea,button:visible,a:visible').count(), 0);
    await capture('finance', decision);
    await open('reviewer');
    await decision.getByRole('combobox').selectOption('BENEFITS');
    await decision.getByRole('textbox').fill('Confirm the policy for this service.');
    await decision.getByRole('checkbox').check();
    await capture('reviewer', decision);
    await button('Send to Benefits').click();
    await page.getByText('Waiting for Benefits', {exact:true}).waitFor();
    const blocker = page.locator('.claim-blocker');
    await blocker.getByText('Blocked pending Benefits', {exact:true}).waitFor();
    await capture('benefitsBlocker', blocker);
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable:true,
      value:{writeText:async text => { window.handoff = text; }} }));
    assert.equal(await blocker.getByRole('button').count(), 0);
    await blocker.getByText('Escalation details').click();
    await blocker.getByRole('button',{name:'Copy follow-up'}).click();
    await blocker.getByRole('status').waitFor();
    const handoff = await page.evaluate(() => window.handoff);
    assert.ok(handoff.includes(id.slice(0,8).toUpperCase()) && handoff.includes('Benefits'));
    assert.ok(!handoff.includes('Confirm the policy'));
    await open('pricing');
    await page.getByText('Waiting for Benefits', {exact:true}).waitFor();
    const specialist = page.getByLabel('Specialist note', { exact: true });
    assert.equal(await specialist.count(), 0);
    await page.setViewportSize({width:320,height:900});
    await capture('mobileBlocker', blocker);
    await open('benefits', 320);
    await specialist.fill('The plan requires contract verification.');
    const outcome = page.locator('.specialist-outcome select');
    await outcome.selectOption('ASSIGN');
    await capture('benefits', page.locator('.escalation-case'));
    await button('Transfer to Pricing').click();
    await page.getByRole('dialog', {name:'Claim actions'}).waitFor({state:'hidden'});
    await open('pricing');
    await blocker.getByText('Blocked pending Finance · Pricing', {exact:true}).waitFor();
    await specialist.fill('The zero rate needs a corrected contract.');
    await page.getByLabel(/I reviewed the claim evidence/).check();
    await outcome.selectOption('NOTE');
    assert.equal(await button('Resolve and return to review').count(), 0);
    await outcome.selectOption('RETURN');
    assert.ok(await button('Resolve and return to review').isDisabled());
    await page.getByLabel(/I reviewed the claim evidence/).check();
    await capture('pricing', page.locator('.escalation-case'));
    await button('Resolve and return to review').click();
    await decision.waitFor();
    await open('admin');
    await decision.getByRole('link', {name:'Test a corrected schedule'}).waitFor();
    assert.equal(await decision.getByRole('combobox').count(), 0);
    await open('reviewer', 390);
    await decision.getByRole('combobox').waitFor();
    await capture('returned', decision);
    const result = await current();
    assert.deepEqual(result.updates.slice(-3).map(u => u.action), ['ESCALATE','ASSIGN','RETURN']);
    assert.equal(result.claim, 'HELD');
    assert.equal(result.payment, 'NONE');
    const run = (await store.list(undefined, batch))[0];
    const unlisted = run.claims.find(c => c.scenario === 'unlisted');
    url = origin + '/runs?batch=' + batch + '&claim=' + unlisted.id;
    await open('reviewer', 390);
    await button('Review exception').click();
    const form = page.locator('.role-fields');
    await form.getByLabel('Assign to role').selectOption('PRICING');
    await form.getByLabel('Internal note').fill('Verify the applicable rate.');
    await capture('routing', form);
    await button('Request specialist review').click();
    await page.getByRole('dialog', {name:'Claim actions'}).waitFor({state:'hidden'});
    await open('benefits');
    await page.getByText(/Waiting for Pricing/).first().waitFor();
    assert.equal(await specialist.count(), 0);
    await open('pricing');
    await outcome.selectOption('NOTE');
    await button('Add note and keep escalated').waitFor();
    await capture('rate', page.locator('.escalation-case'));
    assert.equal(await button('Resolve and return to review').count(), 0);

    // Render concurrent bank and clearinghouse work without submitting a reply.
    const paid = run.claims.find(c => c.scenario === 'professional');
    url = origin + '/runs?batch=' + batch + '&claim=' + paid.id;
    Object.assign(paid, { claim:'APPROVED', payment:'INITIATED', remit:'SENT' });
    paid.owner = 'REVIEWER';
    paid.updates.push({owner:'REVIEWER', acting_role:'REVIEWER', revision:paid.version,
      action:'NOTE', note:'Synthetic review.', at:new Date().toISOString(), actor_id:crypto.randomUUID()});
    paid.documents.push({...paid.documents[0], id:crypto.randomUUID(), kind:'835', sent:true, requested:null});
    await page.route('**/api/local-runs?batch=*', route => route.fulfill({json:[run]}));
    await open('reviewer');
    const menus = page.locator('.claim-record > .claim-menu > summary');
    await menus.nth(2).waitFor();
    for (const width of [320,390,430,768,1440]) {
      await page.setViewportSize({width,height:900});
      await page.evaluate(() => document.fonts.ready);
      const service = page.locator('.claim-record .run-line').first();
      const labels = service.locator('span b:visible');
      if (width <= 480) {
        assert.deepEqual(await labels.allTextContents(), ['Billed', 'Adjusted', 'Payable']);
        assert.ok(await service.evaluate(el => el.scrollWidth <= el.clientWidth));
      } else {
        assert.equal(await labels.count(), 0);
        assert.equal(await page.locator('.run-lines > b:visible').count(), 4);
      }
      const sizes = await menus.evaluateAll(nodes => nodes.map(el => {
        const box = el.getBoundingClientRect();
        return [box.x, box.width, box.height, getComputedStyle(el).paddingLeft];
      }));
      assert.equal(sizes.length, 3);
      for (const size of sizes) {
        assert.equal(size[2], 44);
        assert.deepEqual(size, sizes[0]);
      }
      if (process.env.CLAIMS_ROLE_SHOTS) await capture('menus' + width, page.locator('.claim-record'));
      for (const header of await menus.all()) {
        await header.click({position:{x:4,y:4}});
        assert.ok(await header.evaluate(el => el.parentElement.open));
        await header.click();
      }
    }
    await open('admin');
    const remittance = page.getByRole('group',{name:'Remittance responsibility'});
    assert.equal(await remittance.getByRole('button',{name:'Resolution paths'}).count(),0);
    await remittance.getByRole('button',{name:'Need help?'}).click();
    const recovery = page.getByRole('dialog',{name:'Resolution paths'});
    await recovery.getByText('Prepare FinThrive follow-up').click();
    const draft = recovery.getByLabel('Draft for FinThrive');
    assert.match(await draft.inputValue(),/do not retransmit/i);
    assert.ok(!(await draft.inputValue()).includes(id));
    await draft.fill('Review the acknowledgment status before replay.');
    await recovery.getByRole('button',{name:'Close'}).click();
    await open('admin', 320);
    assert.equal(await page.getByLabel('Simulated 835 response').isVisible(), false);
    await page.getByText('Test controls · Simulate gateway reply').click();
    await page.getByLabel('Simulated 835 response').selectOption('999_REJECTED');
    await button('Reject with 999').waitFor();
    assert.equal(await button('Simulate matching 999').count(), 0);
    const replyWidth = await page.getByLabel('Simulated 835 response').evaluate(el => el.offsetWidth);
    assert.ok(replyWidth >= 230);
    await capture('reply', page.locator('.next-step'));
    await open('finance');
    assert.equal(await page.getByLabel('Simulated 835 response').count(), 0);
    // The fixture changes payment state without posting the corresponding ledger entries.
    await blocker.getByText('Blocked pending Finance').waitFor();
    await blocker.getByText('Verify run ledger').waitFor();
    await blocker.getByRole('button', { name: 'Inspect audit evidence' }).click();
    await page.getByRole('dialog', { name: 'Claim audit trail' }).waitFor();
    await button('Close audit trail').click();
    assert.equal(await page.getByRole('group',{name:'Remittance responsibility'}).locator('button').count(), 0);
    assert.match(await page.locator('.claim-tasks > div').first().innerText(), /Finance/);
    await page.getByText('835 evidence · Awaiting confirmation').click();
    await page.getByText('835 response · Awaiting gateway reply').first().waitFor();
    await page.getByText('835 evidence · Awaiting confirmation').click();
    await capture('bank', page.locator('.next-step'));
    await open('observer');
    await page.getByText(/No action needed from you/).waitFor();
    assert.equal(await page.locator('.next-step button.run-button').count(), 0);
    console.log('Manual review passed through Benefits, Pricing and Claims Review with role-specific controls.');
  }, store, process.env.CLAIMS_MANUAL_DIST).finally(() => receipts.close());
}));
