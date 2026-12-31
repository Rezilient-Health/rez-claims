import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { createApiServer, createPreview } from '@rez-claims/api';
import { checkResizing, checkPhonePanel } from './phone-layout.mjs';

export async function reviewMixedFiles(root, intake, original, duplicate, familyId, local, paging) {
  const server = createApiServer(createPreview(root), intake, local);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let web, browser;
  try {
    web = await preview({
      configFile: false,
      root: 'apps/web',
      preview: {
        host: '127.0.0.1',
        port: 0,
        proxy: { '/api': 'http://127.0.0.1:' + server.address().port },
      },
    });
    browser = await chromium.launch();
    const page = await browser.newPage({ hasTouch: true });
    page.setDefaultTimeout(6000);
    const origin = 'http://127.0.0.1:' + web.httpServer.address().port;
    if (paging?.specialist) {
      const signIn = await page.request.post(origin + '/api/session', {
        headers: { 'x-synthetic-operator': paging.specialist, 'x-synthetic-run': '1' },
      });
      assert.equal(signIn.status(), 200);
      const queueUrl = origin+'/api/mixed-queue';
      const queueResponse = await page.request.get(queueUrl);
      assert.equal(queueResponse.status(),200);
      const snapshot = await queueResponse.json();
      assert.equal(snapshot.role,paging.specialist);
      const multiple = paging.isolated === 'roster' || paging.assignments;
      assert.equal(snapshot.rows.length,multiple ? 3 : 1);
      assert.equal(snapshot.rows[0].receipt,original.id);
      assert.doesNotMatch(JSON.stringify(snapshot),/fingerprint|source|location|system|claimsPatientId/);
      const detail = await (await page.request.get(origin+'/api/intake/'+original.id)).json();
      if (paging.assignments) {
        const reviewer = paging.specialist === 'reviewer';
        const reason = reviewer ? 'Site required' : 'No coverage';
        if (reviewer) assert.equal((await page.request.post(queueUrl,{
          headers:{'x-synthetic-run':'1'},data:{}})).status(),403);
        const queue = page.getByRole('region',{name:'Mixed-file holds'});
        for (const width of [1440,768,320]) {
          await page.setViewportSize({width,height:900});
          await page.goto(origin+'/operations?tab=Claims');
          const buttons = queue.getByRole('button',{name:'Review hold'});
          await buttons.first().waitFor();
          assert.equal(await buttons.count(), snapshot.rows.length);
          const option = page.getByLabel('Team view').locator('option:checked');
          assert.equal(await option.textContent(), (reviewer ? 'Claims Review' : 'Benefits')+' · 3');
          assert.equal(await page.getByText(/No claims currently need/).count(),0);
          assert.ok(await queue.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
          if (process.env.PLAN_SHOTS) await page.screenshot({path:process.env.PLAN_SHOTS+paging.specialist+'-'+width+'.png'});
          await buttons.nth(reviewer ? 0 : 1).click();
          const finding = page.locator('details[data-focused][open]').getByRole('region',{name:'Dated eligibility'});
          await finding.getByText(reason,{exact:true}).waitFor();
          if (reviewer) await finding.getByRole('button',{name:'Verify service site'}).waitFor();
          else {
            await finding.getByText(/Operations administrator/).waitFor();
            await finding.getByText('Line 1 · 2026-04-10', {exact:true}).waitFor();
            await finding.getByText('Coverage ended 2026-04-09. Verify renewal.', {exact:true}).waitFor();
            assert.equal(await finding.getByRole('button',{name:'Verify service site'}).count(),0);
            assert.ok(await finding.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
          }
          if (process.env.PLAN_SHOTS) await finding.screenshot({path:process.env.PLAN_SHOTS+paging.specialist+'-hold-'+width+'.png'});
          await page.goto(origin+'/operations?tab=Claims&view=Integration');
          await page.getByLabel('Team view').waitFor();
          assert.equal(await queue.count(),0);
        }
        return;
      }
      if (paging.isolated) {
        const follow = paging.isolated === 'followup';
        const employer = paging.isolated === 'employer';
        const roster = paging.isolated === 'roster';
        assert.equal(detail.claims[follow || employer || roster ? 1 : 0].eligibility.outcome,
          roster ? 'Roster update required' :
          employer ? 'History unavailable' :
          follow ? 'Follow-up history unavailable' : 'Site history unavailable');
        await page.goto(origin+'/review');
        await page.getByRole('region',{name:'Mixed-file holds'}).getByRole('button',{name:'Review hold'}).first().click();
        const held = page.locator('details[data-focused][open]').getByRole('region',{name:'Dated eligibility'});
        if (roster) {
          await held.getByText(/Benefits must obtain an updated roster and verify provider participation/).waitFor();
          assert.equal(await held.getByText(/Provider unmatched/).count(),2);
        } else await held.getByText(/Admin must reconcile/).waitFor();
        assert.equal(await held.locator('button,input,select').count(),0);
        for (const width of [1280,320]) {
          await page.setViewportSize({width,height:840});
          assert.ok(await held.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
          if (process.env.PLAN_SHOTS) await held.screenshot({path:process.env.PLAN_SHOTS+(roster?'roster-':employer?'employer-':follow?'followup-':'isolated-')+width+'.png'});
        }
        return;
      }
      const command = {action:paging.action,claim:snapshot.rows[0].claim,receipt:original.id,
        fingerprint:detail.claims[1].work.fingerprint,confirmed:true};
      const headers = {'x-synthetic-run':'1'};
      assert.equal((await page.request.post(queueUrl,{data:command})).status(),403);
      assert.equal((await page.request.post(queueUrl,{headers,data:{...command,confirmed:false}})).status(),400);
      assert.equal((await page.request.post(queueUrl,{headers,data:{...command,fingerprint:'0'.repeat(64)}})).status(),409);
      await page.goto(origin + '/review');
      const queue = page.getByRole('region',{name:'Mixed-file holds'});
      await queue.getByRole('button',{name:'Review hold'}).tap();
      const card = page.getByRole('region',{name:'Specialist follow-up'});
      await card.waitFor();
      if (paging.specialist==='finance') await card.getByRole('combobox').selectOption(paging.action);
      const button = card.getByRole('button',{name:/Send to/});
      assert.ok(await button.isDisabled());
      const panel = page.getByRole('region',{name:'Specialist review'});
      await panel.getByText(paging.outcome,{exact:true}).waitFor();
      await panel.getByText(paging.specialist === 'pricing' ? 'Rate dates differ' : 'SYN-X · SYN-SOUTH').waitFor();
      assert.equal(await panel.locator('button, input, select').count(),0);
      for (const width of [1280,768,320]) {
        await page.setViewportSize({width,height:840});
        assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if (process.env.MIXED_SHOTS)
          await card.screenshot({path:process.env.MIXED_SHOTS+paging.specialist+width+'.png'});
      }
      assert.equal(await page.locator('details[data-focused][open]').count(),1);
      await card.getByRole('checkbox').check();
      if (paging.specialist==='finance') {
        await card.getByRole('combobox').selectOption('verify_route');
        assert.ok(await button.isDisabled());
        await card.getByRole('combobox').selectOption(paging.action);
        await card.getByRole('checkbox').check();
      }
      await button.tap();
      await card.getByText(/Requested by/).waitFor();
      assert.equal((await page.request.post(queueUrl,{headers,data:command})).status(),409);
      await page.getByRole('button',{name:'Close',exact:true}).tap();
      await queue.waitFor({state:'detached'});
      const login = await page.request.post(origin+'/api/session',{
        headers:{'x-synthetic-operator':paging.recipient,'x-synthetic-run':'1'},
      });
      assert.equal(login.status(),200);
      assert.equal((await page.request.post(queueUrl,{headers,data:command})).status(),403);
      await page.reload();
      const assigned = queue.locator('div').filter({hasText:snapshot.rows[0].claim.slice(0,8)});
      await assigned.getByRole('button',{name:'Review hold'}).tap();
      await card.getByText(/Requested by/).waitFor();
      assert.equal(await card.getByRole('button',{name:/Send to/}).count(),0);
      if (paging.recipient==='admin') {
        await card.getByRole('link',{name:'Check Reference data'}).tap();
        await page.waitForURL(/tab=Reference(%20|\+)data/);
        await page.getByRole('heading',{name:'Reference library'}).waitFor();
        await page.waitForLoadState('networkidle');
      } else {
        await card.getByText(/Check the date and site/).waitFor();
        await card.getByLabel('Written source reference').fill('SYN-LETTER');
        await card.getByLabel('Received on').fill('2026-01-01');
        await card.getByLabel('Effective from').fill('2026-01-01');
        await card.getByLabel('Effective through').fill('2026-12-31');
        await card.getByLabel('Finding').selectOption('inconclusive');
        const save=card.getByRole('button',{name:'Record response'});
        assert.ok(await save.isDisabled());
        for(const width of [320,1440]){
          await page.setViewportSize({width,height:900});
          assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
          if(process.env.MIXED_SHOTS)await card.screenshot({path:process.env.MIXED_SHOTS+'response-'+width+'.png'});
        }
        await card.getByRole('checkbox').check();
        await save.click();
        await assigned.waitFor({state:'detached'});
        await page.request.post(origin+'/api/session',{headers:{...headers,'x-synthetic-operator':paging.specialist}});
        await page.reload();
        await queue.getByRole('button',{name:'Review hold'}).click();
        await card.getByLabel('Response decision').selectOption('clarify_reply');
        assert.equal(await card.locator('option[value=accept_reply]').count(),0);
        await card.getByLabel('Reason').selectOption('source');
        await card.getByRole('checkbox').check();
        await card.getByRole('button',{name:'Record decision'}).click();
        await queue.waitFor({state:'detached'});
      }
      return;
    }
    if (paging) {
      const registry = page.getByRole('region', { name: 'Claims patient registry' });
      const find = registry.getByLabel('Find a patient or claim');
      const button = (name) => registry.getByRole('button', { name, exact: true });
      const requests = [];
      page.on('request', (r) => {
        if (r.url().includes('/api/patients')) requests.push(r.url());
      });
      await page.goto(origin + '/operations?tab=Patients');
      await registry.getByText('1–10 of 19 patients').waitFor();
      await checkResizing(page, registry);
      await checkPhonePanel(page, registry);
      await page.setViewportSize({ width: 320, height: 760 });
      await button('Next patients').tap();
      await registry.getByText('11–19 of 19 patients').waitFor();
      await button('Previous patients').tap();
      await registry.getByText('1–10 of 19 patients').waitFor();
      await find.fill(paging.token.toLowerCase());
      await registry.getByText('Claim history · 11').waitFor();
      await button('Next').tap();
      await registry.getByText('11–11 of 11').waitFor();
      assert.equal(await registry.locator('article').count(), 1);
      await find.fill('%');
      await registry.getByText('No matching patient records.').waitFor();
      await page.goto(origin + '/operations?tab=Patients&fromClaim=' + paging.claim);
      await registry.getByText('Selected claim').waitFor();
      await button('Next').tap();
      await registry.getByText('11–11 of 11').waitFor();
      await button('Previous').tap();
      await registry.getByText('Selected claim').waitFor();
      await paging.enroll();
      await button('Next').tap();
      await registry.getByRole('alert').filter({hasText:/enrollment or claim history changed/}).waitFor();
      assert.equal(await registry.locator('article').count(), 0);
      assert.equal(await registry.locator('.registry-profile').count(), 0);
      await checkPhonePanel(page, registry);
      const originalSize = page.viewportSize();
      if (process.env.PLAN_SHOTS) for (const width of [1440, 320]) {
        await page.setViewportSize({ width, height: 850 });
        await registry.screenshot({path:process.env.PLAN_SHOTS+'refresh-'+width+'.png'});
      }
      await page.setViewportSize(originalSize);
      await button('Refresh records').tap();
      await registry.getByText('SYN-RENEW · SYN-NEXT').waitFor();
      await registry.getByText('Selected claim').waitFor();
      await registry.getByText('Claim history · 11').waitFor();
      await paging.receive();
      await button('Next').tap();
      await registry.getByText(/claim history changed/).waitFor();
      assert.equal(await registry.locator('article').count(), 0);
      await checkPhonePanel(page, registry);
      await button('Refresh records').tap();
      await registry.getByText('Claim history · 12').waitFor();
      await registry.getByText('Selected claim').waitFor();
      await button('Next').tap();
      await registry.getByText('11–12 of 12').waitFor();
      assert.ok(
        requests.length >= 7 && requests.every((url) => url === origin + '/api/patients/search'),
      );
      return;
    }
    if (familyId) {
      await page.goto(origin + '/operations?tab=Patients');
      const registry = page.getByRole('region', { name: 'Claims patient registry' });
      const find = registry.getByLabel('Find a patient or claim');
      await find.fill('Riley Example');
      await registry.getByText('Claim history · 5').waitFor();
      assert.equal(await registry.getByText('Relationship on 837 · Dependent child').count(),5);
      for(const width of [320,1440]){
        await page.setViewportSize({width,height:900});
        if(process.env.PLAN_SHOTS)await registry.locator('article').first().screenshot({path:process.env.PLAN_SHOTS+'dependent-'+width+'.png'});
      }
      const patients = await (await page.request.get(origin + '/api/patients')).json();
      const person = patients.find((p) => p.name === 'Riley Example');
      await checkPhonePanel(page, registry);
      await find.fill(person.claims[1].id);
      await registry.getByText('Claim history · 1').waitFor();
      await registry.getByText(person.id).waitFor();
      await find.fill('Avery Example');
      await registry.getByText('Relationship on 837 · Subscriber').waitFor();
      assert.equal(await registry.getByText('Relationship on 837 · Dependent child').count(),0);
      await registry.getByText('Claim history · 1').waitFor();
      await registry.getByText('Submitted payer (837) · SYN-P · Unverified').waitFor();
      await checkResizing(page, registry);
      await registry.getByRole('link', { name: 'Open receipt' }).click();
      await page
        .getByRole('dialog')
        .getByText(/6 claims/)
        .waitFor();
      await page.keyboard.press('Escape');
      await page.goto(origin + '/operations/intake?receipt=' + familyId);
      const dialog = page.getByRole('dialog');
      const filter = dialog.getByLabel('Claims for');
      await checkResizing(page, dialog);
      await filter.selectOption({ label: 'Riley Example (5)' });
      assert.equal(await dialog.locator('summary').count(), 5);
      // Same CLM01 as segment four. Preserve the selected occurrence.
      await dialog.locator('summary').nth(2).tap();
      await dialog.getByRole('button', { name: 'Analyze 837' }).tap();
      const viewer = page.getByRole('dialog', { name: 'Received 837' });
      await viewer.getByText('10 · CLM · Claim').waitFor();
      await viewer.locator('.x12-context').getByText('Claim · CLM 10').waitFor();
      await viewer.locator('.x12-context').getByText('Transaction · ST 9').waitFor();
      const beforeControl = page.viewportSize();
      for (const width of [1440, 320]) {
        await page.setViewportSize({width, height:840});
        const bounds = await viewer.boundingBox();
        await viewer.getByRole('button', {name:'Transaction 02 · ST02'}).tap();
        await viewer.getByText('9 · ST · Transaction header').waitFor();
        await viewer.getByText('ST02 · Transaction control number', {exact:true}).waitFor();
        assert.deepEqual(await viewer.boundingBox(), bounds);
        if (process.env.PLAN_SHOTS)
          await viewer.screenshot({path:process.env.PLAN_SHOTS+'control-'+width+'.png'});
        await viewer.getByText('Return to CLM01').tap();
        await viewer.getByText('10 · CLM · Claim').waitFor();
        assert.deepEqual(await viewer.boundingBox(), bounds);
      }
      await page.setViewportSize(beforeControl);
      await viewer.getByText('Close analysis').tap();
      await page.locator('dialog.edi-evidence').waitFor({ state: 'detached' });
      const response = dialog.locator('details[open] .mixed-responses');
      await response.getByText('Rejected at intake', {exact:true}).waitFor();
      await response.getByText('Nothing sent').waitFor();
      const initial = page.viewportSize();
      for (const width of [1440, 320]) {
        await page.setViewportSize({width, height:840});
        await response.evaluate(el => el.scrollIntoView({block:'center'}));
        assert.ok(await response.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        if (process.env.PLAN_SHOTS)
          await dialog.screenshot({path:process.env.PLAN_SHOTS+'responses-'+width+'.png'});
      }
      await page.setViewportSize(initial);
      await dialog.locator('summary').nth(2).tap();
      await dialog.locator('summary').nth(1).tap();
      await response.getByText('Awaiting reviewer decision').waitFor();
      const gate = dialog.locator('details[open]').getByRole('region',{name:'Wrong payer review'});
      assert.ok(await gate.getByRole('button',{name:'277CA rejection'}).isDisabled());
      for (const width of [1440,768,320]) {
        await page.setViewportSize({width,height:840});
        await gate.scrollIntoViewIfNeeded();
        assert.ok(await gate.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if(process.env.PLAN_SHOTS) await gate.screenshot({path:process.env.PLAN_SHOTS+'route-'+width+'.png'});
      }
      await page.setViewportSize(initial);
      await dialog.locator('summary').nth(1).tap();
      await dialog.locator('summary').first().tap();
      await response.getByText('Intake passed', {exact:true}).waitFor();
      await dialog.locator('details[open]').getByText('Patient · Dependent child').waitFor();
      await dialog
        .locator('details[open]')
        .getByText(/Subscriber · Avery Example/)
        .waitFor();
      await dialog.getByText('Reviewer hold · Possible duplicate').waitFor();
      const heldClaim = dialog.locator('details').filter({ hasText: 'Reviewer hold · Possible duplicate' }).first();
      const toggle = heldClaim.locator('summary').first();
      await toggle.tap();
      const comparison = heldClaim.getByText(/An earlier submission for this member/);
      await comparison.waitFor();
      await comparison.getByText('Claims Review · Possible duplicate', { exact: true }).waitFor();
      await heldClaim.getByText(/Earlier match · Claim segment 4 in this file/).waitFor();
      if (process.env.PLAN_SHOTS) {
        for (const width of [1440, 320]) {
          await page.setViewportSize({ width, height: 840 });
          await comparison.screenshot({ path: process.env.PLAN_SHOTS + 'pair-' + width + '.png' });
        }
        await page.setViewportSize(initial);
      }
      await toggle.tap();
      const exact = dialog.locator('summary').filter({ hasText: 'Rejected at intake · Duplicate' });
      await exact.tap();
      await dialog.getByText('Claims Review · Duplicate', { exact: true }).waitFor();
      await dialog.getByText(/This is an exact duplicate/).waitFor();
      await exact.tap();
      const npi = dialog.locator('summary').filter({ hasText: 'Rejected at intake · Invalid NPI' });
      await npi.tap();
      await dialog.getByText('Operations · Invalid NPI', { exact: true }).waitFor();
      await dialog.getByText(/request a corrected identifier before checking/).waitFor();
      await npi.tap();
      await checkPhonePanel(page, dialog);
      const focused = page.waitForResponse((response) =>
        response.url().endsWith('/api/patients/search'),
      );
      await dialog.getByRole('link', { name: 'View patient history across runs' }).tap();
      const result = await (await focused).json();
      assert.equal(result.total, 1);
      assert.deepEqual(result.profile, person);
      await registry.getByText(person.id, { exact: true }).waitFor();
      await registry.getByText('Claim history · 5').waitFor();
      assert.equal(await registry.getByText('Relationship on 837 · Dependent child').count(),5);
      assert.equal(await registry.locator('article').count(), 5);
      assert.equal(await registry.getByText('Avery Example').count(), 0);
      await checkPhonePanel(page, registry);
      await page.goto(origin + '/operations/intake?receipt=' + familyId);
      await filter.selectOption({ label: 'Avery Example (1)' });
      await dialog.locator('summary').tap();
      await dialog.getByText('Patient · Subscriber').waitFor();
      await checkPhonePanel(page, dialog);
      const history = dialog.getByRole('link', { name: 'View patient history across runs' });
      const target = await history.getAttribute('href');
      await history.tap();
      await registry.getByText('Avery Example', { exact: true }).waitFor();
      await registry.getByText('Claim history · 1').waitFor();
      let reads = 0;
      await page.route('**/api/patients**', (route) => {
        reads++;
        return route.abort();
      });
      const signIn = await page.request.post(origin + '/api/session', {
        headers: { 'x-synthetic-operator': 'reviewer', 'x-synthetic-run': '1' },
      });
      assert.equal(signIn.status(), 200);
      await page.goto(origin + '/operations/intake?receipt=' + familyId);
      await filter.selectOption({ label: 'Avery Example (1)' });
      await dialog.locator('summary').tap();
      await dialog.getByText('Patient · Subscriber').waitFor();
      assert.equal(await history.count(), 0);
      await page.goto(origin + target);
      await page.getByText('Patient history requires registry access.').waitFor();
      assert.equal(reads, 0);
      return;
    }
    await page.goto(origin + '/operations/intake?receipt=' + original.id);
    await page.getByRole('dialog').getByText('3 claims · $1,250.00 billed').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    for (const receipt of [original, duplicate]) {
      await page.getByLabel('Search receipt ID').fill(receipt.id);
      await page.getByRole('button', { name: receipt.id, exact: true }).tap();
      const dialog = page.getByRole('dialog');
      await dialog.getByText('3 claims · $1,250.00 billed').waitFor();
      if (receipt.duplicateOf) await dialog.getByText(/Showing the original receipt/).waitFor();
      for (const claim of ['Claim A · 837P', 'Claim B · 837P', 'Claim C · 837I']) {
        await dialog.locator('summary').filter({ hasText: claim }).tap();
      }
      assert.equal(await dialog.locator('summary').getByText('Intake passed').count(), 3);
      assert.equal(await dialog.locator('.mixed-responses').count(), receipt.duplicateOf ? 0 : 3);
      assert.equal(await dialog.getByText(/Duplicate file · No new response/).count(), receipt.duplicateOf ? 3 : 0);
      const panels = dialog.getByRole('region', { name: 'Dated eligibility' });
      assert.equal(await panels.count(), 3);
      const site = panels.first();
      if (!receipt.duplicateOf) {
        await site.getByText('Site required').waitFor();
        await site.getByRole('button', {name:'Verify service site'}).tap();
        const choice = site.getByLabel('Health system and location');
        assert.equal(await choice.inputValue(),'');
        const submit = site.getByRole('button',{name:'Confirm service site'});
        assert.ok(await submit.isDisabled());
        await choice.selectOption({label:'SYN-X · SYN-LOC'});
        const source = site.getByLabel('Encounter source ID');
        await source.fill('SYN-DOC-1');
        const confirm = site.getByRole('checkbox');
        await confirm.check();
        await source.fill('SYN-DOC-11');
        assert.ok(!await confirm.isChecked());
        for (const width of [1280,768,320]) {
          await page.setViewportSize({width,height:860});
          assert.ok(await site.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
          if (process.env.MIXED_SHOTS) await site.screenshot({path: process.env.MIXED_SHOTS+'site-'+width+'.png'});
        }
        await confirm.check();
        await submit.tap();
        await site.getByText('Proposed allowance · $125.00').waitFor();
        await page.setViewportSize({width:1280,height:860});
      } else {
        await site.getByText('Proposed allowance · $125.00').waitFor();
        assert.equal(await site.getByRole('button',{name:'Correct service site'}).count(),0);
      }
      assert.equal(await panels.nth(1).getByText(process.argv.includes('--stale') ? /Provider unmatched/ : 'Provider · Check').count(), 2);
      await panels.last().getByText('No coverage', { exact: true }).waitFor();
      if (process.env.MIXED_SHOTS)
        await panels.nth(1).screenshot({path:process.env.MIXED_SHOTS + page.viewportSize().width + '.png'});
      await dialog.getByText('Line 2 · LAB').waitFor();
      await dialog.getByRole('button', { name: 'View line 2 in 837' }).tap();
      const viewer = page.getByRole('dialog', { name: 'Received 837' });
      await viewer.getByText('Claim B · Line 2').waitFor();
      await viewer.getByText('8 · LX · Service line').waitFor();
      await viewer.getByText('LX01 · Line number').waitFor();
      const serviceJump = viewer.getByRole('combobox', {name:'Claim services'});
      assert.equal(await serviceJump.locator('option:not([disabled])').count(), 2);
      await serviceJump.selectOption('0');
      await viewer.getByText('7 · LX · Service line', {exact:true}).waitFor();
      assert.equal(await viewer.getByText('Claim B · Line 1', {exact:true}).count(), 1);
      assert.equal(await viewer.getByText('Claim B · Line 2').count(), 0);
      await serviceJump.selectOption('1');
      await viewer.getByText('Claim B · Line 2', {exact:true}).waitFor();
      await viewer.getByText('8 · LX · Service line', {exact:true}).waitFor();
      await checkPhonePanel(page, viewer);
      const originalSize = page.viewportSize();
      for (const width of [1210, 768, 320]) {
        await page.setViewportSize({ width, height: 860 });
        // Compare segment changes only after Chromium has applied the new viewport
        // and recomputed the native scrollbar gutter for the open modal.
        await page.waitForFunction(expected => innerWidth === expected, width);
        await viewer.evaluate(async () => {
          await document.fonts.ready;
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
        const frame = await viewer.boundingBox();
        const close = viewer.getByRole('button', { name: 'Close analysis' });
        const anchor = await close.boundingBox();
        for (const tag of ['ISA', 'CLM', 'LX']) {
          await viewer.locator('.x12-list button').filter({ has: page.getByText(tag, { exact: true }) }).first().tap();
          await viewer.locator('.x12-inspect > strong').filter({ hasText: ' · ' + tag + ' · ' }).waitFor();
          assert.equal(await viewer.getByText(/Claim B · Line/).count(), 0);
          assert.deepEqual(await viewer.boundingBox(), frame);
          await viewer.evaluate((el) => { el.scrollTop = el.scrollHeight; });
          assert.deepEqual(await close.boundingBox(), anchor);
          assert.ok(await close.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
          }));
          await viewer.evaluate((el) => { el.scrollTop = 0; });
        }
      }
      await page.setViewportSize(originalSize);
      await viewer.getByRole('searchbox').fill('CLM');
      await viewer.locator('.x12-list button').first().tap();
      await viewer.getByText('Return to LX01').tap();
      await viewer.getByText('8 · LX · Service line').waitFor();
      await viewer.getByText('Close analysis').tap();
      await page.locator('dialog.edi-evidence').waitFor({ state: 'detached' });
      assert.equal(await dialog.getByRole('button', { name: 'View line 2 in 837' }).evaluate(
        (el) => el === document.activeElement,
      ), true);
      const openLine = dialog.getByRole('button', { name: 'View line 2 in 837' });
      for (const width of [1440, 768, 430, 390, 320]) {
        await page.setViewportSize({ width, height: 780 });
        await openLine.press('Enter');
        await viewer.getByText('8 · LX · Service line').waitFor();
        await viewer.getByText('Claim B · Line 2', {exact:true}).waitFor();
        if (process.env.NAV_SHOTS)
          await viewer.screenshot({ path: process.env.NAV_SHOTS + 'source-' + width + '.png' });
        const selected = viewer.locator('.x12-slots button[aria-pressed=true]');
        const focused = async (target) => assert.ok(await target.evaluate(el => {
          const r = el.getBoundingClientRect();
          return el === document.activeElement &&
            el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }), 'Expected visible focus on ' + await target.innerText());
        await viewer.locator('.x12-context button').filter({ hasText: 'Claim' }).press('Enter');
        await viewer.getByText('CLM01 · Claim reference', { exact: true }).waitFor();
        await focused(selected);
        await viewer.getByText('Return to LX01').press('Enter');
        await viewer.getByText('8 · LX · Service line').waitFor();
        await focused(selected);
        const search = viewer.getByRole('searchbox');
        await search.fill('LX');
        await page.keyboard.press('Tab');
        const rows = viewer.locator('.x12-list button');
        await focused(rows.filter({ has: page.getByText('8', { exact: true }) }));
        await page.keyboard.press('End');
        await focused(rows.last());
        await page.keyboard.press('Home');
        await focused(rows.first());
        await page.keyboard.press('ArrowDown');
        await focused(rows.nth(1));
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('Enter');
        await focused(selected);
        if (process.env.NAV_SHOTS)
          await viewer.screenshot({ path: process.env.NAV_SHOTS + width + '.png' });
        await page.keyboard.press('Escape');
        await page.locator('dialog.edi-evidence').waitFor({ state: 'detached' });
        await focused(openLine);
        if (process.env.NAV_SHOTS)
          await dialog.screenshot({ path: process.env.NAV_SHOTS + 'return-' + width + '.png' });
      }
      await page.setViewportSize(originalSize);
      await dialog.getByText('Transaction 02 · Claim segment 11').waitFor();
      assert.equal(await dialog.locator('pre').count(), 0);
      await checkPhonePanel(page, dialog);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      await page.setViewportSize({ width: 320, height: 760 });
    }
    for (const role of ['observer', 'finance', 'pricing', 'reviewer', 'benefits', 'admin']) {
      const signIn = await page.request.post(origin + '/api/session', {
        headers: { 'x-synthetic-operator': role, 'x-synthetic-run': '1' },
      });
      assert.equal(signIn.status(), 200);
      const file = await (await page.request.get(origin + '/api/intake/' + original.id)).json();
      assert.equal(file.claims.every(c => !!c.eligibility), ['admin', 'reviewer', 'benefits'].includes(role));
    }
    const altered = await intake.detail(original.id);
    altered.claims[1].lines[0].sourceSegment = altered.claims[0].lines[0].sourceSegment;
    await page.route('**/api/intake/' + original.id, route => route.fulfill({ json: altered }));
    await page.goto(origin + '/operations/intake?receipt=' + original.id);
    await page.locator('summary').filter({ hasText: 'Claim B · 837P' }).tap();
    await page.getByRole('button', { name: 'View line 1 in 837' }).tap();
    const blocked = page.getByRole('dialog', { name: 'Received 837' });
    await blocked.getByText(/Cannot match a readable 837/).waitFor();
    assert.equal(await blocked.locator('.x12-viewer').count(), 0);
    console.log(
      'Original and duplicate mixed detail, all claims, service lines and mobile dialog passed.',
    );
  } finally {
    await browser?.close();
    await web?.close();
    server.close();
    server.closeAllConnections();
  }
}
