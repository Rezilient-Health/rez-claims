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
    const url = origin + '/runs?batch=' + batch + '&claim=' + id;
    const policy = process.env.CLAIMS_MANUAL_DIST;
    let role;
    await page.route('**/api/operator', route => route.fulfill({ json: { role } }));
    await page.addInitScript(pref => localStorage.setItem('rez-claims:synthetic-guidance', pref), policy ? 'on' : 'off');
    async function open(next, width = 1440) {
      role = next;
      await page.setViewportSize({width, height: 900});
      await page.goto(url);
      await page.getByText(/Signed in as/).first().waitFor();
      if (width < 1100) await button('Claim actions').click();
      assert.equal(await page.locator('.ai-launch').count(), 0);
      if (policy || role !== 'reviewer') assert.equal(await page.locator('.ai-controls').count(), 0);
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
    await open('pricing');
    await page.getByText('Waiting for Benefits', {exact:true}).waitFor();
    const specialist = page.getByLabel('Specialist note', { exact: true });
    assert.equal(await specialist.count(), 0);
    await open('benefits', 320);
    await specialist.fill('The plan requires contract verification.');
    const outcome = page.locator('.specialist-outcome select');
    await outcome.selectOption('ASSIGN');
    await capture('benefits', page.locator('.escalation-case'));
    await button('Transfer to Pricing').click();
    await page.getByRole('dialog', {name:'Claim actions'}).waitFor({state:'hidden'});
    await open('pricing');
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
    console.log('Manual review passed through Benefits, Pricing and Claims Review with role-specific controls.');
  }, store, process.env.CLAIMS_MANUAL_DIST).finally(() => receipts.close());
}));
