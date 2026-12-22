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
  for (const [format, direction] of [
    ['835', 'Outbound'],
    ['837I', 'Inbound'],
  ]) {
    await click(format + ' · ' + direction);
    await region.getByText(/0 of 7 passed/).waitFor();
    assert.equal(await post({ ...plan, format }), 200);
  }
  assert.equal((await local.certificationLog()).length, 12);
  await assert.rejects(db.query('DELETE FROM edi_certification'), /append only/);
  const settings = (await local.overview()).settings;
  await local.operate({ action: 'configure', version: 0, settings });
  assert.equal(await post({ ...test, base: 10, reference: 'SYN-STALE' }), 409);
  assert.equal(await post({ ...test, base: 10, reference: 'SYN-NEW', settingsRevision: 1 }), 409);
  await page.reload();
  await click('Review template');
  await click('Certification');
  await region.getByText(/Settings changed/).waitFor();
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
