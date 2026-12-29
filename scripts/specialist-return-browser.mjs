import { createHash } from 'node:crypto';
import { manualContinuation } from './manual-continuation.mjs';
import { referenceTemplate, pricingReturnEvidenceText } from '@rez-claims/contracts';
import { confirmEvidence } from './investigation-steps.mjs';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { withControlBrowser } from './control-browser.mjs';

await browserSandbox(lab => stage(lab, 2, async ({ store, ids: [batch, recoveryBatch] }) => {
  const receipts = createReceiptStore(lab.url);
  const current = async () => (await store.list(undefined, batch))[0].claims.find(c => c.scenario === 'zero-pay');
  const { id } = await current();
  await withControlBrowser(lab.root, receipts, async (page, origin) => {
    const button = name => page.getByRole('button', { name, exact: true });
    const panel = page.getByRole('dialog', { name: 'AI investigation' });
    await manualContinuation(page, origin, store, recoveryBatch);
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(origin + '/runs?batch=' + batch + '&claim=' + id);
    const historyRow = page.locator('.claim-record .run-states');
    const audit = historyRow.getByRole('button', { name: 'Audit trail' });
    await audit.waitFor();
    for (const width of [320, 390, 430, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      const a = await audit.boundingBox();
      assert.ok(a.x >= 0 && a.x + a.width <= width);
      const checks = page.locator('.review-checks');
      await checks.locator(':scope > summary').click();
      const analyze = checks.getByRole('button', { name: 'Analyze 837' });
      const b = await analyze.boundingBox();
      assert.ok(b.x >= 0 && b.x + b.width <= width);
      if (process.env.CLAIMS_ROLE_SHOTS) await checks.screenshot({
        path: process.env.CLAIMS_ROLE_SHOTS + 'checks' + width + '.png'});
      await analyze.click();
      const viewer = page.getByRole('dialog', {name:'Received 837'});
      await viewer.getByText(/Verified synthetic receipt/).waitFor();
      await page.keyboard.press('Escape');
      await page.locator('dialog.edi-evidence').waitFor({state:'detached'});
      if (process.env.CLAIMS_ROLE_SHOTS) await page.locator('.claim-summary').screenshot({
        path: process.env.CLAIMS_ROLE_SHOTS + 'summary' + width + '.png'});
      await checks.locator(':scope > summary').click();
    }
    await audit.click();
    const history = page.getByRole('dialog', { name: 'Claim audit trail' });
    await history.waitFor();
    await page.keyboard.press('Escape');
    await history.waitFor({ state: 'hidden' });
    await button('Escalate with AI').click();
    await confirmEvidence(panel);
    await button('Decline suggestion').click();
    await panel.getByText(/Suggestion declined/).waitFor();
    await panel.getByRole('button', { name: /Review confirmed/ }).click();
    await panel.getByText(/Review confirmed · Suggestion declined/).waitFor();
    await panel.getByText('ZERO × 1', { exact: false }).first().waitFor();
    await button('Back to decision').click();
    await button('Review suggestion again').click();
    await confirmEvidence(panel);
    await button('Approve suggestion').click();
    // Lose the final response only after the server commits. Never submit twice.
    const beforeSend = await current();
    assert.equal(beforeSend.updates.length, 0);
    const sent = [];
    const loseReply = async route => {
      const request = route.request();
      if (request.method() !== 'POST' || request.postDataJSON().action !== 'review_update')
        return route.continue();
      sent.push(request.postDataJSON());
      const result = await route.fetch();
      assert.ok(result.ok());
      await route.abort();
    };
    await page.route('**/api/local-runs', loseReply);
    await button('Send escalation to Pricing').click();
    await page.getByText('Escalation saved. Pricing now owns this review.',{exact:true}).waitFor({timeout:5000});
    const afterSend = await current();
    assert.equal(sent.length, 1);
    assert.equal(afterSend.updates.length, 1);
    assert.equal(afterSend.updates[0].review_id, sent[0].reviewId);
    assert.equal(afterSend.version, beforeSend.version + 1);
    assert.equal(afterSend.payment, 'NONE');
    assert.equal(await page.getByText('Result unconfirmed').count(),0);
    if (process.env.READBACK_SHOTS) {
      for (const width of [320,1440]) {
        await page.setViewportSize({width,height:900});
        const status = page.getByRole('status').filter({hasText:'Escalation saved.'});
        await status.screenshot({path:process.env.READBACK_SHOTS+width+'.png'});
        assert.ok(await status.evaluate(el => el.scrollWidth <= el.clientWidth));
      }
    }
    await page.unroute('**/api/local-runs', loseReply);
    await button('Investigate with AI').click();
    await confirmEvidence(panel);
    await button('Approve suggestion').click();
    const finding = await panel.getByLabel('Specialist note draft').inputValue();
    await panel.getByRole('button', { name: 'Save specialist note' }).click();
    // Measure both controls in one layout frame as the drawer scrolls or resizes.
    const verificationBounds = label => label.evaluate(el => {
      const box = el.querySelector('input').getBoundingClientRect().toJSON();
      const text = el.querySelector('span').getBoundingClientRect().toJSON();
      if (!box.width || !box.height || !text.width || !text.height) throw Error('Missing verification control');
      return { box, text };
    });
    const checkLayout = async (scope) => {
      const region = scope.getByRole('region', { name: 'Pricing resolution' });
      const checkbox = region.getByRole('checkbox', { name: /I verified the service/ });
      await checkbox.waitFor();
      await checkbox.scrollIntoViewIfNeeded();
      const { box, text } = await verificationBounds(region.locator('label:has(input[type=checkbox])'));
      assert.ok(Math.abs(box.y - text.y) <= 2, 'Checkbox aligns with the first text line');
      assert.ok(text.x >= box.x + box.width + 8, 'Label sits beside the checkbox');
      assert.ok(text.x + text.width <= page.viewportSize().width, 'Label fits the viewport');
    };
    await checkLayout(page);
    assert.equal(await page.getByRole('link', { name: 'Review exception' }).count(), 0);
    await button('Investigate with AI').click();
    await confirmEvidence(panel);
    await panel.getByRole('button', { name: 'Write follow-up' }).click();
    await panel.waitFor({ state: 'hidden' });
    const field = page.getByLabel('Specialist note', { exact: true });
    await page.locator("#specialist-response:not([readonly])").waitFor();
    assert.equal(await field.inputValue(), '');
    assert.equal(await page.getByText(/draft has been preserved/).count(), 0);
    const saved = await current();
    assert.equal(saved.updates.at(-1).note, finding);
    assert.equal(saved.escalated, true);
    const manual = button('Resolve and return to review');
    const confirmation = page.getByLabel(/I reviewed the claim evidence/);
    assert.ok(await manual.isDisabled());
    await confirmation.check();
    await field.fill('Review still pending.');
    assert.ok(await manual.isDisabled());
    assert.equal(await confirmation.isChecked(), false);
    await button('Investigate with AI').click();
    await panel.getByText(/draft has been preserved/).waitFor();
    assert.equal(await panel.getByLabel('Pricing resolution').count(), 0);
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    assert.equal(await field.inputValue(), 'Review still pending.');
    await field.fill('');
    await button('Investigate with AI').click();
    await panel.getByText(finding, { exact: true }).waitFor();
    await panel.getByLabel(pricingReturnEvidenceText).waitFor();
    const statement = panel.locator('.review-confirmation');
    for (const width of [1440, 768, 320]) {
      await page.setViewportSize({ width, height: 850 });
      await statement.scrollIntoViewIfNeeded();
      const { box, text } = await verificationBounds(statement);
      assert.ok(Math.abs(box.y - text.y) <= 2 && text.x >= box.x + box.width + 8,
        'Return verification checkbox aligns with the first line at ' + width + 'px ' + JSON.stringify({ box, text }));
      assert.ok(await statement.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      if (process.env.CLAIMS_ROLE_SHOTS) await statement.screenshot({
        path: process.env.CLAIMS_ROLE_SHOTS + 'verification-' + width + '.png',
      });
    }
    await page.setViewportSize({ width: 1440, height: 950 });
    await confirmEvidence(panel);
    await panel.getByRole('button', { name: /Review confirmed/ }).click();
    await panel.getByRole('button', { name: 'Back to decision' }).click();
    const resolve = panel.getByRole('button', { name: 'Resolve and save follow-up' });
    assert.ok(await resolve.isDisabled());
    for (const width of [1440, 430, 390, 320]) {
      await page.setViewportSize({ width, height: 760 });
      await checkLayout(panel);
      const action = await resolve.boundingBox();
      const next = await panel.getByRole('button', { name: 'Write follow-up' }).boundingBox();
      assert.equal(await panel.getByRole('link', { name: 'Review exception' }).count(), 0);
      assert.equal(next.height, action.height);
      assert.ok(Math.abs(next.width - action.width) <= 1);
      assert.ok(next.y >= action.y + action.height + 8);
    }
    await panel.getByText('I verified the service and rate against the schedule.').click();
    assert.ok(await resolve.isEnabled());
    const afterReview = await current();
    assert.equal(afterReview.investigationSteps.length, saved.investigationSteps.length + 1);
    assert.equal(afterReview.investigationSteps.at(-1).summary, pricingReturnEvidenceText);
    assert.deepEqual({ ...afterReview, investigationSteps: saved.investigationSteps }, saved);
    const note = await panel.locator('.pricing-return p').innerText();
    // Closing the drawer does not prove that the return was committed.
    const [pricingReturn] = await Promise.all([
      page.waitForResponse(r => r.url() === origin + '/api/local-runs' && r.request().method() === 'POST'),
      resolve.click(),
    ]);
    assert.ok(pricingReturn.ok(), 'Pricing return failed with status ' + pricingReturn.status());
    await panel.waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.reload();
    const decision = page.getByRole('region', { name: 'Zero payment resolution' });
    await decision.waitFor();
    const assist = page.getByRole('switch', {name:'Show AI investigation guidance'});
    await page.locator('.assisted-finding').waitFor();
    await assist.click();
    await page.locator('.assisted-finding').waitFor({state:'detached'});
    await decision.waitFor();
    await assist.click();
    await page.locator('.assisted-finding').waitFor();
    assert.equal(await button('Investigate with AI').count(), 0);
    assert.equal(await page.getByRole('link', { name: 'Review exception' }).count(), 0);
    await decision.getByText('Service and schedule evidence').click();
    await decision.getByText(/ZERO × 1/).first().waitFor();
    await decision.getByText('Service and schedule evidence').click();
    await audit.click();
    await history.getByText('Review confirmed', { exact: true }).waitFor();
    await history.getByText('I verified the service and rate against the schedule.').waitFor();
    const download = page.waitForEvent('download');
    await history.getByRole('button', { name: 'Export review confirmations' }).click();
    const csv = await readFile(await (await download).path(), 'utf8');
    assert.ok(csv.includes('Simulation'));
    assert.ok(csv.includes('DECLINED'));
    assert.equal(csv.split(pricingReturnEvidenceText).length - 1, 2);
    assert.equal(csv.split('REVIEWED').length - 1, 5);
    await history.getByText('AI suggestion declined', { exact: true }).waitFor();
    const archive = (await current()).receiptEvidence;
    const search = history.getByLabel('Search claim audit trail');
    await search.fill('archived');
    const archived = history.locator('li').filter({ hasText: 'Claim file archived' });
    await archived.getByText('Receipt evidence').click();
    assert.equal(await archived.locator('time').getAttribute('datetime'), archive.record.at);
    assert.ok((await archived.innerText()).includes(archive.record.id));
    assert.ok((await archived.innerText()).includes(archive.digest));
    for (const width of [1440, 320]) {
      await page.setViewportSize({width,height:920});
      assert.ok(await archived.evaluate(el => el.scrollWidth <= el.clientWidth));
      if (process.env.TIMELINE_SHOTS) await archived.screenshot({path:process.env.TIMELINE_SHOTS+'receipt-'+width+'.png'});
    }
    await search.fill('');
    const timeline=history.locator('details.review-timeline');
    await timeline.locator('summary').click();
    for (const width of [1440,768,320]) {
      await page.setViewportSize({width,height:920});
      const save=timeline.getByRole('button',{name:'Download review history'});
      assert.ok(await save.isDisabled());
      await timeline.getByRole('checkbox').check();
      assert.ok(await timeline.evaluate(el=>el.scrollWidth<=el.clientWidth));
      if (process.env.TIMELINE_SHOTS) await timeline.screenshot({path:process.env.TIMELINE_SHOTS+width+'.png'});
      const [file]=await Promise.all([page.waitForEvent('download'),save.click()]);
      const log=await readFile(await file.path(),'utf8');
      for(const value of ['REVIEW_ESCALATE','REVIEW_NOTE','REVIEW_RETURN','INVESTIGATION_DECLINED','Simulation']) assert.ok(log.includes(value));
      assert.ok(!log.includes(note));
      await timeline.getByText('Review history download started.').waitFor();
      const verification = timeline.locator('.export-receipt');
      const digest = value => createHash('sha256').update(value).digest('hex');
      assert.equal(await verification.locator('code').innerText(), digest(log));
      const scope=timeline.getByLabel('History to export');
      await timeline.getByRole('checkbox').check();
      await scope.selectOption('claim');
      assert.equal(await verification.count(), 0);
      const download=timeline.getByRole('button',{name:'Download claim history'});
      assert.ok(await download.isDisabled());
      await timeline.getByRole('checkbox').check();
      if(process.env.TIMELINE_SHOTS) await timeline.screenshot({path:process.env.TIMELINE_SHOTS+'claim-'+width+'.png'});
      const [all]=await Promise.all([page.waitForEvent('download'),download.click()]);
      const csvText=await readFile(await all.path(),'utf8');
      for(const label of ['FILE_ARCHIVED','ACCEPTED_AND_QUEUED','ZERO_PAY_REVIEW','REVIEW_HELD','INVESTIGATION_DECLINED','REVIEW_RETURN'])assert.ok(csvText.includes(label));
      assert.ok(!csvText.includes(note));
      await timeline.getByText('Claim history download started.').waitFor();
      assert.equal(await verification.locator('code').innerText(), digest(csvText));
      assert.ok((await verification.innerText()).includes((csvText.trim().split('\r\n').length-1)+' records'));
      assert.ok(await timeline.evaluate(el=>el.scrollWidth<=el.clientWidth));
      if (process.env.TIMELINE_SHOTS) await timeline.screenshot({path:process.env.TIMELINE_SHOTS+'verified-'+width+'.png'});
      if (width===320) {
        const extra=[];
        const track=file=>extra.push(file);
        page.on('download',track);
        const changed = [
          csvText.replaceAll(id, batch),
          csvText.replace('ZERO_PAY_REVIEW', 'UNKNOWN_REASON'),
          csvText.replace('"Return confirmed"', '"Confirmation unavailable"'),
          csvText.replace(/,"[a-f0-9]{64}","Review",/, ',"","Review",'),
          ...[sent[0].reviewId, sent[0].investigation.schedule, sent[0].investigation.roster].map(value =>
            csvText.split('\r\n').map(row => row.includes('"REVIEW_ESCALATE"')
              ? row.replace(value,batch) : row).join('\r\n')),
          csvText.slice(csvText.indexOf('\r\n') + 2),
          csvText.replace(/[^\r\n]+\r\n$/, ''),
          csvText.replace('"REVIEW_HELD"', '"APPROVE"'),
          csvText.replace('"INVESTIGATION_DECLINED"', '"INVESTIGATION_REVIEWED"'),
          csvText.replace('"REVIEW_RETURN"', '"REVIEW_NOTE"'),
          csvText.replace(archive.record.id, batch),
          csvText.replaceAll(archive.record.at, '2020-01-01T00:00:00.000Z'),
          csvText.replace('"FILE_ARCHIVED"', '"DUPLICATE_RECEIVED"'),
          csvText.replaceAll((await current()).submission.source.sha256, 'a'.repeat(64)),
        ];
        // Even a second valid timestamp must match the prepared bytes.
        const otherTime = csvText.split('\r\n').map(row => row.includes('"ACCEPTED_AND_QUEUED"')
          ? row.replace(/"[^"]+"$/, '"2000-01-01T00:00:00.000Z"') : row).join('\r\n');
        assert.notEqual(otherTime, csvText);
        for (const body of [...changed, otherTime, csvText]) {
          if (changed.includes(body)) assert.notEqual(body, csvText);
          const version = body === csvText ? {} : {'x-report-version':digest(body === otherTime ? csvText : body)};
          await page.route('**/api/review-history.csv',route=>route.fulfill({
            status:200,contentType:'text/csv',headers:{...version,'content-disposition':'attachment; filename="claim-history-'+id+'.csv"'},body,
          }),{times:1});
          await timeline.getByRole('checkbox').check();
          await download.click();
          await timeline.getByText(/History changed/).waitFor({timeout:5000});
          assert.ok(await download.isDisabled());
          assert.equal(await verification.count(), 0);
        }
        page.off('download',track);
        assert.equal(extra.length,0);
      }
      await scope.selectOption('review');
    }
    await page.setViewportSize({width:1440,height:950});
    await timeline.locator('summary').click();
    await history.getByLabel('Review confirmation report scope').selectOption('run');
    const full = page.waitForEvent('download');
    await history.getByRole('button', { name: 'Export review confirmations' }).click();
    assert.equal((await full).suggestedFilename(), 'synthetic-review-audit-' + batch + '.csv');
    assert.equal(await readFile(await (await full).path(), 'utf8'), csv);
    assert.ok(csv.includes('I verified the service and rate against the schedule.'));
    const result = await current();
    assert.deepEqual(result.updates.slice(-3).map(u => u.action), ['ESCALATE', 'NOTE', 'RETURN']);
    assert.equal(result.updates.at(-1).acting_role, 'PRICING');
    assert.equal(result.updates.at(-1).note, note);
    assert.equal(result.owner, 'REVIEWER');
    assert.equal(result.escalated, false);
    assert.equal(result.claim, 'HELD');
    assert.equal(result.payment, 'NONE');
    assert.equal(result.remit, 'NONE');
    await button('Close audit trail').click();
    await history.waitFor({ state: 'hidden' });
    const route = decision.getByRole('combobox');
    const explain = decision.getByRole('textbox');
    const confirm = decision.getByRole('checkbox');
    await route.selectOption('PRICING');
    await explain.fill('Check the contract for this service.');
    await confirm.check();
    assert.ok(await button('Send to Pricing').isEnabled());
    await page.setViewportSize({width:320,height:850});
    await button('Claim actions').click();
    await decision.waitFor();
    assert.equal(await explain.inputValue(), 'Check the contract for this service.');
    assert.ok(await decision.evaluate(el => el.scrollWidth <= el.clientWidth));
    await button('Close claim actions').click();
    await page.setViewportSize({width:1440,height:950});
    await decision.waitFor();
    await route.selectOption('REVIEWER');
    assert.equal(await confirm.isChecked(), false);
    await explain.fill('Awaiting the plan document.');
    await confirm.check();
    await button('Save and keep on hold').click();
    await button('Update manual review').waitFor();
    await page.reload();
    await button('Update manual review').click();
    await route.selectOption('BENEFITS');
    await explain.fill('Verify the applicable plan rule.');
    await confirm.check();
    await button('Send to Benefits').click();
    await page.getByLabel('Specialist note', {exact:true}).waitFor();
    const referred = await current();
    assert.equal(referred.owner, 'BENEFITS');
    assert.equal(referred.escalated, true);
    assert.equal(referred.claim, 'HELD');
    assert.equal(referred.payment, 'NONE');
    assert.match(referred.updates.at(-1).note, /Verify the applicable plan rule/);
    assert.equal(await button('Investigate with AI').count(), 0);
    const draft = 'Plan rules require the correct contracted rate.';
    const original = await current();
    for (const width of [1440, 320]) {
      await page.setViewportSize({width,height:850});
      if (width === 320) await button('Claim actions').click();
      await field.fill(draft);
      await confirmation.check();
      await button('Check with plan administrator').click();
      const warning = page.getByRole('region',{name:'Unsaved specialist note'});
      await warning.waitFor();
      assert.equal(await button('Resolve and return to review').count(),0);
      assert.equal(await button('Record external request').count(),0);
      assert.ok(await warning.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      if (process.env.DRAFT_SHOTS) await warning.screenshot({path:process.env.DRAFT_SHOTS+width+'.png'});
      await button('Back to specialist note').click();
      assert.equal(await field.inputValue(),draft);
      assert.equal(await confirmation.isChecked(),false);
      assert.ok(await button('Resolve and return to review').isDisabled());
    }
    await button('Check with plan administrator').click();
    await button('Discard draft and check plan').click();
    assert.ok(await button('Record external request').isDisabled());
    await button('Back to specialist review').click();
    assert.equal(await field.inputValue(),'');
    assert.equal(await confirmation.isChecked(),false);
    assert.deepEqual((await current()).updates,original.updates);
    await page.setViewportSize({width:1440,height:950});
    // The mobile panel can still be exiting. Only submit the desktop form.
    await page.getByRole('dialog', { name: 'Claim actions' }).waitFor({ state: 'detached' });
    await page.locator('.local-workflow-stack').getByLabel('Specialist note', {exact:true}).waitFor();
    await field.fill(draft);
    await page.getByLabel(/I reviewed the claim evidence/).check();
    const unavailable = route => route.request().method() === 'POST'
      ? route.fulfill({status:409, json:{error:'conflict', reason:'review_history'}})
      : route.fallback();
    await page.route('**/api/local-runs', unavailable);
    await button('Resolve and return to review').click();
    const blocked = page.getByRole('alert').filter({hasText:'The review history could not be verified'});
    await blocked.waitFor();
    await page.unroute('**/api/local-runs', unavailable);
    for (const width of [1440,320]) {
      await page.setViewportSize({width,height:850});
      assert.ok(await blocked.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      if (process.env.HANDOFF_SHOTS)
        await blocked.screenshot({path: process.env.HANDOFF_SHOTS + 'history' + width + '.png'});
    }
    assert.deepEqual((await current()).updates, original.updates);
    await page.setViewportSize({width:1440,height:950});
    // Wait for the desktop form after the narrow error-state check. Enter
    // on an exiting drawer or a still-disabled button sends no request.
    await page.getByRole('dialog', { name: 'Claim actions' }).waitFor({ state: 'detached' });
    const desktopForm = page.locator('.local-workflow-stack');
    await desktopForm.getByLabel('Specialist note', { exact: true }).fill(draft);
    await desktopForm.getByLabel(/I reviewed the claim evidence/).check();
    const submitReturn = desktopForm.getByRole('button', {
      name: 'Resolve and return to review', exact: true,
    }).and(page.locator('button:enabled'));
    await submitReturn.waitFor();
    const [returned] = await Promise.all([
      page.waitForResponse(r => r.url() === origin + '/api/local-runs' && r.request().method() === 'POST'),
      submitReturn.press('Enter'),
    ]);
    assert.ok(returned.ok(), 'Benefits return failed with status ' + returned.status());
    const handoff = returned.request().postDataJSON();
    assert.equal(handoff.id, id);
    assert.equal(handoff.operation, 'RETURN');
    const reviewed = await current();
    assert.equal(reviewed.owner, 'REVIEWER');
    assert.equal(reviewed.escalated, false);
    assert.equal(reviewed.updates.at(-1).note, draft);
    assert.equal(reviewed.payment, 'NONE');
    await decision.getByText(draft, {exact:true}).waitFor();
    await route.selectOption('PRICING');
    await store.importReference({ ...referenceTemplate, version: 'SYN-LAB-UNCHANGED' });
    await store.importReference({ ...referenceTemplate, version: 'SYN-LAB-CORRECTED',
      entries: referenceTemplate.entries.map(e => e.codeStart === 'ZERO' ? {...e, rateCents: 9500} : e) });
    await decision.getByRole('link', {name:'Test a corrected schedule'}).click();
    const picker = page.getByRole('combobox', {name:'Replay reference'});
    const replay = button('Replay with references');
    await picker.waitFor();
    assert.ok(await replay.isDisabled());
    await picker.fill('UNCHANGED');
    await page.getByRole('option', {name:'SYN-LAB-UNCHANGED'}).click();
    await page.getByText(/does not clear the pricing hold/).waitFor();
    assert.ok(await replay.isDisabled());
    await picker.fill('CORRECTED');
    await page.getByRole('option', {name:'SYN-LAB-CORRECTED'}).click();
    await page.getByText('ZERO · SYN-3 · $95.00').waitFor();
    assert.ok(await replay.isEnabled());
    await page.goBack();
    await route.selectOption('PRICING');
    await explain.fill('Check the contract for this service.');
    await confirm.check();
    await button('Send to Pricing').click();
    await page.getByLabel('Specialist note', {exact:true}).waitFor();
    const disputed = await current();
    assert.equal(disputed.owner, 'PRICING');
    assert.equal(disputed.payment, 'NONE');
    assert.equal(disputed.review.total, 0);
    assert.equal(await button('Investigate with AI').count(), 0);
    console.log('Zero-pay specialist note, protected manual draft, explicit Pricing return and hold verified.');
  }, store).finally(() => receipts.close());
  await verifyHandoffs(lab.db, store, batch);
}));

// Simulate an incomplete restore in the disposable drill database only.
async function verifyHandoffs(db, store, batch) {
  const current = async () => (await store.list(undefined, batch))[0].claims.find(c => c.scenario === 'unknown-provider');
  const initial = await current();
  const refer = { action: 'review_update', id: initial.id, operation: 'ESCALATE',
    version: initial.version, owner: 'BENEFITS', note: 'Verify provider.' };
  await store.command(refer, 'reviewer');
  const referred = await current();
  const transfer = { ...refer, version: referred.version, operation: 'ASSIGN',
    owner: 'PRICING', note: 'Check the service.' };
  const back = { ...transfer, operation: 'RETURN', owner: 'REVIEWER',
    confirmedReview: 'CLAIM_EVIDENCE', note: 'Provider still needs confirmation.' };
  const event = (await db.query('SELECT id,review_digest FROM audit_events WHERE entity_id=$1 AND review_revision=$2',
    [initial.id, referred.version])).rows[0];
  await db.query('ALTER TABLE audit_events DISABLE TRIGGER preserve_review_link');
  try {
    await db.query("UPDATE audit_events SET review_digest=repeat('0',64) WHERE id=$1", [event.id]);
    const inspection = {
      action: 'investigation_step', id: initial.id, version: referred.version, step: 'REVIEWED',
      reviewId: crypto.randomUUID(), evidence: {
        source: referred.submission.source.sha256, roster: referred.review.roster, schedule: referred.review.schedule,
      },
    };
    for (const command of [transfer, back, inspection, {...refer, operation:'NOTE', version:referred.version}])
      await assert.rejects(store.command(command,'benefits'), /INVALID_HISTORY/);
  } finally {
    await db.query('UPDATE audit_events SET review_digest=$2 WHERE id=$1',[event.id,event.review_digest]);
    await db.query('ALTER TABLE audit_events ENABLE TRIGGER preserve_review_link');
  }
  await db.query("UPDATE local_claims SET owner='PRICING' WHERE id=$1", [initial.id]);
  try {
    await assert.rejects(store.command(back,'pricing'), /INVALID_HISTORY/);
  } finally {
    await db.query("UPDATE local_claims SET owner='BENEFITS' WHERE id=$1", [initial.id]);
  }
  assert.deepEqual(await current(), referred);
  await store.command(transfer,'benefits');
  await assert.rejects(store.command(transfer,'benefits'), /ROLE_DENIED|STALE/);
  const moved = await current();
  assert.equal(moved.owner, 'PRICING');
  assert.equal(moved.version, referred.version + 1);
  await assert.rejects(store.command({...back,version:moved.version},'benefits'), /ROLE_DENIED/);
  await store.command({...back,version:moved.version},'pricing');
  const returned = await current();
  assert.deepEqual([returned.owner,returned.escalated,returned.claim,returned.payment,returned.remit],
    ['REVIEWER',false,'HELD','NONE','NONE']);
  assert.deepEqual(returned.updates.map(u => u.action), ['ESCALATE','ASSIGN','RETURN']);
}
