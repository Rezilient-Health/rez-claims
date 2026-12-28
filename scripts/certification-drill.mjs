import assert from 'node:assert/strict';
import { certificationCases, certificationStream, certificationFollowUp, ediKey } from '@rez-claims/contracts';
import { checkPhonePanel } from './phone-layout.mjs';

export async function checkCertification(page, panel, local, origin, headers, db) {
  const api = origin + '/api/edi-certification';
  const post = async (data) => (await page.request.post(api, { headers, data })).status();
  const click = (name) => panel.getByRole('button', { name, exact: true }).click();
  await click('Certification');
  const region = panel.getByRole('region', { name: 'Partner certification' });
  const [draft] = await local.ediVersions();
  const compare = region.getByText('Compare test plans', {exact:true});
  const matrix = region.locator('.cert-matrix');
  const card = format => matrix.getByRole('article', {name:format+' test plan'});
  await compare.click();
  await matrix.waitFor();
  assert.equal(await matrix.getByText('Plan needed', {exact:true}).count(), 3);
  await compare.click();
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
  for (const name of refs) assert.equal(await post({ ...test, reference: plan[name] }), 400);
  assert.equal(await post({ ...test, confirmed: false }), 400);
  assert.equal(await post({ ...test, date: '2026-01-01' }), 400);
  assert.equal(await post({ ...test, base: 0, format: '835' }), 400);
  assert.deepEqual((await Promise.all([post(test), post(test)])).sort(), [200, 409]);
  assert.equal(await post({ ...response, base: 2 }), 400);
  for (const [i, scenario] of certificationCases.entries()) {
    if (i === 0) continue;
    if (scenario === 'Correction') {
      const data = { ...test, scenario, base: i + 1, reference: 'SYN-' + i };
      assert.equal(await post(data), 400);
      assert.equal(await post({ ...data, original: 'SYN-A1', corrected: 'SYN-A1' }), 400);
      await page.reload();
      await click('Review template');
      await click('Certification');
      await region.locator('[name=original]').waitFor();
      await region.locator('[name=result]').selectOption('Pass');
      await region.locator('[name=reference]').fill(data.reference);
      await region.locator('[name=date]').fill(plan.date);
      await region.getByRole('checkbox').check();
      await click('Record test result');
      await region.getByText(/Enter separate IDs/).waitFor();
      await region.getByLabel('Original claim ID').fill('SYN-CLAIM-A');
      assert.equal(await region.getByRole('checkbox').isChecked(), false);
      await region.getByLabel('Corrected claim ID').fill('SYN-CLAIM-B');
      for (const width of [320, 1440]) {
        await page.setViewportSize({width, height:840});
        assert.ok(await region.evaluate(el => el.scrollWidth <= el.clientWidth));
        if (process.env.CERT_SHOTS)
          await region.locator('form').screenshot({path:process.env.CERT_SHOTS+'correction-'+width+'.png'});
      }
      await page.setViewportSize(original);
      await region.getByRole('checkbox').check();
      await click('Record test result');
      await region.locator('[name=original]').waitFor({state:'detached'});
      assert.equal((await local.certificationLog()).at(-1).entry.corrected, 'SYN-CLAIM-B');
      continue;
    }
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
  assert.equal(await post({ ...plan, base: 8, pair: test.reference }), 400);
  assert.equal(await post({ ...test, base: 8, scenario: 'Correction', original: test.reference,
    corrected: 'SYN-CLAIM-C', reference: 'SYN-FRESH' }), 400);
  assert.equal(await post({ ...test, base: 8, scenario: 'Replay', reference: 'SYN-RETRY' }), 200);
  for (const reference of [plan.criteria, 'SYN-CLAIM-A', 'SYN-CLAIM-B'])
    assert.equal(await post({ ...response, base: 9, reference }), 400);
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
  assert.match(await cases.filter({hasText:'Correction'}).innerText(), /SYN-CLAIM-A.*SYN-CLAIM-B/s);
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
  await scenario.selectOption('Replay');
  await region.locator('[name=result]').selectOption('Pass');
  await region.locator('[name=reference]').fill(plan.guide);
  await region.locator('[name=date]').fill(plan.date);
  await region.getByRole('checkbox').check();
  await click('Record test result');
  await region.getByText(/This ID identifies a plan source/).waitFor();
  for (const width of [320, 1440]) {
    await page.setViewportSize({width, height:840});
    assert.ok(await region.evaluate(el => el.scrollWidth <= el.clientWidth));
    if (process.env.CERT_SHOTS)
      await region.locator('form').screenshot({path:process.env.CERT_SHOTS+'source-conflict-'+width+'.png'});
  }
  await page.setViewportSize(original);
  await region.locator('[name=reference]').fill('SYN-WRITTEN');
  assert.equal(await region.getByRole('checkbox').isChecked(), false);
  await region.locator('[name=date]').fill(plan.date);
  await region.getByRole('checkbox').check();
  await click('Record test result');
  await region.getByText(/This evidence ID was already recorded/).waitFor();
  await checkPhonePanel(page, region);
  if (process.env.CERT_SHOTS) {
    for (const width of [320, 1440]) {
      await page.setViewportSize({width, height:840});
      await region.locator('form').screenshot({path:process.env.CERT_SHOTS+'reuse-'+width+'.png'});
    }
    await page.setViewportSize(original);
  }
  await region.locator('[name=reference]').fill('SYN-NEW-PROOF');
  assert.equal(await region.getByText(/This evidence ID was already recorded/).count(), 0);
  assert.equal(await region.getByRole('checkbox').isChecked(), false);
  assert.equal(await scenario.inputValue(), 'Replay');
  assert.equal(await region.locator('[name=result]').inputValue(), 'Pass');
  assert.equal(await region.locator('[name=date]').inputValue(), plan.date);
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
    assert.equal(await post({ ...plan, format, owner:'SYN-OWNER-'+format,
      date: format === '837I' ? '2099-01-02' : plan.date }), 200);
  }
  assert.equal((await local.certificationLog()).length, 12);
  const outbound = {...test, format:'835', reference:'SYN-OUT'};
  // An inbound result or written reply cannot certify an outbound test.
  for (const reference of ['SYN-A', 'SYN-WRITTEN'])
    assert.equal(await post({ ...outbound, reference }), 400);
  assert.equal(await post(outbound),200);
  assert.equal(await post({...response, format:'835', result:'Declined', base:2}),400);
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
  await compare.click();
  await card('837P').getByText(/SYN-WRITTEN/).waitFor();
  await card('837I').getByText(/Wait for the agreed test date/).waitFor();
  await card('835').getByText(/SYN-DECLINE/).waitFor();
  await card('835').getByText('SYN-OWNER-835', {exact:true}).waitFor();
  assert.equal(await card('837I').getByText(/SYN-WRITTEN|SYN-DECLINE/).count(), 0);
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({width, height:850});
    assert.ok(await matrix.evaluate(el => el.scrollWidth <= el.clientWidth));
    if (process.env.CERT_SHOTS)
      await matrix.screenshot({path:process.env.CERT_SHOTS+'matrix-'+width+'.png'});
  }
  await page.setViewportSize(original);
  await compare.click();
  await matrix.waitFor({state:'detached'});
  await click('837I · Inbound');
  await region.getByText(/Evidence opens on 2099-01-02/).waitFor();
  assert.equal(await region.locator('[name=result]').count(), 0);
  assert.equal(await post({...test, format:'837I', reference:'SYN-EARLY'}), 400);
  await region.getByLabel('Record type').selectOption('prepare');
  await region.locator('[name=owner]').waitFor();
  await click('835 · Outbound');
  await scenario.selectOption('Correction');
  await region.getByLabel('Original trace ID').fill('SYN-TRACE-A');
  await region.getByLabel('Corrected trace ID').fill('SYN-TRACE-B');
  await scenario.selectOption('Replay');
  assert.equal(await region.locator('[name=corrected]').count(), 0);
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
  await compare.click();
  await matrix.waitFor();
  assert.equal(await matrix.getByText(/Replace the plan/).count(), 3);
  assert.doesNotMatch(await matrix.innerText(), /SYN-WRITTEN|SYN-DECLINE|SYN-OWNER/);
  await compare.click();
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
  // Exercise each direction independently after the settings change. The
  // original professional stream already has a new plan and acceptance test.
  const snapshot = async format => certificationStream(await local.certificationLog(), draft, format, 1);
  for (const format of ['837P', '837I', '835']) {
    const current = { format, settingsRevision: 1 };
    let base = (await snapshot(format)).log.length;
    const save = async (entry, status = 200) => {
      assert.equal(await post({ ...entry, ...current, base }), status, format + ' ' + entry.action);
      if (status === 200) base++;
    };
    if (format !== '837P') await save(plan);
    const ref = 'SYN-' + format + '-';
    for (const [index, name] of certificationCases.entries()) {
      if (!index && format === '837P') continue;
      const data = { ...test, scenario: name, reference: ref + index };
      if (name === 'Correction') {
        await save(data, 400);
        await save({ ...data, result: 'Fail', reference: ref + 'NO-CORRECTION' });
        assert.equal((await snapshot(format)).nextCase, 'Correction');
        await save({ ...data, original: ref + 'ORIGINAL', corrected: ref + 'CORRECTED' });
      } else await save(data);
    }
    const completed = await snapshot(format);
    assert.equal(completed.state.passed, 7);
    assert.match(certificationFollowUp(completed, plan.date), /Obtain the written response/);
    const signed = { ...response, reference: ref + 'REPLY' };
    await save({ ...signed, confirmed: false }, 400);
    await save(signed);
    assert.equal((await snapshot(format)).state.response, 'Accepted');
    await save({ ...test, scenario: 'Pickup', result: 'Fail', reference: ref + 'FAIL' });
    const reopened = await snapshot(format);
    assert.equal(reopened.state.response, '');
    assert.equal(reopened.nextCase, 'Pickup');
    assert.equal(reopened.state.passed, 6);
    await save({ ...signed, reference: ref + 'EARLY' }, 400);
    await save({ ...test, scenario: 'Pickup', reference: ref + 'RETEST' });
    await save(signed, 400);
    await save({ ...signed, reference: ref + 'FINAL' });
    assert.equal((await snapshot(format)).log.length, base);
  }
  for (const format of ['837P', '837I', '835']) {
    const final = await snapshot(format);
    assert.equal(final.last.reference, 'SYN-' + format + '-FINAL');
    assert.equal(final.state.response, 'Accepted');
    assert.equal(final.state.evidence.get('Correction').original, 'SYN-' + format + '-ORIGINAL');
    assert.equal(final.state.evidence.get('Correction').corrected, 'SYN-' + format + '-CORRECTED');
    assert.equal(final.state.evidence.get('Pickup').reference, 'SYN-' + format + '-RETEST');
  }
  // Restore two pre-pair records without using the new-write API. The earlier
  // acceptance must remain readable but cannot stand in for the missing IDs.
  const base = (await snapshot('837P')).log.length;
  const correction = { ...test, base, scenario: 'Correction', settingsRevision: 1,
    reference: 'SYN-OLD-CORRECTION' };
  for (const record of [correction, { ...response, base: base + 1, settingsRevision: 1,
      reference: 'SYN-OLD-REPLY' }]) {
    await db.query(`WITH old AS (
      INSERT INTO edi_certification(profile_key,version,format,sequence,entry)
      VALUES ($1,$2,$3,$4,$5) RETURNING id,entry)
      INSERT INTO audit_events(entity,entity_id,actor,action)
      SELECT 'edi_certification',id,'sandbox','CERTIFICATION_' || upper(entry->>'action') FROM old`,
      [record.key, record.version, record.format, record.base, JSON.stringify(record)]);
  }
  const legacy = await snapshot('837P');
  assert.equal(legacy.state.passed, 6);
  assert.equal(legacy.state.response, '');
  assert.equal(legacy.log.at(-1).entry.reference, 'SYN-OLD-REPLY');
  assert.equal((await snapshot('835')).state.response, 'Accepted');
  await page.reload();
  await click('Review template');
  await click('Certification');
  await region.getByText(/Retest Correction with both/).waitFor();
  assert.equal(await scenario.inputValue(), 'Correction');
  await region.getByLabel('Original claim ID').fill('SYN-FIRST');
  await region.getByLabel('Corrected claim ID').fill('SYN-SECOND');
  await region.locator('[name=result]').selectOption('Pass');
  await region.locator('[name=reference]').fill('SYN-PAIRED-RETEST');
  await region.locator('[name=date]').fill(plan.date);
  await region.getByRole('checkbox').check();
  await click('Record test result');
  await region.getByText('Written response pending.', {exact:true}).waitFor();
  const finalBase = (await snapshot('837P')).log.length;
  assert.equal(finalBase, base + 3);
  await click('Responses');
  return async () => assert.equal(await post({ ...plan, base: finalBase, settingsRevision: 1 }), 409);
}
