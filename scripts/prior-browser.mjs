import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { priorNotes } from '@rez-claims/contracts';
import { operatorLab } from './operator-lab.mjs';
import { checkPhonePanel } from './phone-layout.mjs';

export async function verifyPriorClaims(store, db) {
  const root = 'http://127.0.0.1:' + process.env.CLAIMS_DRILL_PORT;
  const start = async () => {
    const id = randomUUID();
    await store.command({ action: 'start', id, trigger: 'SETTLEMENT' });
    for (let i = 0; i < 120; i++) {
      const [run] = await store.list(undefined, id);
      if (run.ready && run.claims.every((c) => c.documents.every((d) => d.sent))) return run;
      await delay(250);
    }
    throw Error('Run did not finish');
  };
  const first = await start();
  const last = await start();
  const zero = (run) => run.claims.find((c) => c.scenario === 'zero-pay');
  const earlier = zero(first);
  const current = zero(last);
  const possible = last.claims.find((c) => c.scenario === 'possible-duplicate');
  const request = { id: current.id, search: earlier.id };
  const action = {
    action: 'review_update', operation: 'ASSIGN', owner: 'REVIEWER',
    id: current.id, version: current.version, note: priorNotes.UNCERTAIN,
    prior: { id: earlier.id, version: earlier.version, finding: 'UNCERTAIN' },
  };
  const api = await operatorLab(store);
  try {
    const reviewer = await api.issue('reviewer');
    const finance = await api.issue('finance');
    assert.equal((await api.request(finance.jwt, request, 'prior-claims')).status, 403);
    assert.equal((await api.request(finance.jwt, action)).status, 403);
    const result = await api.request(reviewer.jwt, request, 'prior-claims');
    assert.equal(result.status, 200);
    assert.deepEqual((await result.json()).candidates.map((c) => c.id), [earlier.id]);
    for (const prior of [{ ...action.prior, version: earlier.version + 1 },
      { ...action.prior, id: current.id }, { ...action.prior, id: possible.id }])
      assert.equal((await api.request(reviewer.jwt, { ...action, prior })).status, 409);
    const match = await store.priorClaims({ id: possible.id, search: possible.duplicateOf });
    assert.equal(match.candidates[0].id, possible.duplicateOf);
    assert.equal((await store.priorClaims({ id: earlier.id, search: current.id })).candidates.length, 0);
    const original = await db.query('SELECT canonical FROM local_claims WHERE id=$1', [earlier.id]);
    await db.query("UPDATE local_claims SET canonical=jsonb_set(canonical,'{billingNpi}', 'null') WHERE id=$1", [earlier.id]);
    try {
      assert.equal((await api.request(reviewer.jwt, request, 'prior-claims')).status, 409);
      assert.equal((await api.request(reviewer.jwt, action)).status, 409);
    } finally {
      await db.query('UPDATE local_claims SET canonical=$2 WHERE id=$1', [earlier.id, original.rows[0].canonical]);
    }
  } finally {
    api.close();
  }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(9000);
    await page.goto(root + '/operations?tab=Exceptions&claim=' + current.id);
    const history = page.locator('.exception-case summary').filter({ hasText: 'History' }).first();
    await history.click();
    const open = page.getByRole('button', { name: 'Compare prior claims' });
    await open.click();
    await page.getByLabel('Claim ID or 837 reference').fill(earlier.submission.claimReference);
    const list = page.getByRole('combobox', { name: 'Earlier submission' });
    await list.selectOption(earlier.id + '/' + earlier.version);
    const confirm = page.getByRole('button', { name: 'Confirm comparison' });
    assert.ok(await confirm.isDisabled());
    await page.getByLabel('Reviewer finding').selectOption('UNCERTAIN');
    await checkPhonePanel(page, page.locator('.prior-search'));
    await confirm.click();
    const saved = page.getByText('Saved comparison · ' + earlier.id.slice(0, 8));
    await saved.waitFor();
    await page.reload();
    await history.click();
    await saved.click();
    await page.getByText(earlier.submission.claimReference, { exact: true }).waitFor();
    await open.click();
    await page.getByLabel('Claim ID or 837 reference').fill(earlier.id);
    await page.getByText('No matching earlier claims left to compare.').waitFor();
    const after = zero((await store.list(undefined, last.id))[0]);
    assert.equal(after.updates.at(-1).comparison.prior.id, earlier.id);
    assert.equal(after.claim, 'HELD');
    assert.equal(after.payment, 'NONE');
    assert.equal(after.remit, 'NONE');
    assert.deepEqual(zero((await store.list(undefined, first.id))[0]), earlier);
    await assert.rejects(store.command({ ...action, version: after.version, operation: 'NOTE' }), /STALE/);
    await page.goto(root + '/runs?batch=' + last.id + '&claim=' + possible.id);
    await page.locator('[data-evidence="identity"] > summary').click();
    await open.click();
    const original = last.claims.find((item) => item.id === possible.duplicateOf);
    await list.selectOption(original.id + '/' + original.version);
    await page.getByLabel('Reviewer finding').selectOption('RELATED');
    await checkPhonePanel(page, page.locator('.prior-search'));
    await confirm.click();
    await page.getByText(/Saved comparisons · 1/).waitFor();
    const held = (await store.list(undefined, last.id))[0].claims.find((item) => item.id === possible.id);
    assert.equal(held.duplicateOf, original.id);
    assert.equal(held.claim, 'HELD');
    assert.equal(held.updates.at(-1).comparison.finding, 'RELATED');
    const previous = first.claims.find((c) => c.scenario === 'possible-duplicate');
    await store.command({ action: 'resolve', id: previous.id, version: previous.version }, 'reviewer');
    await store.command({ action: 'approve', id: previous.id, version: previous.version + 1 }, 'reviewer');
    await assert.rejects(store.priorClaims({ id: previous.id, search: '' }), /STALE/);
    const prior = (await store.priorClaims({ id: held.id, search: previous.id })).candidates[0];
    assert.equal(prior.state, 'APPROVED');
    const signed = await operatorLab(store);
    try {
      const reviewer = await signed.issue('reviewer');
      const note = { ...action, id: held.id, operation: 'NOTE', version: held.version,
        prior: { ...action.prior, id: previous.id, version: prior.version } };
      const replies = await Promise.all([signed.request(reviewer.jwt, note), signed.request(reviewer.jwt, note)]);
      assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
      assert.equal((await db.query(`SELECT count(*)::int n FROM audit_events WHERE entity_id=$1
          AND action='REVIEW_NOTE' AND employee_id=$2 AND employee_role='reviewer'`,
        [held.id, reviewer.employeeId])).rows[0].n, 1);
      assert.equal((await store.priorClaims({ id: held.id, search: previous.id })).candidates.length, 0);
    } finally {
      signed.close();
    }
    console.log('Prior claim search, role checks, stale and damaged evidence, mobile confirmation and retained history passed.');
  } finally {
    await browser.close();
  }
}
