import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkPhonePanel } from './phone-layout.mjs';

export async function checkDailyControls(p) {
  const filters = p.getByRole('group', { name: 'Daily claim filters', exact: true });
  await filters.getByLabel('Claim form').selectOption('837P');
  await filters.getByLabel('Date basis').selectOption('service');
  const [pdf] = await Promise.all([
    p.waitForEvent('download'),
    p.getByRole('button',{name:'Download daily PDF'}).click(),
  ]);
  assert.equal((await readFile(await pdf.path())).subarray(0,5).toString(),'%PDF-');
  for (const width of [1280,320]) {
    await p.setViewportSize({width,height:800});
    await checkPhonePanel(p, filters);
    if (process.env.REPORT_SHOTS) await filters.locator('..').screenshot({path:'/private/tmp/daily-'+width+'.png'});
  }
  await p.setViewportSize({width:1280,height:800});
  await filters.getByLabel('Claim form').selectOption('');
  await filters.getByLabel('Date basis').selectOption('');
}
