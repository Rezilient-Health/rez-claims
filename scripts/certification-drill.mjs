import assert from 'node:assert/strict';
import { certificationCases, ediKey } from '@rez-claims/contracts';
import { checkPhonePanel } from './phone-layout.mjs';

export async function checkCertification(page, panel, local, origin, headers, db) {
  const api = origin + '/api/edi-certification';
  const post = async (data) => (await page.request.post(api, { headers, data })).status();
  const click = (name) => panel.getByRole('button', { name, exact: true }).click();
  await click('Certification');
  const region = panel.getByRole('region', { name: 'Partner certification' });
  const [draft] = await local.ediVersions();
  const review = region.locator('.cert-preparation');
  await review.locator('summary').click();
  await review.getByText(/Payer ID/).waitFor();
  await review.getByText(/999 · 277CA/).waitFor();
  assert.equal(await review.getByText(/835 grouping/).count(), 0);
  const saved = (await local.overview()).settings.connections;
  await review.getByText('File via ' + saved.inbound.transport + ' · Reply via ' + saved.outbound.transport, {exact:true}).waitFor();
  await review.getByText(saved.inbound.path, {exact:true}).waitFor();
  await review.getByText('Reply · ' + saved.outbound.path, {exact:true}).waitFor();
  const scope = {
    key: ediKey(draft.profile),
    version: 1,
    settingsRevision: 0,
    confirmed: true,
    format: '837P',
    date: '2026-01-02',
  };
  const refs = ['contact', 'owner', 'enrollment', 'pair', 'criteria', 'guide'];
  const plan = { ...scope, action: 'prepare', base: 0 };
  for (const name of refs) {
    plan[name] = 'SYN-' + name.toUpperCase();
    await region.locator('[name=' + name + ']').fill(plan[name]);
  }
  await region.locator('[name=date]').fill(plan.date);
  await click('Record test plan');
  assert.equal((await local.certificationLog()).length, 0);
  await region.getByRole('checkbox').check();
  await click('Record test plan');
  await region.getByText(/Results and history/).waitFor();
  await checkPhonePanel(page, region);
  const original = page.viewportSize();
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 800 });
    if (process.env.CERT_SHOTS)
      await region.screenshot({ path: process.env.CERT_SHOTS + width + '.png' });
  }
  await page.setViewportSize(original);
  const test = {
    ...scope,
    action: 'test',
    base: 1,
    scenario: 'Acceptance',
    result: 'Pass',
    reference: 'SYN-A',
  };
  const response = { ...scope, action: 'response', result: 'Accepted', reference: 'SYN-WRITTEN' };
  assert.equal(await post({ ...test, confirmed: false }), 400);
  assert.equal(await post({ ...test, date: '2026-01-01' }), 400);
  assert.equal(await post({ ...test, base: 0, format: '835' }), 400);
  assert.deepEqual((await Promise.all([post(test), post(test)])).sort(), [200, 409]);
  assert.equal(await post({ ...response, base: 2 }), 400);
  for (const [i, scenario] of certificationCases.entries()) {
    if (i === 0) continue;
    assert.equal(
      await post({
        ...test,
        base: i + 1,
        scenario,
        reference: 'SYN-' + i,
        result: i === 6 ? 'Fail' : 'Pass',
      }),
      200,
    );
  }
  assert.equal(await post({ ...response, base: 8 }), 400);
  assert.equal(await post({ ...test, base: 8, scenario: 'Replay', reference: 'SYN-RETRY' }), 200);
  assert.equal(await post({ ...response, base: 9 }), 200);
  assert.equal(await post({ ...response, base: 10, reference: 'SYN-OTHER' }), 400);
  await page.reload();
  await click('Review template');
  await click('Certification');
  await region.getByText(/Written test response · Accepted/).waitFor();
  assert.equal(await region.locator('form').count(), 0);
  assert.ok(await region.locator('.cert-directions [aria-pressed=true] small').evaluate(el =>
    getComputedStyle(el).color === getComputedStyle(el.parentElement).color));
  await region.getByText('Test owner · SYN-OWNER · Agreed date · 2026-01-02', {exact:true}).waitFor();
  const reply = region.locator('.cert-reply');
  await reply.getByText(/SYN-WRITTEN/).waitFor();
  await reply.getByText(/Configuration still needs review/).waitFor();
  const cases = region.locator('.cert-case');
  await region.getByText(/Results and history/).click();
  assert.equal(await cases.count(), 7);
  const replay = cases.filter({hasText:'Replay'});
  assert.match(await replay.innerText(), /SYN-RETRY/);
  assert.doesNotMatch(await replay.innerText(), /SYN-6/);
  for (const width of [320, 1440]) {
    await page.setViewportSize({width, height:840});
    assert.ok(await region.evaluate(el => el.scrollWidth <= el.clientWidth));
    if (process.env.CERT_SHOTS)
      await region.screenshot({path:process.env.CERT_SHOTS+'results-'+width+'.png'});
  }
  await page.setViewportSize(original);
  await region.getByText(/Results and history/).click();
  await click('Start a retest');
  await region.getByText(/moves the accepted response to history/).waitFor();
  const scenario = region.locator('[name=scenario]');
  assert.equal(await scenario.inputValue(), '');
  assert.equal(await scenario.evaluate(el => el.validity.valueMissing), true);
  await click('Cancel retest');
  assert.equal((await local.certificationLog()).length, 10);
  await review.locator('summary').click();
  await review.getByText(/Payer ID/).waitFor();
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 840 });
    await checkPhonePanel(page,region);
    if (process.env.CERT_SHOTS)
      await region.screenshot({path:process.env.CERT_SHOTS+'ready-'+width+'.png'});
  }
  await page.setViewportSize(original);
  for (const [format, direction] of [
    ['835', 'Outbound'],
    ['837I', 'Inbound'],
  ]) {
    await click(format + ' · ' + direction);
    await region.getByText(/0 of 7 passed/).waitFor();
    if (format === '835') {
      await review.locator('summary').click();
      await review.getByText(/835 grouping/).waitFor();
      await review.getByText('File via ' + saved.remit.transport + ' · Reply via ' + saved.response.transport, {exact:true}).waitFor();
      await review.getByText(saved.remit.path, {exact:true}).waitFor();
      await review.getByText('Reply · ' + saved.response.path, {exact:true}).waitFor();
      assert.equal(await review.getByText(/277CA/).count(), 0);
    }
    assert.equal(await post({ ...plan, format }), 200);
  }
  assert.equal((await local.certificationLog()).length, 12);
  const outbound = {...test, format:'835', reference:'SYN-OUT'};
  assert.equal(await post(outbound),200);
  assert.equal(await post({...response, format:'835', result:'Declined', base:2, reference:'SYN-DECLINE'}),200);
  assert.equal(await post({...outbound, base:3}),400);
  await page.reload();
  await click('Review template');
  await click('Certification');
  await click('835 · Outbound');
  await region.getByText(/Declined. Review the reply/).waitFor();
  await region.getByText(/1 of 7 passed/).waitFor();
  await reply.getByText(/SYN-DECLINE/).waitFor();
  assert.equal(await reply.getByText(/SYN-WRITTEN/).count(), 0);
  const labels = region.locator('.cert-directions small');
  assert.deepEqual(await labels.allTextContents(), ['Reply accepted', '0 / 7 passed', 'Reply declined']);
  assert.equal(await scenario.inputValue(), '');
  await scenario.selectOption('Replay');
  await region.locator('[name=result]').selectOption('Pass');
  await region.locator('[name=reference]').fill('SYN-REPLAY');
  await region.locator('[name=date]').fill(plan.date);
  await region.getByRole('checkbox').check();
  await scenario.selectOption('Correction');
  for (const field of ['result', 'reference', 'date'])
    assert.equal(await region.locator('[name=' + field + ']').inputValue(), '', field);
  await region.getByText(/Link the corrected 835/).waitFor();
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    if (process.env.CERT_SHOTS)
      await region.screenshot({ path: process.env.CERT_SHOTS + 'case-' + width + '.png' });
  }
  await page.setViewportSize(original);
  assert.equal(await region.getByRole('checkbox').isChecked(), false);
  assert.equal(await post({...outbound, base:3, reference:'SYN-OUT-RETEST'}),200);
  assert.equal(await post({...response, format:'835', base:4, reference:'SYN-OUT-REPLY'}),400);
  await assert.rejects(db.query('DELETE FROM edi_certification'), /append only/);
  const settings = (await local.overview()).settings;
  await local.operate({ action: 'configure', version: 0, settings });
  assert.equal(await post({ ...test, base: 10, reference: 'SYN-STALE' }), 409);
  assert.equal(await post({ ...test, base: 10, reference: 'SYN-NEW', settingsRevision: 1 }), 409);
  await page.reload();
  await click('Review template');
  await click('Certification');
  await region.getByText(/Settings changed/).waitFor();
  assert.equal(await cases.count(), 0);
  assert.equal(await reply.count(), 0);
  assert.deepEqual(await labels.allTextContents(), Array(3).fill('New plan needed'));
  await region.getByText(/0 of 7 passed/).waitFor();
  await region.getByText(/Results and history/).click();
  await region.getByText('SYN-WRITTEN', { exact: true }).waitFor();
  await region.getByText(/Results and history/).click();
  await checkPhonePanel(page, region);
  if (process.env.CERT_SHOTS)
    await region.screenshot({ path: process.env.CERT_SHOTS + 'stale.png' });
  assert.equal(await post({ ...plan, base: 10, settingsRevision: 1 }), 200);
  assert.equal(await post({ ...test, base: 11, reference: 'SYN-NEW', settingsRevision: 1 }), 200);
  assert.equal(
    await post({ ...response, base: 12, reference: 'SYN-NEW-REPLY', settingsRevision: 1 }),
    400,
  );
  await click('Responses');
  return async () => assert.equal(await post({ ...plan, base: 12, settingsRevision: 1 }), 409);
}
