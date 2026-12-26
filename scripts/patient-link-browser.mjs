import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { dailyReport, paymentRegister } from '@rez-claims/contracts';
import { createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { checkPhonePanel, checkResizing } from './phone-layout.mjs';

await browserSandbox(lab => stage(lab, 1, async ({ store, rows: [original], ids: [batch] }) => {
  const { id, receipt, personId, version } = original;
  const { db } = lab;
  const receipts = createReceiptStore(lab.url);
  const run = async () => (await store.list(undefined, batch, true))[0];
  const get = async () => (await run()).claims.find(c => c.id === id);
  const other = (await run()).claims.find(c => c.personId && c.personId !== personId);
  const { rows: [{ canonical }] } = await db.query('SELECT canonical FROM local_claims WHERE id=$1', [id]);
  const change = (person, input = canonical) =>
    db.query('UPDATE local_claims SET person_id=$2,canonical=$3 WHERE id=$1', [id, person, input]);
  const approve = () => store.command({ id, version, action: 'approve' }, 'reviewer');
  const sourceWork = () => store.worklist({ kind: 'SUBMISSION_MISMATCH' });
  const work = () => store.worklist({ kind: 'PATIENT_LINK_MISMATCH' });
  async function verify(...problems) {
    const current = await get();
    assert.deepEqual(current.patientLinkProblems, problems);
    assert.ok(current.referenceIssues.includes('PATIENT_LINK_MISMATCH'));
    assert.equal(current.personId, null);
    assert.equal(current.coverageLabel, undefined);
    assert.equal(current.version, version);
    assert.deepEqual(current.events, original.events);
    assert.doesNotMatch(JSON.stringify(current), /SYN-INVALID|memberId|payerId/);
    const [item] = (await work()).items;
    assert.equal(item.claim, id);
    assert.deepEqual(item.patientLinkProblems, problems);
    assert.doesNotMatch(JSON.stringify(item), /SYN-|memberId|personId|payerId|sha256|canonical/);
    const row = (await store.overview(true)).rows.find(r => r.id === id);
    assert.equal(row.member, '');
    assert.deepEqual(row.patientLinkProblems, problems);
    assert.equal(row.coverageLabel, undefined);
    await assert.rejects(approve, /INVALID_REMITTANCE_IDENTITY/);
    if (problems.some(p => ['RECEIPT', 'ARCHIVE', 'DUPLICATE_RECEIPT'].includes(p))) {
      await assert.rejects(receipts.detail(receipt), /CLAIM_MISMATCH|RECEIPT_MISMATCH/);
    } else {
      const file = await receipts.detail(receipt);
      assert.deepEqual(file.patientLinkProblems, problems);
      assert.equal(file.claimsPatientId, null);
      assert.equal(file.claim.memberId, canonical.memberId);
      assert.equal(file.claim.payerId, canonical.payerId);
      assert.equal(!!file.recordedClaimDiffers, problems.includes('PAYER') || problems.includes('MEMBER'));
      assert.doesNotMatch(JSON.stringify(file), /SYN-INVALID/);
    }
  }
  try {
    assert.equal((await sourceWork()).total, 0);
    for (const c of (await run()).claims) {
      const file = await receipts.detail(c.receipt);
      assert.equal(file.recordedClaimDiffers, undefined, c.scenario);
      assert.equal(file.patientLinkProblems, undefined, c.scenario);
      assert.equal(file.claimsPatientId, c.personId ?? null, c.scenario);
    }
    const directory = { mode:'browse', search:personId, directoryPage:0, selected:null, historyPage:0 };
    const anchored = { mode:'claim', claim:id, historyPage:0 };
    const independent = { ...anchored, claim:other.id };
    const directoryBefore = await store.registryPage(directory);
    const anchoredBefore = await store.registryPage(anchored);
    const independentBefore = await store.registryPage(independent);
    await change(personId, { ...canonical, lines: canonical.lines.map(l => ({ ...l, code: 'CHANGED' })) });
    const checkRevision = async () => {
      await assert.rejects(store.registryPage({...anchored,revision:anchoredBefore.revision}), /REGISTRY_CHANGED/);
      await assert.rejects(store.registryPage({...directory,revision:directoryBefore.revision}), /REGISTRY_CHANGED/);
      assert.deepEqual(await store.registryPage({...independent,revision:independentBefore.revision}), independentBefore);
    };
    await checkRevision();
    const history = async () => (await store.registryPage({
      mode: 'claim', claim: id, historyPage: 0,
    })).profile.claims[0];
    const heldVisit = await history();
    assert.equal(heldVisit.id, id);
    assert.equal(heldVisit.receipt, receipt);
    assert.equal(heldVisit.sourceUnverified, true);
    for (const field of ['serviceDate', 'submittedPayerId', 'type']) assert.ok(!(field in heldVisit));
    assert.deepEqual((await store.patients(id))[0].claims.find(r => r.id === id), heldVisit);
    assert.equal((await get()).coverageLabel, undefined);
    const overview = await store.overview(true);
    assert.equal(overview.rows.find(c => c.id === id).coverageLabel, undefined);
    assert.ok(overview.rows.find(c => c.id === other.id).coverageLabel);
    const changed = await receipts.detail(receipt);
    assert.equal(changed.recordedClaimDiffers, true);
    assert.equal(changed.claimsPatientId, null);
    assert.deepEqual(changed.claim.lines, canonical.lines);
    // A timestamp ahead of the database clock cannot hide a source hold under Any age.
    const originalTime=(await db.query('SELECT at::text AS stamp FROM local_events WHERE claim_id=$1 AND revision=0',[id])).rows[0].stamp;
    try {
      await db.query("UPDATE local_events SET at=now()+interval '15 minutes' WHERE claim_id=$1 AND revision=0",[id]);
      assert.deepEqual((await sourceWork()).items.map(item=>item.claim),[id]);
      assert.equal((await store.worklist({kind:'SUBMISSION_MISMATCH',hours:'1'})).total,0);
    } finally {
      await db.query('UPDATE local_events SET at=$1 WHERE claim_id=$2 AND revision=0',[originalTime,id]);
    }
    const sourceFlag = (await sourceWork()).items;
    assert.deepEqual(sourceFlag.map(item => item.claim), [id]);
    assert.ok(!sourceFlag[0].flags.includes('REVIEW'));
    const changedDaily = dailyReport(await store.overview(), {});
    assert.equal(changedDaily.csv, null);
    assert.equal(changedDaily.conflicts, 1);
    assert.deepEqual(changedDaily.evidence[0].reasons, ['Original 837']);
    assert.equal((await store.alerts({ team: 'Operations', batch })).rows.filter(
      a => a.kind === '837 source unverified' && a.claim === id).length, 1);
    const sibling = (await run()).claims.find(c => c.personId === personId && c.id !== id);
    assert.ok(sibling);
    await change(personId);
    assert.deepEqual(await store.registryPage({...anchored, revision:anchoredBefore.revision}), anchoredBefore);
    try {
      await db.query("UPDATE local_claims SET claim_state='HELD' WHERE id=$1", [id]);
      await checkRevision();
    } finally {
      await db.query("UPDATE local_claims SET claim_state=$1 WHERE id=$2", [anchoredBefore.profile.claims[0].state,id]);
    }
    const intact = await store.patients(sibling.id);
    const checkHistory = async () => {
      await assert.rejects(store.patients(sibling.id), /PATIENT_LINK_MISMATCH/);
      await assert.rejects(store.registryPage({
        mode: 'claim', claim: sibling.id, historyPage: 0,
      }), /PATIENT_LINK_MISMATCH/);
      await assert.rejects(store.registryPage({
        mode: 'browse', search: personId, directoryPage: 0, selected: null, historyPage: 0,
      }), /PATIENT_LINK_MISMATCH/);
    };
    await change(null);
    await verify('MISSING_LINK');
    await checkHistory();
    assert.equal((await store.patients(other.id))[0].id, other.personId);
    await change(other.personId);
    await verify('REGISTRY');
    await checkHistory();
    await assert.rejects(store.patients(other.id), /PATIENT_LINK_MISMATCH/);
    await change(personId);
    assert.deepEqual(await store.patients(sibling.id), intact);
    await change(personId, { ...canonical, memberId: 'SYN-INVALID' });
    await verify('MEMBER');
    await change(personId, { ...canonical, payerId: 'SYN-INVALID' });
    await verify('PAYER');
    await change(personId, { ...canonical, source: { ...canonical.source, receiptId: randomUUID() } });
    await verify('RECEIPT');
    await change(personId, { ...canonical, source: { ...canonical.source, sha256: '0'.repeat(64) } });
    await verify('ARCHIVE');
    await change(personId);
    const duplicate = otherReceipt =>
      db.query('UPDATE inbound_files SET duplicate_of=$2 WHERE receipt_id=$1', [receipt, otherReceipt]);
    await duplicate(other.receipt);
    await verify('DUPLICATE_RECEIPT');
    await duplicate(null);
    await change(other.personId, { ...canonical, payerId: 'SYN-INVALID' });
    await verify('REGISTRY', 'PAYER');
    await withControlBrowser(lab.root, receipts, async (page, origin) => {
      const url = origin + '/runs?batch=' + batch + '&claim=' + id;
      await page.setViewportSize({ width: 1440, height: 960 });
      const direct = origin + '/operations/intake?receipt=' + receipt;
      await page.goto(direct);
      const fileDialog = page.getByRole('dialog', { name: 'Received file' });
      const notice = fileDialog.getByRole('region', { name: 'Patient link verification' });
      await notice.getByText('Registry link differs').waitFor();
      await notice.getByText('Payer ID differs').waitFor();
      await fileDialog.getByText(/stored claim differs/).waitFor();
      assert.doesNotMatch(await fileDialog.innerText(), /SYN-INVALID|Claims patient ID/);
      assert.equal(await fileDialog.locator('.patient-history-link').count(), 0);
      await checkPhonePanel(page, fileDialog);
      await page.goto(origin + '/?search=' + id);
      await page.getByText('Member hidden', { exact: true }).waitFor();
      await page.getByRole('button', { name: /Registry link differs/ }).click();
      const reason = page.getByRole('dialog', { name: 'Review reason' });
      await reason.getByText('Payer ID differs', { exact: true }).waitFor();
      await checkPhonePanel(page, reason);
      await reason.getByRole('link', { name: /Open claim history/ }).click();
      await page.waitForURL(url);
      await page.goto(origin + '/runs');
      await page.getByRole('button', { name: 'Run tools', exact: true }).click();
      await page.getByRole('button', { name: /Open worklist/ }).click();
      await page.getByLabel('Needs attention').selectOption('PATIENT_LINK_MISMATCH');
      const item = page.locator('.work-item').filter({ hasText: 'Operations · Registry link differs +1' });
      await item.waitFor();
      await checkPhonePanel(page, item);
      await item.click();
      const card = page.locator('[data-evidence="identity"]');
      await card.getByText('Registry link differs +1').waitFor();
      await card.locator('summary').click();
      const findings = card.getByRole('region', { name: 'Patient link verification' });
      await findings.getByText('Registry link differs', { exact: true }).waitFor();
      await findings.getByText('Payer ID differs', { exact: true }).waitFor();
      assert.equal(await findings.locator('.patient-link-check').count(), 2);
      const text = await card.innerText();
      assert.ok(!text.includes(other.personId) && !text.includes(personId));
      assert.doesNotMatch(text, /SYN-INVALID|Claims patient ID/);
      await checkPhonePanel(page, card);
      await checkResizing(page, card);
      const toggle = page.getByRole('switch', { name: 'Show AI investigation guidance' });
      const actions = page.getByRole('region', { name: 'Claim actions' });
      for (const on of [true, false]) {
        if ((await toggle.getAttribute('aria-checked')) !== String(on)) await toggle.click();
        await actions.getByText(/Operations · Registry link differs/).first().waitFor();
        assert.equal(await actions.getByRole('button', { name: 'Approve as priced' }).count(), 0);
      }
      const exception = origin + '/operations?tab=Exceptions&run=' + batch + '&claim=' + id;
      await page.goto(exception);
      await page.getByRole('button', { name: 'View 837' }).waitFor();
      await page.getByText('Registry link differs', { exact: true }).first().waitFor();
      await change(personId, { ...canonical, source: { ...canonical.source, receiptId: randomUUID() } });
      await page.reload();
      await page.getByText('837 verification required', { exact: true }).first().waitFor();
      assert.equal(await page.getByRole('button', { name: 'View 837' }).count(), 0);
      await page.goto(direct);
      await fileDialog.getByText(/Could not verify this file/).waitFor();
      assert.equal(await fileDialog.locator('.file-options').count(), 0);
      await page.goto(url);
      await page.locator('summary').filter({ hasText: 'Files and history' }).click();
      await page.getByText(/837 preview withheld/).waitFor();
      assert.equal(await page.locator('summary').filter({ hasText: 'Review 837P' }).count(), 0);
      const analyze = page.getByRole('button', { name: 'Analyze 837' });
      assert.equal(await analyze.count(), 0);
      const rates = page.locator('[data-evidence="rates"]');
      const sourceButton = rates.getByRole('button', { name: 'View line 1 in 837' });
      await rates.locator(':scope > summary').click();
      assert.equal(await sourceButton.count(), 0);
      const viewer = page.getByRole('dialog', { name: 'Received 837' });
      await change(personId, { ...canonical, lines: canonical.lines.map(l => ({
        ...l, code: 'CHANGED', units: '4', modifiers: ['XX'],
      })) });
      await page.goto(origin + '/operations?tab=Patients&fromClaim=' + id);
      const visit = page.locator('article').filter({ hasText: 'Selected claim' }).last();
      await visit.getByText('Verify original 837').waitFor();
      assert.equal(await visit.getByText(/Submitted payer/).count(), 0);
      assert.ok((await visit.getByRole('link', { name: 'Open receipt' }).getAttribute('href')).endsWith(receipt));
      await checkPhonePanel(page, visit);
      await page.goto(origin + '/?search=' + id);
      await page.getByRole('button', { name: /Verify original 837/ }).click();
      await reason.getByText(/stored claim could not be verified/).waitFor();
      await checkPhonePanel(page, reason);
      await page.goto(url);
      await rates.locator(':scope > summary').click();
      assert.equal(await actions.getByRole('button', { name: 'Approve as priced' }).count(), 0);
      await sourceButton.click();
      const comparison = viewer.getByRole('region', { name: 'Service comparison' });
      await comparison.getByText('Original · VISIT').waitFor();
      await comparison.getByText('Recorded · CHANGED').waitFor();
      await comparison.getByText('Recorded · XX').waitFor();
      await comparison.getByText('Recorded · 4').waitFor();
      await viewer.getByText('5 · LX · Service line').waitFor();
      await checkPhonePanel(page, viewer);
      await viewer.getByText('Close analysis').click();
      await page.locator('dialog.edi-evidence').waitFor({ state: 'detached' });
      await change(personId);
      await page.reload();
      await card.locator('summary').click();
      await card.getByText('Claims patient ID · ' + personId).waitFor();
      assert.equal(await findings.count(), 0);
      await rates.locator(':scope > summary').click();
      await sourceButton.click();
      await comparison.getByText(/Recorded service matches/).waitFor();
      await viewer.locator('.x12-list button').first().click();
      await viewer.getByText('1 · ISA · Interchange header', { exact: true }).waitFor();
      assert.equal(await comparison.count(), 0);
      await viewer.getByRole('button', { name: 'Return to LX01' }).click();
      await comparison.getByText(/Recorded service matches/).waitFor();
      await page.keyboard.press('Escape');
      await page.locator('dialog.edi-evidence').waitFor({ state: 'detached' });
      await sourceButton.waitFor();
      await page.locator('.review-checks > summary').click();
      await analyze.click();
      await viewer.getByText(/Verified synthetic receipt/).waitFor();
      await viewer.locator('.x12-detail').getByText(canonical.claimReference, { exact: true }).waitFor();
      await viewer.locator('.x12-slots').getByRole('button', { name: 'CLM02 ' + canonical.billedCents }).click();
      await viewer.getByText('CLM02 · Total billed charge').waitFor();
      await checkPhonePanel(page, viewer);
      await viewer.getByRole('searchbox').fill('LX');
      await viewer.locator('.x12-list button').first().click();
      await viewer.getByText('Return to CLM01').click();
      await page.keyboard.press('Escape');
      await viewer.waitFor({ state: 'detached' });
      // Keep the mismatch in place for every read, including aborted and retried requests.
      const endpoint = '**/api/intake/' + receipt;
      const mismatch = { ...await receipts.detail(receipt), claimId: randomUUID() };
      await page.route(endpoint, route => route.fulfill({ json: mismatch }));
      await analyze.click();
      await viewer.getByText(/Could not verify/).waitFor();
      assert.equal(await viewer.locator('.x12-viewer').count(), 0);
      await viewer.getByText('Close analysis').click();
      await page.unroute(endpoint);
      const wrongLine = await receipts.detail(receipt);
      wrongLine.claim.lines[0].sourceSegment++;
      await page.route(endpoint, route => route.fulfill({ json: wrongLine }));
      await page.goto(direct);
      await fileDialog.getByText('View line 1 in 837').click();
      await viewer.getByText(/Cannot match a readable 837/).waitFor();
      assert.equal(await viewer.locator('.x12-viewer').count(), 0);
      await viewer.getByText('Close analysis').click();
      await page.unroute(endpoint);
      const duplicate = (await run()).claims.find(c => c.scenario === 'possible-duplicate');
      await page.goto(origin + '/runs?batch=' + batch + '&claim=' + duplicate.id);
      const earlier = page.getByRole('link', { name: 'Open earlier 837' }).first();
      assert.equal(await earlier.getAttribute('href'), '/operations/intake?receipt=' + receipt);
      await earlier.click();
      await page.waitForURL(origin + '/operations/intake?receipt=' + receipt);
      await fileDialog.locator('.patient-history-link').waitFor();
      assert.equal(await notice.count(), 0);
      await analyze.click();
      await viewer.getByText(/Verified synthetic receipt/).waitFor();
      await viewer.getByText('Close analysis').click();
      await page.getByText('File text', { exact: true }).click();
      await page.locator('.received-file pre').getByText(/ISA\*/).waitFor();
    }, store);
    assert.equal((await work()).total, 0);
    assert.equal((await get()).patientLinkProblems, undefined);
    assert.equal((await get()).version, version);
    assert.equal((await sourceWork()).total, 0);
    assert.equal((await history()).serviceDate, canonical.lines[0].serviceDate);
    assert.equal((await history()).submittedPayerId, canonical.payerId);
    assert.ok((await get()).coverageLabel);
    await approve();
    const approved = await get();
    await change(personId, { ...canonical, lines: canonical.lines.map(l => ({ ...l, units: '9' })) });
    const onHold = await get();
    assert.ok(onHold.referenceIssues.includes('SUBMISSION_MISMATCH'));
    const pending = (await sourceWork()).items[0];
    assert.equal(pending.claim, id);
    assert.ok(!pending.flags.includes('RESERVE'));
    assert.equal(dailyReport(await store.overview(), {}).csv, null);
    assert.match(paymentRegister(await run()).rows[0].issues, /Check original 837/);
    await assert.rejects(store.registeredReport(batch), /SUBMISSION_MISMATCH/);
    await assert.rejects(store.registeredComparison(batch, batch), /SUBMISSION_MISMATCH/);
    const payments = '/operations?tab=Payments&run=' + batch;
    await withControlBrowser(lab.root, receipts, async (page, origin) => {
      await page.goto(origin + payments);
      const warning = page.getByRole('alert').filter({ hasText: 'Operations needs to verify the original 837' });
      await warning.waitFor();
      assert.ok(await page.getByRole('button', { name: 'Approve and reserve batch' }).isDisabled());
      await checkPhonePanel(page, warning);
      await warning.getByRole('link', { name: /Review 837/ }).click();
      await page.locator('.review-checks > summary').click();
      await page.getByRole('button', { name: 'Analyze 837' }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('claim'), id);
    }, store);
    await change(personId);
    assert.deepEqual(await get(), approved);
    assert.ok(await store.registeredReport(batch));
    assert.ok(dailyReport(await store.overview(), {}).csv);
    assert.equal((await sourceWork()).total, 0);
    await store.operate({ action: 'group', batch, items: [{ id, version: approved.version }], total: approved.review.total });
    const reserved = await get();
    await change(personId, { ...canonical, lines: canonical.lines.map(l => ({ ...l, units: '9' })) });
    await withControlBrowser(lab.root, receipts, async (page, origin) => {
      await page.goto(origin + payments);
      const checks = page.getByRole('region', { name: 'Reservation checks' });
      await checks.getByRole('alert').waitFor();
      assert.equal(await checks.getByText('Batch verified').count(), 0);
      await checkPhonePanel(page, checks);
      await checks.getByRole('button', { name: 'View 837' }).click();
      await page.getByRole('dialog', { name: 'Received file' }).getByText('Analyze 837').waitFor();
      await change(personId);
      await page.reload();
      await checks.getByText('Batch verified').waitFor();
    }, store);
    assert.deepEqual(await get(), reserved);
    console.log('Seven patient link faults, combined holds, manual and assisted guidance and verified recovery passed.');
  } finally {
    await receipts.close();
  }
}));
