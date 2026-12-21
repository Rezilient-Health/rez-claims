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
      assert.equal((await store.list()).length,0);
      console.log('Fictional copay, high deductible, reversal and reset left the claims store empty.');
    },store);
  } finally {
    await receipts.close();
    await store.close();
  }
});
