import {checkCertification} from './certification-drill.mjs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {LocalFolderExchangeAdapter} from '@rez-claims/integrations';
import {inspectProfileArchive} from '@rez-claims/worker';
import { generatedBatch,generatedPair,exampleIds } from '@rez-claims/x12/examples';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createLocalClaims, createReceiptStore } from '@rez-claims/db';
import { wakeMedDraft, ediKey } from '@rez-claims/contracts';
import { browserSandbox, sandbox } from './lab-db.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { checkPhonePanel, checkResizing } from './phone-layout.mjs';

await browserSandbox(async ({ url, root, db }) => {
  const local = createLocalClaims(url);
  const receipts = createReceiptStore(url);
  try {
    const before = (await local.overview()).settings;
    await withControlBrowser(root, receipts, async (page, origin) => {
      page.setDefaultTimeout(10000);
      const api = origin + '/api/edi-drafts';
      const headers = { 'x-synthetic-run': '1', 'content-type': 'application/json' };
      const post = (profile, base = 0) => page.request.post(api, { headers, data: { profile, base } });
      assert.equal((await post({ ...wakeMedDraft(), password: 'ignored' })).status(), 400);
      assert.equal((await post({ ...wakeMedDraft(), partnerIsa: 'a'.repeat(16) })).status(), 400);
      assert.equal((await post({ ...wakeMedDraft(), routeAlias: '../test' })).status(), 400);
      assert.equal((await post({ ...wakeMedDraft(), institutional: false, professional: false, remittance: false })).status(), 400);
      assert.equal((await post({ ...wakeMedDraft(), guides: { ...wakeMedDraft().guides, '835': 'unknown' } })).status(), 400);
      await page.goto(origin + '/operations?tab=Settings');
      const panel = page.getByRole('region', { name: 'EDI templates' });
      const click = (name) => panel.getByRole('button', { name, exact: true }).click();
      const field = (name) => panel.getByLabel(name, { exact: true });
      const nav = page.getByRole('navigation', { name: 'Settings sections' });
      const section = name => nav.getByRole('button', { name, exact: true }).click();
      await section('Integration routes');
      assert.equal(new URL(page.url()).searchParams.get('section'), 'routes');
      await page.reload();
      await page.getByRole('heading', { name: /^Integration routes/ }).waitFor();
      assert.equal(await panel.isVisible(), false);
      const editor=page.locator('.connection-editor');
      const prefix = editor.getByLabel('Object prefix', { exact: true });
      const originalPrefix = await prefix.inputValue();
      await prefix.fill(before.connections.archive.path + 'nested/');
      const testRoute = editor.getByRole('button', {name:'Test synthetic route'});
      assert.ok(await testRoute.isDisabled());
      await editor.getByText(/This path overlaps Original files/).waitFor();
      await editor.getByRole('button', {name:/Original files/}).click();
      await editor.getByText(/This path overlaps 837 claims/).waitFor();
      const routeSize = page.viewportSize();
      for (const width of [1440, 320]) {
        await page.setViewportSize({width, height:860});
        assert.ok(await editor.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        if (process.env.CERT_SHOTS)
          await editor.screenshot({path:process.env.CERT_SHOTS+'conflict-'+width+'.png'});
      }
      await page.setViewportSize(routeSize);
      await editor.getByRole('button', {name:/835 remittances/}).click();
      await editor.getByText(/Before testing, check these routes .*837 claims.*Original files/).waitFor();
      await editor.getByRole('button', {name:/837 claims/}).click();
      await prefix.fill(originalPrefix);
      assert.ok(await testRoute.isEnabled());
      await editor.getByRole('button',{name:/Settlement and returns/}).click();
      const statusPath = editor.getByLabel('API path');
      const originalPath = await statusPath.inputValue();
      await statusPath.fill('rez-claims-demo/finance/returns/');
      await editor.getByRole('button',{name:'Test synthetic route'}).click();
      const statusResult = editor.getByRole('status');
      await statusResult.getByText(/Read status only/).waitFor();
      await statusResult.getByText(/Matched settlement and return/).waitFor();
      const priorSize = page.viewportSize();
      for (const width of [1440,320]) {
        await page.setViewportSize({width,height:860});
        assert.ok(await editor.evaluate(el => el.scrollWidth <= el.clientWidth));
        if (process.env.CERT_SHOTS)
          await editor.screenshot({path:process.env.CERT_SHOTS+'bank-'+width+'.png'});
      }
      await page.setViewportSize(priorSize);
      await statusPath.fill(originalPath);
      await statusResult.waitFor({state:'hidden'});
      await editor.getByRole('button',{name:/835 acknowledgments/}).click();
      await editor.getByLabel('Connection type').selectOption('HTTPS');
      await editor.getByLabel('Authentication').selectOption('Signed webhook');
      await editor.getByRole('button',{name:'Test synthetic route'}).click();
      const callback = editor.getByRole('status');
      await callback.getByText(/Verified one signed test event/).waitFor();
      await callback.getByText(/Matched the 835 document/).waitFor();
      const beforeCallback = page.viewportSize();
      for (const width of [1440, 320]) {
        await page.setViewportSize({width, height:860});
        assert.ok(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth));
        if(process.env.CERT_SHOTS) await editor.screenshot({path:process.env.CERT_SHOTS+'callback-'+width+'.png'});
      }
      await page.setViewportSize(beforeCallback);
      await editor.getByLabel('Authentication').selectOption('Mutual TLS');
      await callback.waitFor({state:'hidden'});
      await editor.getByLabel('Connection type').selectOption('SFTP');
      await editor.getByRole('button',{name:'Test synthetic route'}).click();
      const result=editor.getByRole('status');
      await result.getByText(/Matched the 835 document/).waitFor();
      await result.getByText(/Draft based on v0/).waitFor();
      const initialSize=page.viewportSize();
      for(const width of [1440,768,320]){
        await page.setViewportSize({width,height:860});
        assert.ok(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth));
        if(process.env.CERT_SHOTS)await editor.screenshot({path:process.env.CERT_SHOTS+'proof-'+width+'.png'});
      }
      // A previous response or another route cannot qualify the current draft.
      const endpoint = '**/api/route-check';
      for (const mismatch of [{ draftDigest: 'a'.repeat(64) }, { revision: 9 }, { flow: 'inbound' }, { requestId: '00000000-0000-0000-0000-000000000000' }]) {
        await page.route(endpoint, async route => {
          const response = await route.fetch();
          await route.fulfill({ response, json: { ...await response.json(), ...mismatch } });
        }, { times: 1 });
        await editor.getByRole('button',{name:'Test synthetic route'}).click();
        await editor.getByText('Unable to verify the test result.').waitFor();
        assert.equal(await result.count(), 0);
      }
      await editor.getByRole('button',{name:'Test synthetic route'}).click();
      await result.getByText(/Matched the 835 document/).waitFor();
      const compact=editor.getByRole('combobox',{name:'Integration route',exact:true});
      await checkPhonePanel(page,editor);
      assert.equal(await compact.inputValue(),'response');
      await compact.selectOption('archive');
      await result.waitFor({state:'hidden'});
      await editor.getByRole('heading',{name:/Original files/}).waitFor();
      await compact.selectOption('response');
      assert.equal(await result.count(),0);
      await editor.getByRole('button',{name:'Test synthetic route'}).click();
      await result.waitFor();
      await page.setViewportSize(initialSize);
      const directory=editor.getByLabel('Directory',{exact:true});
      const savedPath=await directory.inputValue();
      await directory.fill('rez-claims-demo/response-other/');
      await result.waitFor({state:'hidden'});
      await directory.fill(savedPath);
      assert.equal(await result.count(),0);
      await page.getByRole('button',{name:'Reset changes'}).click();
      await page.goBack();
      await panel.waitFor();
      await click('Review template');
      await click('Identifiers');
      await field('Partner interchange ID').fill('SYN-PARTNER');
      await click('Explore format');
      const viewer = panel.getByRole('region', { name: 'X12 field explorer' });
      const find = viewer.getByRole('searchbox');
      await viewer.getByText('ISA06 · Sender interchange ID').waitFor();
      await viewer.getByText('Matches draft identifier').waitFor();
      await viewer.getByRole('button', { name: 'ISA02 Empty' }).click();
      await viewer.getByText('Check the partner guide for field requirements').waitFor();
      await viewer.getByText('Blank padding').waitFor();
      await find.fill('NM109');
      await viewer.locator('.x12-list button').filter({ hasText: 'NM1' }).last().click();
      await viewer.getByText('NM109 · Payer · Party identifier').waitFor();
      await viewer.getByRole('button', { name: 'NM104 Empty' }).click();
      await viewer.getByText('Empty position', { exact: true }).waitFor();
      const services = viewer.getByRole('combobox', {name:'Claim services'});
      await find.fill('CLM01');
      await viewer.locator('.x12-list button').first().click();
      await services.selectOption('0');
      assert.equal(await viewer.locator('.x12-slots button:focus').getAttribute('aria-label'), 'SV101 HC:99213');
      await find.fill('SV101');
      await viewer.locator('.x12-list button').first().click();
      await viewer.getByText(/Procedure · 99213/).waitFor();
      await checkResizing(page, panel);
      await checkPhonePanel(page, panel);
      await click('837I');
      await find.fill('Patient');
      await viewer.locator('.x12-list button').filter({ hasText: 'NM1' }).first().click();
      await viewer.locator('.x12-detail').getByText('QC · Patient').waitFor();
      await click('835');
      await viewer.getByText(/Rezilient · Template value/).waitFor();
      await find.fill('SVC07');
      await viewer.locator('.x12-list button').first().click();
      await viewer.getByText('Optional for the local 837 and 835 comparison').waitFor();
      await services.selectOption('1');
      assert.equal(await find.inputValue(), '');
      assert.equal(await viewer.locator('.x12-slots button:focus').getAttribute('aria-label'), 'SVC01 HC:71046');
      await find.fill('CAS02');
      await viewer.locator('.x12-list button').first().click();
      await viewer.getByText(/Charge above the applicable allowance/).waitFor();
      const input = viewer.locator('input[type=file]');
      const load = text => input.setInputFiles({ name: 'synthetic.edi', mimeType: 'text/plain', buffer: Buffer.from(text) });
      const data = generatedPair('837I').claim.replace('SYN-I*170','TEST-LOCAL-ONLY*170');
      const requests = [];
      page.on('request', r => requests.push(r.url() + (r.postData() ?? '')));
      await load(data.replace('*T*:', '*P*:'));
      await viewer.getByRole('alert').waitFor();
      const noExample = async () => {
        assert.equal(await viewer.locator('.x12-layout, pre, button[aria-pressed=true]').count(), 0);
        assert.equal(await viewer.getByText(/Envelope counts and controls match/).count(), 0);
      };
      await noExample();
      for (const width of [320, 1440]) {
        await page.setViewportSize({ width, height: 880 });
        assert.ok(await viewer.evaluate(el => el.scrollWidth <= el.clientWidth));
        if (process.env.CERT_SHOTS) await viewer.screenshot({path:process.env.CERT_SHOTS+'invalid-'+width+'.png'});
      }
      // Hold the first file read while the reviewer chooses a different source.
      await page.evaluate(() => {
        const read = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = function() {
          File.prototype.arrayBuffer = read;
          return new Promise(resolve => {
            window.finishLocalRead = async () => resolve(await read.call(this));
          });
        };
      });
      await load(data);
      await viewer.getByRole('status').waitFor();
      await noExample();
      await viewer.getByRole('button', {name: '835', exact: true}).click();
      await page.evaluate(() => window.finishLocalRead());
      await viewer.getByText(/Abbreviated 835 example/).waitFor();
      assert.equal(await viewer.getByText(/TEST-LOCAL-ONLY/).count(), 0);
      await load(data.replace('TEST-LOCAL-ONLY', 'TEST-CLM02'));
      await viewer.getByText(/Local test file/).waitFor();
      await find.fill('clm02');
      await find.press('Enter');
      await viewer.locator('.x12-detail strong').filter({hasText:/CLM02/}).waitFor();
      await find.fill('SV202');
      const searchResults = viewer.getByRole('group', {name:'Search results'});
      await find.press('Enter');
      await searchResults.getByText('Match 1 of 2').waitFor();
      await find.press('Shift+Enter');
      await searchResults.getByText('Match 2 of 2').waitFor();
      await searchResults.getByRole('button',{name:'Next'}).click();
      await searchResults.getByText('Match 1 of 2').waitFor();
      await searchResults.getByRole('button',{name:'Previous'}).click();
      await searchResults.getByText('Match 2 of 2').waitFor();
      await load(data.replace('SE*', 'SE*99'));
      await viewer.getByText(/trailer count differs/).waitFor();
      await find.fill('SV202');
      await viewer.locator('.x12-list button').last().click();
      assert.equal(await viewer.locator('.x12-context').count(), 0);
      assert.equal(await services.count(), 0);
      await load(data.replace('SYN-PARTNER','SYN-CHANGED').replace('SV2*0450*HC:99283*100*UN*1','SV2*0450*HC:99283**UN'));
      await viewer.getByText('Differs from draft identifier').waitFor();
      await find.fill('SV202');
      await viewer.locator('.x12-list button').first().click();
      await viewer.getByText('Required for the local 837 and 835 comparison').waitFor();
      await viewer.getByText('Missing from this segment · SV203, SV205').waitFor();
      await find.fill('SV205');
      await viewer.locator('.x12-list button').first().press('Enter');
      assert.equal(await viewer.locator('.x12-fields button[aria-pressed=true]:focus').count(), 1);
      await viewer.locator('.x12-detail').getByText('Not present in this segment').waitFor();
      await viewer.locator('.x12-fields button[aria-pressed=true]').getByText('SV205').waitFor();
      assert.equal(await viewer.locator('.x12-slots button[aria-label^="SV205 "]').count(), 0);
      assert.ok((await viewer.locator('pre').textContent()).includes('SV2*0450*HC:99283**UN~'));
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 880 });
        assert.ok(await viewer.evaluate(el => el.scrollWidth <= el.clientWidth));
        if (process.env.CERT_SHOTS) await viewer.screenshot({path:process.env.CERT_SHOTS+'missing-'+width+'.png'});
      }
      await load(data);
      await viewer.getByText('Matches draft identifier').waitFor();
      assert.equal(await viewer.locator('.x12-missing').count(),0);
      await viewer.getByText(/Envelope counts and controls match/).waitFor();
      await viewer.getByText(/Local test file/).waitFor();
      await find.fill('CLM01');
      await viewer.locator('.x12-list button').first().click();
      await viewer.locator('.x12-detail').getByText('TEST-LOCAL-ONLY', { exact: true }).waitFor();
      await find.fill('SV202');
      await viewer.locator('.x12-list button').last().click();
      const trail = viewer.getByRole('group', {name: 'Selected segment context'});
      for (const width of [320, 768, 1440]) {
        await page.setViewportSize({width, height: 890});
        assert.ok(await viewer.evaluate(el => el.scrollWidth <= el.clientWidth));
        assert.ok(await trail.evaluate(el => {
          const slots = el.nextElementSibling.getBoundingClientRect();
          return Array.from(el.children).every(button => button.getBoundingClientRect().bottom <= slots.top);
        }), 'Context buttons must fit above the selected segment');
        if (process.env.CERT_SHOTS) await viewer.screenshot({path:process.env.CERT_SHOTS+'context-'+width+'.png'});
      }
      await trail.getByRole('button',{name:/Service · LX/}).click();
      await viewer.getByRole('button',{name:'LX01 2',exact:true}).first().waitFor();
      await trail.getByRole('button',{name:/Claim · CLM/}).click();
      await viewer.locator('.x12-detail').getByText('TEST-LOCAL-ONLY', { exact: true }).waitFor();
      await services.selectOption('1');
      assert.equal(await viewer.locator('.x12-slots button:focus').getAttribute('aria-label'), 'SV202 HC:71046');
      await services.selectOption('0');
      assert.equal(await viewer.locator('.x12-slots button:focus').getAttribute('aria-label'), 'SV202 HC:99283');
      assert.equal(await viewer.locator('.x12-missing').count(), 0);
      await click('Clear file');
      assert.equal(await services.count(), 0);
      assert.equal(await viewer.getByText(/TEST-LOCAL-ONLY/).count(), 0);
      assert.equal(requests.some(r => r.includes('TEST-LOCAL-ONLY')), false);
      await click('Identifiers');
      await field('Partner interchange ID').fill('SYN-KEEP');
      for (const width of [320,390,430,659,1280]) {
        await page.setViewportSize({width,height:820});
        await section('Environment & defaults');
        await page.getByRole('heading',{ name: /Environment and partner profile/ }).waitFor();
        assert.ok(!await panel.isVisible());
        await section('Integration routes');
        await page.getByRole('heading',{name:'Integration routes'}).waitFor();
        assert.ok(!await page.getByLabel('Refresh seconds').isVisible());
        await section('EDI templates');
        assert.equal(await field('Partner interchange ID').inputValue(), 'SYN-KEEP');
      }
      await section('Environment & defaults');
      await page.getByLabel('Refresh seconds').fill('77');
      await section('Integration routes');
      await page.getByRole('button', { name: /837 claims/ }).click();
      await page.getByLabel('Connection type').selectOption('SFTP');
      await section('Environment & defaults');
      assert.equal(await page.getByLabel('Refresh seconds').inputValue(), '77');
      await section('EDI templates');
      assert.equal(await field('Partner interchange ID').inputValue(), 'SYN-KEEP');
      await click('Discard edits');
      await click('Collapse template');
      await click('Review template');
      assert.equal(await field('Trading partner').inputValue(), 'FinThrive');
      assert.equal(await field('Employer group').inputValue(), 'WakeMed');
      for (const section of ['Transactions', 'Identifiers', 'Responses', 'Delivery']) {
        await click(section);
        await checkResizing(page, panel);
        await checkPhonePanel(page, panel);
      }
      await page.setViewportSize({ width: 320, height: 770 });
      await click('Compare 835');
      const pair = panel.getByRole('region', { name: 'Sample remittance' });
      await pair.getByText('Sample balances').waitFor();
      await pair.getByLabel('Claim type').selectOption('837I');
      assert.equal(await pair.locator('.edi-service').count(), 2);
      await pair.getByText('Patient share · $10.00').waitFor();
      await pair.getByLabel('Test scenario').selectOption('adjustment');
      await pair.getByText('Difference · $0.01').waitFor();
      const evidence = page.getByRole('dialog');
      await click('Inspect line · SYN-I-A');
      await evidence.locator('.x12-detail').getByText('24.99', { exact: true }).waitFor();
      await evidence.getByLabel('Source field').selectOption('2');
      await evidence.locator('.x12-detail').getByText(/SV203/).waitFor();
      await checkResizing(page, evidence);
      await checkPhonePanel(page, evidence);
      await page.keyboard.press('Escape');
      await evidence.waitFor({ state: 'hidden' });
      assert.equal(await pair.getByLabel('Test scenario').inputValue(), 'adjustment');
      await pair.getByText('Inspect sample 835').click();
      await pair.getByText(/CAS[*]CO[*]45[*]24.99/).waitFor();
      await checkResizing(page, panel);
      await checkPhonePanel(page, panel);
      async function inspectConflict(region, label, scenario, field, message) {
        await region.getByLabel(label).selectOption(scenario);
        await region.getByText(message).first().waitFor();
        await region.getByRole('button',{name:'Inspect 835 discrepancy'}).click();
        await evidence.locator('.x12-detail strong').filter({hasText:field}).waitFor();
        await checkPhonePanel(page,evidence);
        await evidence.getByRole('button',{name:'Close evidence'}).click();
        await evidence.waitFor({state:'hidden'});
      }
      for (const format of ['837P','837I']) {
        await pair.getByLabel('Claim type').selectOption(format);
        const id = format === '837P' ? 'SYN-P' : 'SYN-I';
        await inspectConflict(pair,'Test scenario','direction','BPR03',/Expected a credit/);
        await inspectConflict(pair,'Test scenario','reversal','CLP02',/Expected primary processing/);
        await inspectConflict(pair,'Test scenario','reason','CAS02',/Reported CO\/97/);
        if (process.env.MEANING_SHOTS && format === '837I') {
          for (const width of [1440,320]) {
            await page.setViewportSize({width,height:900});
            await checkPhonePanel(page,panel);
            await pair.locator('.edi-summary').first().screenshot({path:process.env.MEANING_SHOTS+width+'.png'});
          }
          await page.setViewportSize({width:1440,height:900});
        }
        for (const [role, submitted, reported] of [
          ['provider','Billing provider','Payee'],
          ['subscriber','Subscriber','Subscriber'],
          ['patient',format === '837I' ? 'Patient' : 'Subscriber','Patient'],
        ]) {
          await pair.getByLabel('Test scenario').selectOption(role);
          await pair.getByText(/Identity review needed/).waitFor();
          assert.equal(await pair.locator('.edi-service').count(), 0);
          const parties = pair.getByRole('region', { name: 'Identity comparison · ' + id });
          await parties.getByText(format === '837I' ? 'Dependent patient' : 'Patient is the subscriber').waitFor();
          assert.equal(await parties.locator('[data-result=Mismatch]').count(), 1);
          await checkPhonePanel(page, parties);
          await click('Inspect identities · ' + id);
          await evidence.locator('.x12-detail strong').filter({ hasText: 'NM109 · ' + submitted }).waitFor();
          await evidence.getByLabel('Source field').selectOption('1');
          await evidence.locator('.x12-detail strong').filter({ hasText: (role === 'provider' ? 'N104' : 'NM109') + ' · ' + reported }).waitFor();
          await evidence.locator('.x12-detail').getByText(/^SYN-OTHER-/).waitFor();
          await checkPhonePanel(page, evidence);
          await page.keyboard.press('Escape');
          await evidence.waitFor({ state: 'hidden' });
        }
        for (const [scenario, title, first, second] of [
          ['units', 'Inspect line · ' + id + '-A', format === '837P' ? 'SV104' : 'SV205', 'SVC07'],
          ['date', 'Inspect line · ' + id + '-A', 'DTP03', 'DTM02'],
          ['charge', 'Inspect charges · ' + id, 'CLM02', format === '837P' ? 'SV102' : 'SV203'],
        ]) {
          await pair.getByLabel('Test scenario').selectOption(scenario);
          await pair.getByText('Review needed', { exact: true }).waitFor();
          await click(title);
          await evidence.locator('.x12-detail strong').filter({ hasText: first }).waitFor();
          await evidence.getByLabel('Source field').selectOption('1');
          await evidence.locator('.x12-detail strong').filter({ hasText: second }).waitFor();
          await checkPhonePanel(page, evidence);
          await page.keyboard.press('Escape');
          await evidence.waitFor({ state: 'hidden' });
        }
      }
      await pair.getByLabel('Test scenario').selectOption('payment');
      await pair.getByText(/Check the reported payment/).waitFor();
      await pair.getByLabel('Test scenario').selectOption('reference');
      assert.equal(await pair.locator('.edi-service').count(), 0);
      await pair.getByText(/Confirm the correct remittance/).waitFor();
      await pair.getByLabel('Claim type').selectOption('batch');
      const batch = pair.getByRole('region', { name: 'Batch comparison' });
      await batch.getByText('Batch balances').waitFor();
      await batch.getByText(/Grouping pending/).waitFor();
      await inspectConflict(batch,'Batch scenario','direction','BPR03',/Expected a credit/);
      await inspectConflict(batch,'Batch scenario','reversal','CLP02',/Expected primary processing/);
      await inspectConflict(batch,'Batch scenario','zeroReason','CAS02',/The sample expects PR\/1/);
      await inspectConflict(batch,'Batch scenario','reason','CAS02',/Reported CO\/97/);
      await batch.getByLabel('Batch scenario').selectOption('balanced');
      for (const [rule, expected] of [['One claim', /Review grouping/], ['By payment', /Grouping matches/], ['Confirm', /Grouping pending/]]) {
        await click('Delivery');
        await field('835 grouping').selectOption(rule);
        await click('Compare 835');
        await pair.getByLabel('Claim type').selectOption('batch');
        await batch.getByText(expected).waitFor();
        if (rule === 'One claim' && process.env.GROUP_SHOTS) {
          for (const width of [1440, 320]) {
            await page.setViewportSize({ width, height: 850 });
            await batch.locator('.edi-summary').first().screenshot({path:process.env.GROUP_SHOTS+'batch-'+width+'.png'});
          }
        }
      }
      await batch.getByText('Zero payment', { exact: true }).click();
      await batch.getByText('Patient share · $100.00').waitFor();
      await batch.getByLabel('Batch scenario').selectOption('patient');
      await batch.getByText(/Shared coverage alone/).waitFor();
      await batch.getByText('Claims needing review · 1').waitFor();
      await click('Inspect identities · SYN-I');
      await evidence.locator('.x12-detail').getByText('SYN-DEPENDENT', { exact: true }).waitFor();
      await evidence.getByLabel('Source field').selectOption('1');
      await evidence.locator('.x12-detail').getByText('SYN-OTHER-PATIENT', { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await evidence.waitFor({ state: 'hidden' });
      await batch.getByLabel('Batch scenario').selectOption('units');
      await batch.getByText(/Submitted and original units differ/).waitFor();
      await click('Inspect line · SYN-I-A');
      await evidence.locator('.x12-detail strong').filter({ hasText: 'SV205' }).waitFor();
      await evidence.getByLabel('Source field').selectOption('1');
      await evidence.locator('.x12-detail strong').filter({ hasText: 'SVC07' }).waitFor();
      await evidence.locator('.x12-detail').getByText('2', {exact:true}).waitFor();
      await page.keyboard.press('Escape');
      await evidence.waitFor({ state: 'hidden' });
      await batch.getByLabel('Batch scenario').selectOption('duplicate');
      await batch.getByText(/Repeated reference/).waitFor();
      await batch.getByText(/Missing from this 835/).waitFor();
      await click('Inspect references · SYN-P');
      const sourceField = evidence.getByLabel('Source field');
      assert.equal(await sourceField.locator('option').count(), 3);
      await sourceField.selectOption('1');
      assert.ok(await evidence.locator('.x12-list').evaluate(el => {
        const selected = el.querySelector('button[aria-pressed=true]').getBoundingClientRect();
        return selected.top >= el.getBoundingClientRect().top && selected.bottom <= el.getBoundingClientRect().bottom;
      }));
      await evidence.getByRole('button', { name: /^CLP04 / }).first().click();
      await evidence.getByRole('button', { name: 'Return to CLP01' }).click();
      assert.equal(await evidence.locator('.x12-slots button[aria-label^="CLP01 "]:focus').count(), 1);
      for (const width of [1440, 768, 320]) {
        await page.setViewportSize({width, height: 800});
        const raw = evidence.getByRole('toolbar', { name: 'Segment values' });
        const descriptions = evidence.getByRole('toolbar', { name: 'Field descriptions' });
        for (const group of [raw, descriptions])
          assert.equal(await group.locator('button[tabindex="0"]').count(), 1);
        const dimensions = await evidence.boundingBox();
        await raw.locator('button').first().focus();
        await page.keyboard.press('ArrowRight');
        await raw.locator('button[aria-label^="CLP02 "]:focus').waitFor();
        await page.keyboard.press('Tab');
        await descriptions.locator('button:focus').getByText('CLP02').waitFor();
        await page.keyboard.press('ArrowDown');
        await descriptions.locator('button:focus').getByText('CLP03').waitFor();
        await page.keyboard.press('End');
        assert.ok(await descriptions.locator('button').last().evaluate(el => el === document.activeElement));
        await page.keyboard.press('Home');
        await descriptions.locator('button:focus').getByText('CLP01').waitFor();
        await page.keyboard.press('Shift+Tab');
        await raw.locator('button[aria-label^="CLP01 "]:focus').waitFor();
        assert.deepEqual(await evidence.boundingBox(), dimensions);
        if (process.env.FIELD_SHOTS) await page.screenshot({path: process.env.FIELD_SHOTS + width + '.png'});
        await raw.locator('button').nth(1).tap();
        await evidence.locator('.x12-detail strong').filter({hasText:'CLP02'}).waitFor();
        await raw.locator('button').first().tap();
      }
      await page.setViewportSize(initialSize);
      const firstPosition = await evidence.locator('.x12-inspect > strong').innerText();
      await sourceField.selectOption('2');
      assert.notEqual(await evidence.locator('.x12-inspect > strong').innerText(), firstPosition);
      await evidence.locator('.x12-detail').getByText('SYN-P',{exact:true}).waitFor();
      await evidence.getByRole('button',{name:'Close evidence'}).click();
      await evidence.waitFor({state:'hidden'});
      await batch.getByText(/Paid · \$120.00/).first().click();
      await checkResizing(page, panel);
      await checkPhonePanel(page, panel);
      await batch.getByLabel('Batch scenario').selectOption('payment');
      await batch.getByText(/Finance · Compare/).waitFor();
      await click('Inspect payment totals');
      await evidence.locator('.x12-detail').getByText('194.99', { exact: true }).waitFor();
      await evidence.getByLabel('Source field').selectOption('2');
      await evidence.locator('.x12-detail').getByText('0', { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await click('Test routes');
      const comparison = panel.getByRole('region', { name: 'Route comparison' });
      const results = (status) => comparison.locator('summary [data-result="' + status + '"]').count();
      assert.equal(await results('Incomplete'), 3);
      await click('Example IDs');
      assert.equal(await results('Matched'), 3);
      await comparison.getByText('835 · Outbound', { exact: true }).click();
      await comparison.getByText('View generated 835 segments').click();
      await comparison.getByText(/GS[*]HP[*]SYN-CLAIMS/).waitFor();
      await checkResizing(page, panel);
      await checkPhonePanel(page, panel);
      await click('Identifiers');
      assert.equal(await field('Partner interchange ID').inputValue(), '');
      await click('Delivery');
      await field('Route alias').fill('SYN-LAB');
      await click('Identifiers');
      await field('Partner ISA qualifier').fill('ZZ');
      await field('Partner interchange ID').fill('SYN-LAB');
      await click('Test routes');
      assert.equal(await results('Mismatch'), 3);
      await click('Responses');
      await field('TA1 · Interchange').selectOption('On error');
      assert.equal(await field('TA1 issuer').inputValue(), 'Confirm');
      await field('TA1 issuer').selectOption('Trading partner');
      await field('TA1 window (minutes)').fill('0');
      assert.ok(await panel.getByRole('button', {name:'Save draft'}).isDisabled());
      await field('TA1 window (minutes)').fill('15');
      await field('999 issuer').selectOption('Rezilient');
      const preview = panel.locator('details').filter({hasText:'Preview 837 responses'});
      await preview.locator('summary').click();
      await field('Intake outcome').selectOption('interchange');
      await field('Minutes elapsed').fill('15');
      await preview.getByText('Due now').waitFor();
      await field('Minutes elapsed').fill('16');
      await preview.getByText('Overdue · 1 min').waitFor();
      await preview.getByText('FinThrive', {exact:true}).waitFor();
      assert.equal(await preview.getByText(/277CA|999 ·/).count(), 0);
      for (const width of [1440, 320]) {
        await page.setViewportSize({width, height:860});
        assert.ok(await preview.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        if (process.env.CERT_SHOTS)
          await preview.screenshot({path:process.env.CERT_SHOTS+'preview-'+width+'.png'});
      }
      await field('Minutes elapsed').fill('');
      await preview.getByRole('alert').waitFor();
      assert.equal(await preview.getByText(/Overdue/).count(), 0);
      await field('Minutes elapsed').fill('16');
      await field('Intake outcome').selectOption('syntax');
      await preview.getByText('Confirm response terms').waitFor();
      await preview.locator('summary').click();
      const owners = panel.locator('.edi-ownership');
      for (const width of [1440, 768, 320]) {
        await page.setViewportSize({width, height: 860});
        assert.ok(await owners.evaluate(el => el.scrollWidth <= el.clientWidth));
        if (process.env.CERT_SHOTS) await owners.screenshot({path:process.env.CERT_SHOTS+'issuer-'+width+'.png'});
      }
      await page.setViewportSize(initialSize);
      await click('Save draft');
      await panel.getByText(/Saved draft v1/).waitFor();
      const stale=await checkCertification(page,panel,local,origin,headers,db);
      await field('TA1 · Interchange').selectOption('Not requested');
      assert.equal(await field('TA1 issuer').count(), 0);
      await field('TA1 · Interchange').selectOption('On error');
      assert.equal(await field('TA1 issuer').inputValue(), 'Confirm');
      assert.equal(await field('TA1 window (minutes)').inputValue(), '');
      await field('Response window (minutes)').fill('60');
      await click('Save draft');
      await panel.getByText(/Saved draft v2/).waitFor();
      await stale();
      await click('Copy template');
      await click('Responses');
      assert.equal(await field('Response window (minutes)').inputValue(), '');
      await field('Partner template').selectOption('finthrive|wakemed|test');
      await click('Responses');
      assert.equal(await field('Response window (minutes)').inputValue(), '60');
      await field('Version history').selectOption('1');
      await panel.getByText(/Earlier draft/).waitFor();
      await click('Certification');
      const historical = panel.getByRole('region', { name: 'Partner certification' });
      await historical.getByText(/Historical evidence/).waitFor();
      assert.equal(await historical.getByText('Compare test plans').count(), 0);
      assert.equal(await historical.locator('form, .cert-case, .cert-reply').count(), 0);
      await historical.getByText(/Results and history/).click();
      await historical.getByText('SYN-NEW', {exact:true}).waitFor();
      await click('Responses');
      await click('Restore as draft');
      await click('Save draft');
      await panel.getByText(/Saved draft v3/).waitFor();
      const download = page.waitForEvent('download');
      await click('Download guide');
      const guide = await readFile(await (await download).path(), 'utf8');
      assert.match(guide, /Draft v3/);
      assert.match(guide, /005010X223A2/);
      assert.match(guide, /TA1 · Interchange — On error/);
      assert.match(guide, /TA1 issuer — FinThrive · Window — 15 minutes/);
      assert.match(guide, /999 issuer — Rezilient/);
      const readGuide = async () => {
        const event = page.waitForEvent('download');
        await click('Download guide');
        return readFile(await (await event).path(), 'utf8');
      };
      const toggle = (type) => panel.locator('.edi-guide').filter({ hasText: type }).click();
      await click('Transactions');
      await toggle('835');
      await toggle('837I');
      await click('Delivery');
      assert.equal(await field('835 release').count(), 0);
      assert.equal(await field('835 grouping').count(), 0);
      const professional = await readGuide();
      assert.match(professional, /837P/);
      assert.match(professional, /TA1 issuer — FinThrive/);
      assert.doesNotMatch(professional, /835|837I|institutional/);
      if (process.env.CERT_SHOTS) {
        for (const width of [1440, 320]) {
          await page.setViewportSize({width, height: 860});
          await panel.screenshot({path:process.env.CERT_SHOTS+'inbound-'+width+'.png'});
        }
        await page.setViewportSize(initialSize);
      }
      await click('Transactions');
      await toggle('835');
      await toggle('837P');
      const remittance = await readGuide();
      assert.match(remittance, /835 release/);
      assert.doesNotMatch(remittance, /837P|837I|TA1|999|277CA/);
      await click('Discard edits');
      assert.equal(await readGuide(), guide);
      await click('Copy template');
      await click('Responses');
      assert.equal(await field('TA1 issuer').inputValue(), 'Confirm');
      assert.equal(await field('TA1 window (minutes)').inputValue(), '');
      await click('Identifiers');
      assert.equal(await field('Partner interchange ID').inputValue(), '');
      await field('Trading partner').fill('New Exchange');
      await field('Employer group').fill('Group B');
      await field('Environment').selectOption('Production');
      await click('Delivery');
      assert.equal(await field('Route alias').inputValue(), '');
      await click('Save draft');
      await panel.getByText(/Saved draft v1/).waitFor();
      await page.reload();
      await click('Review template');
      assert.equal(await field('Version history').inputValue(), '3');
      await field('Partner template').selectOption('new exchange|group b|production');
      assert.equal(await field('Environment').inputValue(), 'Production');
      await click('Test routes');
      assert.equal(await results('Mismatch'), 3);
      assert.equal(await panel.getByRole('button', { name: 'Example IDs' }).count(), 0);
      const saved = (await local.ediVersions()).find((v) => v.profile.partner === 'New Exchange');
      assert.deepEqual(await Promise.all(['SFTP', 'HTTPS'].map(async (transport) =>
        (await post({ ...saved.profile, transport }, 1)).status())).then((s) => s.sort()), [200, 409]);
      await click('Delivery');
      await field('Route alias').fill('SYN-STALE');
      await click('Save draft');
      await panel.getByText(/Another version was saved/).waitFor();
      assert.equal(await field('Route alias').inputValue(), 'SYN-STALE');
      await page.request.post(origin + '/api/session', { headers: { ...headers, 'x-synthetic-operator': 'reviewer' } });
      assert.equal((await page.request.get(origin+'/api/edi-certification')).status(),403);
      assert.equal((await page.request.get(api)).status(), 403);
      assert.equal((await post(wakeMedDraft())).status(), 403);
      await page.reload();
      await page.getByText(/Environment and partner profile/).waitFor();
      assert.equal(await panel.count(), 0);
    }, local);
    assert.deepEqual((await local.overview()).settings, before);
    assert.equal((await db.query("SELECT 1 FROM audit_events WHERE action = 'EDI_DRAFT_SAVED'")).rowCount, 5);
    assert.equal((await db.query('SELECT 1 FROM edi_drafts')).rowCount, 5);
    const versions = await local.ediVersions();
    const certification = await local.certificationLog();
    assert.ok(certification.length);
    for (const environment of ['Test', 'Production']) {
      assert.ok(versions.some(v => v.profile.environment === environment));
      await assert.rejects(db.query(
        `UPDATE edi_drafts SET profile = profile || '{"payerId":"SYN-CHANGED"}'
          WHERE profile->>'environment'=$1`, [environment]), /append only/);
    }
    await assert.rejects(db.query(`DELETE FROM edi_drafts WHERE profile->>'partner'='New Exchange'`), /append only/);
    await assert.rejects(db.query('TRUNCATE edi_certification'), /append only/);
    await assert.rejects(db.query('TRUNCATE edi_drafts, edi_certification'), /append only/);
    assert.deepEqual(await local.ediVersions(), versions);
    assert.deepEqual(await local.certificationLog(), certification);
    const latest = versions.find(v => v.profile.partner === 'New Exchange' && v.version === 2);
    assert.ok(latest);
    for (const entity of ['edi_draft', 'edi_certification']) {
      await assert.rejects(db.query("UPDATE audit_events SET actor='observer' WHERE entity=$1", [entity]), /append only/);
      await assert.rejects(db.query('DELETE FROM audit_events WHERE entity=$1', [entity]), /append only/);
      const duplicate = `INSERT INTO audit_events(actor, action, entity, entity_id, at)
        SELECT actor, action, entity, entity_id, at FROM audit_events WHERE entity=$1 LIMIT 1`;
      await assert.rejects(db.query(duplicate, [entity]), /partner_revision_event_once/);
      await assert.rejects(db.query(duplicate.replace('SELECT actor', "SELECT 'observer'"), [entity]), /Invalid partner event role/);
      await assert.rejects(db.query(duplicate.replace('SELECT actor, action', "SELECT actor, 'INVALID'"), [entity]), /Invalid partner .* event/);
      if (entity === 'edi_draft') await assert.rejects(
        db.query(duplicate.replace('at FROM', "at + interval '1 second' FROM"), [entity]), /Invalid partner revision event/);
    }
    assert.deepEqual(await local.certificationLog(), certification);
    // Model an incomplete restore with a revision missing its audit event.
    await db.query(`INSERT INTO edi_drafts(profile_key,version,profile,author)
      SELECT profile_key,3,profile,author FROM edi_drafts
      WHERE profile->>'partner'='New Exchange' AND version=2`);
    await assert.rejects(local.ediVersions(), /INVALID_PROFILE_HISTORY/);
    await assert.rejects(local.certificationLog(), /INVALID_PROFILE_HISTORY/);
    await assert.rejects(local.saveEdi({profile:latest.profile,base:3},'admin'), /INVALID_PROFILE_HISTORY/);
    assert.equal((await db.query('SELECT 1 FROM edi_drafts')).rowCount, 6);
    // A separate test profile can still be inspected without using the damaged profile.
    const files=await LocalFolderExchangeAdapter.create(join(root,'profile'));
    const alias=before.partner;
    const draft={...wakeMedDraft(),...exampleIds,partner:'Test clearinghouse',routeAlias:alias};
    await local.saveEdi({profile:draft,base:0},'admin');
    const inspect=async(text,format,patch={},store=local)=>{
      const bytes=Buffer.from(text);
      const digest=createHash('sha256').update(bytes).digest('hex');
      await files.archive(digest+'.bin',bytes);
      return inspectProfileArchive(store,files,{role:'admin',enabled:true,partner:draft.partner,
        employer:draft.employer,revision:1,settingsRevision:3,alias,digest,format,...patch});
    };
    await local.operate({action:'configure',version:1,settings:{...before,environment:'local'}});
    const pair=generatedPair('837P');
    await assert.rejects(inspect(pair.claim,'837P',{settingsRevision:1}),/ROUTE_UNVERIFIED/);
    await local.operate({action:'configure',version:2,settings:{...before,environment:'test-preview'}});
    for(const form of ['837P','837I']){
      const {claim,remit}=generatedPair(form);
      // Repeat the subscriber and its claims in one transaction, with new hierarchy IDs.
      const loop = claim.slice(claim.indexOf('HL*2*'), claim.indexOf('SE*'))
        .replace('HL*2*1', 'HL*4*1').replace('HL*3*2', 'HL*5*4')
        .replaceAll('SYN-SUB', 'SYN-SECOND').replace('CLM*SYN-', 'CLM*SYN-NEXT-');
      const append = (body) => claim.replace(/SE\*(\d+)\*/, (_, count) =>
        body + 'SE*' + (Number(count) + body.split('~').length - 1) + '*');
      const payer = 'NM1*PR*2*SAMPLE PLAN*****PI*SYN-PLAN~';
      await assert.rejects(inspect(append(loop.replace(payer, '')), form), /PAYER_UNVERIFIED/);
      await assert.rejects(inspect(append(loop.replace('SYN-PLAN', 'SYN-OTHER')), form), /PAYER_UNVERIFIED/);
      await assert.rejects(inspect(claim.replace('PI*SYN-PLAN', 'XX*SYN-PLAN'), form), /PAYER_UNVERIFIED/);
      await assert.rejects(inspect(claim.replace(payer, '').replace('LX*1', payer + 'LX*1'), form), /PAYER_UNVERIFIED/);
      assert.equal((await inspect(append(loop), form)).deliveryAllowed, false);
      const ref = 'REF*2U*SYN-PLAN~';
      await assert.rejects(inspect(remit.replace(ref, '').replace('CLP*', ref + 'CLP*'), '835'), /PAYER_UNVERIFIED/);
      await assert.rejects(inspect(remit.replace('N1*PR', 'N1*PE'), '835'), /PAYER_UNVERIFIED/);
      for(const [text,format] of [[claim,form],[remit,'835']]){
        const result=await inspect(text,format);
        assert.equal(result.transactions,1);
        const issues = Object.fromEntries(result.preparation.gaps);
        assert.equal(result.preparation.liveAllowed, false);
        assert.equal(result.preparation.route, before.connections[format === '835' ? 'remit' : 'inbound'].path);
        assert.ok(issues.Responses.includes(format === '835' ? '835 acknowledgment' : '999'));
        if (format === '835') {
          assert.ok(issues.Delivery.includes('Match the saved 835 release timing'));
          assert.ok(issues.Delivery.includes('835 grouping'));
        } else {
          assert.equal(issues.Delivery, undefined);
        }
        assert.equal(result.direction, format === '835' ? 'outbound' : 'inbound');
        assert.equal(result.guide, draft.guides[format]);
        assert.equal((await inspect(text, format)).fingerprint, result.fingerprint);
        // Simulate damaged settings with an unchanged revision during the archive read.
        for (const flow of ['archive', format === '835' ? 'response' : 'outbound']) {
          let reads = 0;
          const changing = {
            async ediSnapshot(key) {
              const saved = await local.ediSnapshot(key);
              if (++reads === 2) saved.settings.connections[flow].path = 'rez-claims-demo/review-only/';
              return saved;
            },
          };
          await assert.rejects(inspect(text, format, {}, changing), /PROFILE_CHANGED/);
          assert.equal(reads, 2);
        }
        assert.equal(result.deliveryAllowed,false);
        await assert.rejects(inspect(text.replace('SYN-PLAN','SYN-OTHER'),format),/PAYER_UNVERIFIED/);
        await assert.rejects(inspect(text,format,{role:'reviewer'}),/INSPECTION_DISABLED/);
      }
    }
    const pb = await inspect(pair.claim, '837P');
    const hb = await inspect(generatedPair('837I').claim, '837I');
    assert.notEqual(pb.fingerprint, hb.fingerprint);
    await local.operate({action:'configure',version:3,settings:{...before,environment:'test-preview'}});
    await assert.rejects(inspect(pair.claim,'837P'),/ROUTE_UNVERIFIED/);
    const renewed = await inspect(pair.claim,'837P',{settingsRevision:4});
    assert.notEqual(pb.fingerprint, renewed.fingerprint);
    assert.equal(pb.digest, renewed.digest);
    await assert.rejects(inspect(pair.claim,'835',{settingsRevision:4}));
    await assert.rejects(inspect(pair.claim,'837P',{alias:'SYN-WRONG',settingsRevision:4}),/ROUTE_UNVERIFIED/);
    await assert.rejects(inspect(pair.claim,'837P',{settingsRevision:1}),/ROUTE_UNVERIFIED/);
    await local.saveEdi({profile:{...draft,professional:false},base:1},'admin');
    await assert.rejects(inspect(pair.claim,'837P'),/PROFILE_CHANGED/);
    await assert.rejects(inspect(pair.claim,'837P',{revision:2,settingsRevision:4}),/ROUTE_UNVERIFIED/);
    // Prove an archived file can match while the route timing conflicts.
    const agreed = { ...draft, release: 'Settlement', batching: 'By payee',
      duplicate: 'Link and suppress', reused: 'Manual review', remitReply: 'Required', deadline: '60' };
    await local.saveEdi({profile:agreed,base:2},'admin');
    const mismatched = await inspect(pair.remit, '835', { revision:3, settingsRevision:4 });
    assert.deepEqual(mismatched.preparation.gaps, [['Delivery', ['Match the saved 835 release timing']]]);
    assert.equal(mismatched.deliveryAllowed, false);
    await local.operate({action:'configure',version:4,settings:{...before,environment:'test-preview',trigger:'SETTLEMENT'}});
    const aligned = await inspect(pair.remit, '835', { revision:3, settingsRevision:5 });
    assert.deepEqual(aligned.preparation.gaps, []);
    assert.equal(aligned.digest, mismatched.digest);
    assert.notEqual(aligned.fingerprint, mismatched.fingerprint);
    assert.equal(aligned.deliveryAllowed, false);
    assert.equal(aligned.preparation.liveAllowed, false);
    const mixed = generatedBatch('balanced').remit;
    const terms = { revision:3, settingsRevision:5 };
    const grouped = await inspect(mixed, '835', terms);
    assert.deepEqual(grouped.grouping, { rule:'By payee', claims:3, payments:1, payees:1, matches:true });
    await assert.rejects(inspect(mixed.replace('N1*PE','N1*ZZ'),'835',terms), /GROUPING_UNVERIFIED/);
    await local.saveEdi({profile:{...agreed, batching:'One claim'},base:3},'admin');
    const single = { ...terms, revision:4 };
    await assert.rejects(inspect(mixed,'835',single),/GROUPING_MISMATCH/);
    assert.equal((await inspect(pair.remit,'835',single)).grouping.matches,true);
    assert.equal((await inspect(pair.claim,'837P',single)).grouping,undefined);
    console.log('Partner draft creation, mobile, download, restore, copy, role denial, stale saves and isolated settings passed.');
  } finally {
    await Promise.all([local.close(), receipts.close()]);
  }
});

// Legacy inserts used two application timestamps. Upgrade without rewriting
// history or attaching an earlier certification to the replacement revision.
await sandbox(async ({ db, url }) => {
  const root = new URL('../packages/db/prisma/migrations/', import.meta.url);
  const upgrade = '20261224000200_partner_revisions';
  const apply = async (name) => db.query(await readFile(new URL(name + '/migration.sql', root), 'utf8'));
  for (const name of (await readdir(root)).sort()) {
    if (name >= upgrade) break;
    if (/^\d{14}_/.test(name)) await apply(name);
  }
  const profile = wakeMedDraft();
  await db.query(`WITH draft AS (
    INSERT INTO edi_drafts(profile_key, version, profile, author)
    VALUES ($1, 1, $2, 'admin') RETURNING id, created_at
  ) INSERT INTO audit_events(actor, action, entity, entity_id, at)
    SELECT 'admin', 'EDI_DRAFT_SAVED', 'edi_draft', id, created_at + interval '13 milliseconds' FROM draft`,
    [ediKey(profile), profile]);
  const history = async () => (await db.query(`SELECT d.*, a.at, a.id AS event FROM edi_drafts d
    JOIN audit_events a ON a.entity_id=d.id WHERE d.version=1`)).rows;
  const before = await history();
  assert.equal(before.length, 1);
  const local = createLocalClaims(url);
  try {
    // Before the upgrade even an actor could be overwritten. Retain the
    // read-side check for older restores, then restore the fixture for migration.
    await db.query("UPDATE audit_events SET actor='observer' WHERE entity='edi_draft'");
    await assert.rejects(local.ediVersions(), /INVALID_PROFILE_HISTORY/);
    await assert.rejects(local.saveEdi({profile, base:1}, 'admin'), /INVALID_PROFILE_HISTORY/);
    await db.query("UPDATE audit_events SET actor='admin' WHERE entity='edi_draft'");
    await apply(upgrade);
    assert.deepEqual(await history(), before);
    await assert.rejects(db.query('DELETE FROM edi_drafts WHERE version=1'), /append only/);
    // The current client expects all subsequent audit columns on INSERT RETURNING.
    for (const name of (await readdir(root)).sort()) {
      if (name > upgrade && /^\d{14}_/.test(name)) await apply(name);
    }
    assert.equal((await local.saveEdi({profile:{...profile, payerId:'SYN-NEW'}, base:1}, 'admin')).version, 2);
    assert.deepEqual((await local.ediVersions()).map(v => v.profile.payerId), ['SYN-NEW', '']);
    assert.deepEqual(await history(), before);
    await assert.rejects(db.query('DELETE FROM edi_drafts WHERE version=1'), /append only/);
  } finally {
    await local.close();
  }
}, {migrate:false, port:Number(process.env.CLAIMS_BROWSER_POSTGRES_PORT ?? 54329)});
