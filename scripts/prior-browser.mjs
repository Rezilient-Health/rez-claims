import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { investigationDraft, priorNotes } from '@rez-claims/contracts';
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
  async function withWrongSize(row, test) {
    const adjust = delta => db.query('UPDATE inbound_files SET size=size+$2 WHERE receipt_id=$1', [row.receipt, delta]);
    await adjust(1);
    try { await test(); } finally { await adjust(-1); }
  }
  async function withWrongAck(row, test) {
    const { rows: [doc] } = await db.query(
      "SELECT id,sha256 FROM local_documents WHERE claim_id=$1 AND kind='277CA'", [row.id]);
    const change = digest => db.query('UPDATE local_documents SET sha256=$2 WHERE id=$1', [doc.id, digest]);
    await change('a'.repeat(64));
    try { await test(); } finally { await change(doc.sha256); }
  }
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
    for (const row of [earlier, current]) {
      await withWrongAck(row, async () => {
        assert.equal((await api.request(reviewer.jwt, request, 'prior-claims')).status, 409);
        assert.equal((await api.request(reviewer.jwt, action)).status, 409);
      });
      await withWrongSize(row, async () => {
        assert.equal((await api.request(reviewer.jwt, request, 'prior-claims')).status, 409);
        assert.equal((await api.request(reviewer.jwt, action)).status, 409);
      });
    }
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
    const comparisonEvents = async (search) =>
      (await store.audit({ search })).rows.filter((e) => e.comparisonStatus);
    const [event] = await comparisonEvents(current.id);
    assert.equal(event.comparisonStatus, 'VERIFIED');
    assert.deepEqual(await comparisonEvents(earlier.id), [event]);
    assert.equal(event.comparison.finding, 'UNCERTAIN');
    await page.goto(root + '/operations?tab=Audit&claim=' + earlier.id);
    const audit = page.locator('.audit-history');
    await audit.getByText('Reviewer comparison · ' + earlier.id.slice(0, 8)).click();
    await audit.getByText(/Reviewer finding · More evidence needed/).waitFor();
    await checkPhonePanel(page, audit);
    const investigation = page.getByRole('dialog', { name: 'AI investigation' });
    const inspect = async () => {
      await page.locator('.ai-launch').click();
      await investigation.getByRole('button', { name: 'Show evidence' }).click();
    };
    const zeroUrl = root + '/runs?batch=' + last.id + '&claim=' + current.id;
    await page.goto(zeroUrl);
    await inspect();
    await investigation.getByText(/cannot establish a zero-payment rule/).waitFor();
    await investigation.getByText('Saved comparison · ' + earlier.id.slice(0, 8)).click();
    await investigation.getByText(/provider matches/).waitFor();
    const assisted = {
      reviewId: randomUUID(),
      action: 'review_update', id: after.id, version: after.version,
      ...investigationDraft(after.reasons, false, after.owner),
      investigation: {
        source: after.submission.source.sha256, roster: after.review.roster, schedule: after.review.schedule,
      },
    };
    const verifyRouting = async (disputed) => {
      const ids = disputed ? [current.id] : [];
      const work = await store.worklist({ kind: 'COMPARISON_UNVERIFIED', hours: '0', page: '0' });
      assert.equal(work.total, ids.length);
      assert.deepEqual(work.items.map((item) => item.claim), ids);
      const alerts = async (team, batch) => (await store.alerts({ team, batch })).rows
        .filter((a) => a.kind === 'Comparison unverified').map((a) => a.claim);
      assert.deepEqual(await alerts('Operations', last.id), ids);
      assert.deepEqual(await alerts('Operations', first.id), []);
      assert.deepEqual(await alerts('Finance', last.id), []);
      const rows = (await store.overview()).rows;
      assert.deepEqual(rows.filter((r) => r.comparisonIssue).map((r) => r.id), ids);
      assert.equal(!!zero((await store.list(undefined, last.id))[0]).comparisonIssue, disputed);
    };
    await verifyRouting(false);
    const blocked = async (expected) => {
      await verifyRouting(true);
      const update = zero((await store.list(undefined, last.id))[0]).updates.at(-1);
      assert.equal(update.comparisonStatus, 'UNVERIFIED');
      assert.equal(update.comparison, null);
      const [broken] = await comparisonEvents(earlier.id);
      assert.equal(broken.comparisonStatus, 'UNVERIFIED');
      assert.equal(broken.comparison, undefined);
      await assert.rejects(store.command(assisted, 'reviewer'), { message: expected });
      const unchanged = zero((await store.list(undefined, last.id))[0]);
      assert.equal(unchanged.version, after.version);
      assert.equal(unchanged.updates.length, after.updates.length);
    };
    for (const row of [earlier, current]) {
      await withWrongAck(row, () => blocked('INVALID_REVIEW_UPDATE'));
      await verifyRouting(false);
    }
    await assert.rejects(db.query('DELETE FROM local_comparison_audit WHERE event_id=$1', [event.id]),
      /immutable/);
    await db.query("UPDATE audit_events SET actor='unexpected' WHERE id=$1", [event.id]);
    await blocked('INVALID_HISTORY');
    const followUp = await browser.newPage();
    await followUp.goto(root + '/operations?tab=Exceptions&team=Operations&claim=' + current.id);
    await followUp.getByRole('link', { name: 'Check comparison history' }).click();
    await followUp.locator('.audit-history').getByText(/Comparison unverified/).first().waitFor();
    await followUp.close();
    await page.reload();
    await inspect();
    await investigation.getByText(/Comparison unverified/).waitFor();
    assert.equal(await investigation.getByRole('button', { name: 'Approve suggestion' }).count(), 0);
    await db.query('UPDATE audit_events SET actor=$2 WHERE id=$1', [event.id, event.actor]);
    await db.query("UPDATE local_review_actions SET comparison=NULL WHERE claim_id=$1", [current.id]);
    await blocked('INVALID_HISTORY');
    assert.equal((await store.priorClaims(request)).candidates.length, 0);
    await db.query('UPDATE local_review_actions SET comparison=$2 WHERE claim_id=$1',
      [current.id, event.comparison]);
    await db.query("UPDATE local_claims SET canonical=jsonb_set(canonical,'{billingNpi}', 'null') WHERE id=$1",
      [earlier.id]);
    await blocked('INVALID_REVIEW_UPDATE');
    const damaged = (await store.overview(true)).rows.find((r) => r.id === earlier.id);
    assert.equal(damaged.submissionIssue, true);
    assert.ok(damaged.referenceIssues.includes('SUBMISSION_MISMATCH'));
    assert.equal(damaged.member, '');
    const isolated = zero((await store.list(undefined, first.id, true))[0]);
    assert.equal(isolated.submissionIssue, true);
    assert.equal(isolated.submission, null);
    assert.equal(isolated.personId, null);
    const queue = await browser.newPage();
    for (const [team, id, title] of [
      ['admin', earlier.id, 'Operations · Verify original 837'],
      ['admin', current.id, 'Verify prior comparison'],
      ['reviewer', current.id, 'Verify prior comparison'],
    ]) {
      await queue.goto(root + '/?team=' + team + '&search=' + id);
      await queue.locator('tbody').getByText(title, { exact: false }).first().waitFor();
    }
    await queue.close();
    await db.query("UPDATE local_claims SET canonical=jsonb_set(canonical,'{billingNpi}',to_jsonb($2::text)) WHERE id=$1",
      [earlier.id, event.comparison.prior.provider]);
    assert.deepEqual(await comparisonEvents(current.id), [event]);
    await verifyRouting(false);
    await store.command({ action: 'investigation_step', id: after.id, version: after.version,
      reviewId: assisted.reviewId, step: 'REVIEWED', evidence: assisted.investigation }, 'reviewer');
    await store.command(assisted, 'reviewer');
    assert.equal(zero((await store.list(undefined, last.id))[0]).escalated, true);
    await page.goto(root + '/runs?batch=' + last.id + '&claim=' + possible.id);
    await page.locator('[data-evidence="identity"] > summary').click();
    const original = last.claims.find((item) => item.id === possible.duplicateOf);
    const beforeSearch = page.viewportSize();
    const unrelated = first.claims.find(c => c.scenario === 'professional');
    await withWrongAck(unrelated, async () => {
      await open.click();
      await page.getByText(/Some submissions need intake verification/).waitFor();
      assert.equal(await list.locator('option[value^="' + unrelated.id + '/"]').count(), 0);
      assert.equal(await list.locator('option[value^="' + original.id + '/"]').count(), 1);
      for (const width of [1440, 320]) {
        await page.setViewportSize({ width, height: 900 });
        const panel = page.locator('.prior-search');
        assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        if (process.env.PRIOR_SHOTS) await panel.screenshot({ path: process.env.PRIOR_SHOTS + width + '.png' });
      }
    });
    await page.setViewportSize(beforeSearch);
    await list.selectOption(original.id + '/' + original.version);
    await page.getByLabel('Reviewer finding').selectOption('RELATED');
    await checkPhonePanel(page, page.locator('.prior-search'));
    await confirm.click();
    await page.getByText(/Saved comparisons · 1/).waitFor();
    const held = (await store.list(undefined, last.id))[0].claims.find((item) => item.id === possible.id);
    assert.equal(held.duplicateOf, original.id);
    assert.equal(held.claim, 'HELD');
    assert.equal(held.updates.at(-1).comparison.finding, 'RELATED');
    await inspect();
    await investigation.getByText(/reviewer flagged a possible repeat/).first().waitFor();
    await store.command({ action: 'approve', id: original.id, version: original.version }, 'reviewer');
    const [historyEvent] = await comparisonEvents(original.id);
    assert.equal(historyEvent.comparisonStatus, 'HISTORICAL');
    for (const row of [held, original]) {
      for (const damage of [withWrongAck, withWrongSize]) await damage(row, async () => {
        const [damaged] = await comparisonEvents(original.id);
        assert.equal(damaged.comparisonStatus, 'UNVERIFIED');
        assert.equal(damaged.comparison, undefined);
      });
      assert.deepEqual(await comparisonEvents(original.id), [historyEvent]);
    }
    await verifyRouting(false);
    assert.equal(historyEvent.comparison.prior.state, 'REVIEW');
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
      const [signedEvent] = await comparisonEvents(previous.id);
      assert.equal(signedEvent.employee_id, reviewer.employeeId);
      assert.equal(signedEvent.comparisonStatus, 'VERIFIED');
      await db.query('UPDATE audit_events SET employee_id=$2 WHERE id=$1', [signedEvent.id, randomUUID()]);
      const [invalid] = await comparisonEvents(previous.id);
      assert.equal(invalid.comparisonStatus, 'UNVERIFIED');
      assert.equal(invalid.comparison, undefined);
      await db.query('UPDATE audit_events SET employee_id=$2 WHERE id=$1', [signedEvent.id, reviewer.employeeId]);
      assert.deepEqual(await comparisonEvents(previous.id), [signedEvent]);
      assert.equal((await store.priorClaims({ id: held.id, search: previous.id })).candidates.length, 0);
    } finally {
      signed.close();
    }
    const readHeld = async () =>
      (await store.list(undefined, last.id))[0].claims.find((c) => c.id === held.id);
    const before = await readHeld();
    const historical = before.updates.find((u) => u.comparisonStatus === 'HISTORICAL');
    assert.equal(historical.latestPrior.state, 'APPROVED');
    const resolve = row => store.command({ action: 'resolve', id: row.id, version: row.version }, 'reviewer');
    await assert.rejects(resolve(before), /DUPLICATE_EVIDENCE_MISMATCH/);
    assert.deepEqual(await readHeld(), before);
    await page.goto(root + '/runs?batch=' + last.id + '&claim=' + held.id);
    const changes = page.getByRole('link', { name: 'Review changes' });
    await changes.waitFor({ timeout: 6000 });
    const separate = page.getByRole('button', { name: 'Confirm separate encounter' });
    assert.equal(await separate.count(), 0);
    const notice = page.locator('.duplicate-review').filter({ has: changes });
    const size = page.viewportSize();
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 900 });
      if (width === 320) await page.getByRole('button', {name: 'Claim actions'}).click();
      await changes.waitFor();
      assert.ok(await notice.evaluate(el => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1));
      if (process.env.PRIOR_SHOTS) await notice.screenshot({ path: process.env.PRIOR_SHOTS + 'change-' + width + '.png' });
    }
    await changes.click();
    await page.setViewportSize(size);
    await page.getByRole('button', { name: 'Reassess comparison' }).waitFor();
    const follow = { ...action, id: held.id, operation: 'NOTE', version: before.version,
      prior: { ...action.prior, id: original.id, version: historical.latestPrior.version,
        reassesses: historical.revision } };
    await assert.rejects(store.command(follow, 'finance'), /ROLE_DENIED/);
    for (const override of [{ version: original.version }, { id: previous.id },
      { reassesses: before.updates.at(-1).revision }]) {
      await assert.rejects(store.command({ ...follow, prior: { ...follow.prior, ...override } },
        'reviewer'), /STALE/);
    }
    const checkPending = async (pending) => {
      const rows = (await store.overview()).rows.filter((r) => r.reassessmentPending);
      assert.deepEqual(rows.map((r) => r.id), pending ? [held.id] : []);
      assert.equal(!!(await readHeld()).reassessmentPending, pending);
    };
    await checkPending(true);
    const access = { action: 'access', role: 'reviewer', batch: last.id };
    await store.operate({ ...access, revoked: true });
    await checkPending(false);
    await store.operate({ ...access, revoked: false });
    await checkPending(true);
    const filtered = root + '/review?team=reviewer&reason=PRIOR_STATUS_CHANGED';
    const changesLink = page.getByRole('link', { name: 'Review changes' });
    await page.goto(filtered);
    await changesLink.waitFor();
    assert.equal(await page.locator('tbody tr').count(), 1);
    await checkPhonePanel(page, changesLink);
    await changesLink.click();
    await page.getByRole('button', { name: 'Reassess comparison' }).waitFor();
    assert.ok(await page.locator('.prior-change button').first().evaluate((el) => el === document.activeElement));
    const change = page.locator('.prior-change');
    await change.getByText(/Review · Payment/).waitFor();
    await change.getByText(/Approved · Payment/).waitFor();
    await change.getByRole('button', { name: 'Reassess comparison' }).click();
    const save = change.getByRole('button', { name: 'Save reassessment' });
    assert.ok(await save.isDisabled());
    await change.getByLabel('Updated finding').selectOption('DISTINCT');
    await checkPhonePanel(page, change);
    await save.click();
    await change.waitFor({ state: 'detached' });
    const updated = await readHeld();
    assert.equal(updated.claim, 'HELD');
    assert.equal(updated.payment, 'NONE');
    assert.equal(updated.duplicateOf, original.id);
    assert.equal(updated.updates.length, before.updates.length + 1);
    const newest = updated.updates.at(-1);
    assert.equal(newest.comparisonStatus, 'VERIFIED');
    assert.equal(newest.comparison.finding, 'DISTINCT');
    assert.equal(newest.comparison.reassesses, historical.revision);
    assert.equal(updated.updates.find((u) => u.revision === historical.revision).reassessedBy, newest.revision);
    const records = await comparisonEvents(original.id);
    assert.equal(records.length, 2);
    assert.deepEqual(records.find((e) => e.id === historyEvent.id), historyEvent);
    assert.deepEqual(records.find((e) => e.id !== historyEvent.id).comparison, newest.comparison);
    assert.equal((await store.priorClaims({ id: held.id, search: original.id })).candidates.length, 0);
    await assert.rejects(store.command({ ...follow, version: updated.version }, 'reviewer'), /STALE/);
    await checkPending(false);
    await page.getByText(/Reassessment saved/).waitFor();
    await page.getByText(/Saved comparisons · 2/).waitFor();
    await page.getByRole('button', { name: 'Back to review queue' }).click();
    await page.waitForURL(filtered);
    await page.getByRole('option', { name: 'Prior claim changed · 0' }).waitFor({ state: 'attached' });
    assert.equal(await changesLink.count(), 0);
    await page.goto(root + '/operations?tab=Exceptions&claim=' + held.id + '&evidence=comparison');
    await page.getByText(/No reassessment is currently available/).waitFor();
    assert.equal(await change.count(), 0);
    await page.goto(root + '/runs?batch=' + last.id + '&claim=' + held.id);
    await inspect();
    await investigation.getByText(/reviewer found separate visits likely/).first().waitFor();
    await db.query("UPDATE audit_events SET actor='unexpected' WHERE id=$1", [historyEvent.id]);
    const damagedPair = await readHeld();
    assert.equal(damagedPair.comparisonIssue, true);
    await assert.rejects(resolve(damagedPair), /DUPLICATE_EVIDENCE_MISMATCH/);
    await page.reload();
    await inspect();
    await investigation.getByText(/Comparison unverified/).first().waitFor();
    await db.query('UPDATE audit_events SET actor=$2 WHERE id=$1', [historyEvent.id, historyEvent.actor]);
    await verifyRouting(false);
    await page.goto(root + '/runs?batch=' + last.id + '&claim=' + held.id);
    await separate.waitFor();
    assert.ok(await separate.isDisabled());
    await page.getByLabel(/I reviewed both submissions/).check();
    await separate.click();
    await page.getByText(/Recorded finding · Separate encounters/).waitFor();
    const resolved = await readHeld();
    assert.equal(resolved.claim, 'REVIEW');
    assert.equal(resolved.payment, 'NONE');
    assert.equal(resolved.events.filter(e => e.action === 'RESOLVE').length, 1);
    assert.equal((await comparisonEvents(original.id)).length, 2);
    console.log('Historical reassessment, role, stale pair, mobile and immutable audit checks passed.');
    console.log('Prior claim search, role checks, stale and damaged evidence, mobile confirmation and retained history passed.');
  } finally {
    await browser.close();
  }
}
