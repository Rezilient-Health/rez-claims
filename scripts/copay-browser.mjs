import assert from 'node:assert/strict';
import { createLocalClaims, createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { withControlBrowser } from './control-browser.mjs';

await browserSandbox(async ({ url, root }) => {
  const store = createLocalClaims(url);
  const receipts = createReceiptStore(url);
  try {
    await withControlBrowser(root, receipts, async (page, origin) => {
      await page.goto(origin + '/operations?tab=Benefits');
      await page.getByRole('button',{name:'Benefit comparison',exact:true}).click();
      const standard = page.getByRole('region',{name:'Standard example'});
      const high = page.getByRole('region',{name:'High deductible example'});
      const field = page.getByLabel('Sample copay per service');
      await field.selectOption('2500');
      await standard.getByText('Member $1,000.00',{exact:true}).waitFor();
      await high.getByText('Member $2,000.00',{exact:true}).waitFor();
      for (const width of [1440,320]) {
        await page.setViewportSize({width,height:900});
        for (const [name,el] of [['input',field.locator('..')],['result',standard]]) {
          assert.ok(await el.evaluate(node=>node.scrollWidth<=node.clientWidth+1));
          if (process.env.PLAN_SHOTS) await el.screenshot({path:process.env.PLAN_SHOTS+'copay-'+name+width+'.png'});
        }
      }
      await page.getByRole('button',{name:'Reverse SYN-2'}).click();
      await standard.getByText('Member $540.00',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Reset examples'}).click();
      assert.equal(await field.inputValue(),'0');
      await standard.getByText('Member $960.00',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Try same-day services'}).click();
      const comparison = standard.getByRole('region',{name:'Same-day comparison'});
      for (const text of ['Subscriber $1,000.00 → $600.00','Dependent $500.00 → $900.00',
        'Family $1,500.00 → $1,500.00','Plan $480.00 → $800.00','Plan $560.00 → $240.00',
        '$520.00 → $200.00','$440.00 → $760.00']) {
        await comparison.getByText(text,{exact:true}).waitFor();
      }
      await high.getByText('Closing deductible credits are unchanged.').waitFor();
      for (const width of [1440,320]) {
        await page.setViewportSize({width,height:900});
        assert.ok(await comparison.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if (process.env.PLAN_SHOTS) await comparison.screenshot({path:process.env.PLAN_SHOTS+'ties-'+width+'.png'});
      }
      await page.getByRole('button',{name:'Replay SYN-2'}).click();
      assert.equal(await comparison.locator('.same-day-service').count(),2);
      await page.getByRole('button',{name:'Reverse SYN-2'}).click();
      assert.equal(await comparison.count(),0);
      assert.equal((await store.list()).length,0);
      console.log('Fictional copay, high deductible, reversal and reset left the claims store empty.');
    },store);
  } finally {
    await receipts.close();
    await store.close();
  }
});
