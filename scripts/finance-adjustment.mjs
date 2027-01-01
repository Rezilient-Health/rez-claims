import { createHash } from 'node:crypto';
import { generatedPair } from '@rez-claims/x12/examples';
function remit(control, trace, clp, payerControl = 'SYN-ORIGINAL') {
  const envelope = generatedPair('837P').remit.replace('000000103', control).split('~').slice(0, 3);
  const document = [
    ...envelope,
    'BPR*I*0*C*NON',
    'TRN*1*' + trace,
    'N1*PE*SAMPLE PROVIDER*XX*SYN-PROVIDER',
    'CLP*' + clp + '*0**' + payerControl,
    'SE*6*0001',
    'GE*1*1',
    'IEA*1*' + control,
    '',
  ].join('~');
  return { document, approvedDigest: createHash('sha256').update(document).digest('hex') };
}
import assert from 'node:assert/strict';
import { checkCorrectionOrder } from '../packages/db/dist/correctionAudit.js';

// SchedulePanel mounts only after the verified overview. Give that read the
// same deadline as Queue.tsx, then retain the standard UI interaction timeout.
// Fail on the first rejected read, even if the app would poll again.
export async function openScheduleQueue(page, employee) {
  const origin = new URL(page.url()).origin;
  // Retire the previous document before listening. A finding can refresh its
  // session during navigation and Chromium discards that response body.
  await page.goto('about:blank');
  const read = (path, timeout) => page.waitForResponse(
    r => r.url() === origin + path && r.request().method() === 'GET', { timeout },
  );
  const [session, overview, inbox] = await Promise.all([
    read('/api/session', 6000),
    read('/api/operations', 35000),
    read('/api/schedule-inbox', 41000),
    page.goto(origin + '/review'),
  ]);
  assert.equal(session.status(), 200);
  if (employee) assert.equal((await session.json()).workspaceKey, employee.workspaceKey);
  assert.equal(overview.status(), 200);
  assert.equal(inbox.status(), 200);
  return inbox.json();
}

export async function verifyAdjustment({
  history,
  alternate,
  workspace,
  id,
  finance,
  pricing,
  other,
  independent,
  page,
  panel,
  db,
  selectActor,
}) {
  const review = async () => {
    await workspace.process(id, 1);
    return (await workspace.inbox(finance)).rows.find((r) => r.exposure?.kind === 'Replacement');
  };
  assert.equal((await review()).exposure.adjustment, undefined);
  history.settlement.posting = {
    original: 'original',
    trace: 'X',
    amount: 100,
    verified: true,
    reference: 'SYN-POST',
  };
  const snapshot = structuredClone(history.settlement);
  history.settlement.expected = 0;
  history.settlement.bank.amount = 0;
  history.settlement.posting.amount = 0;
  history.settlement.report.evidence.payment = 0;
  history.settlement.report.evidence.paid = 0;
  const zero = await review();
  assert.equal(zero.reason, 'CHECK_UNEXPECTED_PAYMENT');
  assert.equal(zero.exposure.adjustment, undefined);
  assert.equal(zero.exposure.chain, undefined);
  selectActor(finance);
  await openScheduleQueue(page, finance);
  await panel.locator('.schedule-row').filter({ hasText: zero.taskId.slice(0, 8) }).click();
  await panel.getByText(/Verify why a bank entry exists/).waitFor();
  assert.equal(await panel.getByText(/Replacement · Supplement/).count(), 0);
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (process.env.SCOPE_SHOTS)
      await panel.screenshot({ path: process.env.SCOPE_SHOTS + 'zero-' + width + '.png' });
  }
  history.settlement = structuredClone(snapshot);
  history.settlement.bank.amount = 900;
  const conflict = await review();
  assert.equal(conflict.reason, 'MATCH_BANK_TRACE');
  assert.equal(conflict.exposure.adjustment, undefined);
  assert.equal(conflict.exposure.chain, undefined);
  selectActor(finance);
  await openScheduleQueue(page, finance);
  await panel.locator('.schedule-row').filter({ hasText: conflict.taskId.slice(0, 8) }).click();
  await panel.getByText(/Verify the bank trace and original amount/).waitFor();
  assert.equal(await panel.getByText(/835 correction ·/).count(), 0);
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    if (process.env.SCOPE_SHOTS)
      await panel.screenshot({ path: process.env.SCOPE_SHOTS + 'variance-' + width + '.png' });
  }
  history.settlement.expected = 900;
  assert.equal((await review()).exposure.adjustment.kind, 'CORRECT_835');
  history.settlement.expected = snapshot.expected;
  history.settlement.bank.amount = 4000;
  history.settlement.posting.amount = 4000;
  history.settlement.report.evidence.payment = 4000;
  history.settlement.report.evidence.paid = 4000;
  const recovery = await review();
  assert.equal(recovery.exposure.adjustment.kind, 'RECOVERY');
  const reviewKey = { taskId: recovery.taskId, fingerprint: recovery.fingerprint, confirmed: true };
  await workspace.command(finance, {
    ...reviewKey,
    action: 'RECORD',
    outcome: 'DISPUTE',
    dispute: { reason: 'PAYMENT', amount: 1000, reference: 'SYN-OVER', deadline: '2099-01-01' },
  });
  const propose = {
    ...reviewKey,
    action: 'ADJUSTMENT',
    sequence: 1,
    requestId: recovery.taskId,
    decision: 'PROPOSE',
    reference: 'SYN-OVERR',
  };
  await workspace.command(finance, {
    ...propose, action: 'DISPUTE_DECISION', decision: 'ESCALATE', reference: 'SYN-ESCALATE',
  });
  await workspace.command(other, { ...propose, sequence: 2 });
  const decline = { ...propose, decision: 'DECLINE', sequence: 3, reference: 'SYN-REJECT' };
  for (const decision of ['AUTHORIZE', 'DECLINE']) {
    await assert.rejects(
      workspace.command(finance, { ...decline, decision }),
      /INDEPENDENT_REVIEW_REQUIRED/,
    );
    await assert.rejects(workspace.command(other, { ...decline, decision }), /REVIEW_NOT_ALLOWED/);
  }
  const reopen = async (employee, label) => {
    selectActor(employee);
    await openScheduleQueue(page, employee);
    const row = panel.locator('.schedule-row').filter({ hasText: recovery.taskId.slice(0, 8) });
    await row.getByText('Replacement · Recovery', { exact: true }).waitFor();
    await row.getByText(label, { exact: true }).waitFor();
    await row.click();
  };
  for (const actor of [finance, other]) {
    await reopen(actor, 'Await independent Finance review');
    await panel.getByText(/Another member of your team/).waitFor();
    assert.equal(await panel.getByLabel('Dispute decision').count(), 0);
    if (process.env.SCOPE_SHOTS && actor === finance)
      for (const width of [320, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        await panel.screenshot({ path: process.env.SCOPE_SHOTS + 'independent-' + width + '.png' });
      }
  }
  await reopen(independent, 'Review the proposed adjustment');
  await panel.getByLabel('Dispute decision').waitFor();
  await workspace.command(independent, decline);
  // A partial restore can leave the signed decline without its result.
  // The earlier proposal must not become available for authorization again.
  await db.query('ALTER TABLE local_dispute_events DISABLE TRIGGER preserve_dispute_events');
  try {
    const removed = await db.query(
      "DELETE FROM local_dispute_events WHERE task_id=$1 AND decision='DECLINE' RETURNING row_to_json(local_dispute_events)::text AS saved",
      [recovery.taskId],
    );
    assert.equal(removed.rowCount, 1);
    try {
      const held = (await workspace.inbox(independent)).rows.find(r => r.taskId === recovery.taskId);
      assert.equal(held.reason, 'VERIFY_DISPUTE_HISTORY');
      assert.deepEqual(held.disputes, []);
      await openScheduleQueue(page);
      await panel.locator('.schedule-row').filter({ hasText: 'Verify the dispute history' }).click();
      await panel.getByText('Dispute history could not be verified').waitFor();
      assert.equal(await panel.getByLabel('Dispute decision').count(), 0);
      if (process.env.SCOPE_SHOTS)
        for (const width of [320, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
          await panel.screenshot({ path: process.env.SCOPE_SHOTS + 'held-' + width + '.png' });
        }
      await assert.rejects(workspace.command(independent, { ...decline, decision: 'AUTHORIZE' }),
        /UNVERIFIED_DISPUTE/);
    } finally {
      await db.query('INSERT INTO local_dispute_events SELECT * FROM json_populate_record(NULL::local_dispute_events,$1)',
        [removed.rows[0].saved]);
    }
  } finally {
    await db.query('ALTER TABLE local_dispute_events ENABLE TRIGGER preserve_dispute_events');
  }
  await reopen(finance, 'Independent review due 2099-01-01');
  await panel.getByText(/Another member of your team/).waitFor();
  assert.equal(await panel.getByLabel('Dispute decision').count(), 0);
  await assert.rejects(
    workspace.command(other, {
      ...decline, sequence: 4, decision: 'AUTHORIZE', reference: 'SYN-AFTER',
    }),
  );
  const close = {
    ...decline, action: 'DISPUTE_DECISION', sequence: 4, decision: 'NO_CHANGE', reference: 'SYN-NONE',
  };
  await assert.rejects(workspace.command(finance, close), /INDEPENDENT_REVIEW_REQUIRED/);
  await assert.rejects(workspace.command(independent, { ...close, decision: 'APPEAL' }), /STALE_REVIEW/);
  await workspace.command(independent, close);
  const closed = (await workspace.inbox(finance)).rows.find(r => r.taskId === recovery.taskId);
  assert.deepEqual(closed.disputes.at(-1).events.map(e => e.decision),
    ['OPEN', 'ESCALATE', 'PROPOSE', 'DECLINE', 'NO_CHANGE']);
  // A direct proposal can be declined before the dispute has been escalated.
  // The reviewer must still be able to request an independent review once.
  history.settlement.bank.amount = 4200;
  history.settlement.posting.amount = 4200;
  history.settlement.report.evidence.payment = 4200;
  history.settlement.report.evidence.paid = 4200;
  const direct = await review();
  const directKey = { taskId: direct.taskId, fingerprint: direct.fingerprint, confirmed: true };
  await workspace.command(finance, {
    ...directKey, action: 'RECORD', outcome: 'DISPUTE',
    dispute: { reason: 'PAYMENT', amount: 1200, reference: 'SYN-DIRECT', deadline: '2099-01-01' },
  });
  const directDecision = { ...directKey, action: 'ADJUSTMENT', requestId: direct.taskId };
  await workspace.command(finance, {
    ...directDecision, sequence: 1, decision: 'PROPOSE', reference: 'SYN-DIRECTP',
  });
  await workspace.command(other, {
    ...directDecision, sequence: 2, decision: 'DECLINE', reference: 'SYN-DIRECTD',
  });
  selectActor(other);
  await openScheduleQueue(page, other);
  await panel.locator('.schedule-row').filter({ hasText: direct.taskId.slice(0, 8) }).click();
  const menu = panel.getByLabel('Dispute decision');
  const archived = panel.locator('.declined-evidence').filter({ hasText: 'SYN-DIRECTP' });
  await archived.locator('summary').click();
  assert.match(await archived.innerText(), /Declined proposal · \$12\.00/);
  assert.match(await archived.innerText(), /SYN-DIRECTP/);
  assert.match(await archived.innerText(), /Bank · \$42\.00 paid/);
  assert.equal(await archived.locator('input,button,select').count(), 0);
  await menu.selectOption('APPEAL');
  await panel.getByText(/Use the appeal evidence reference/).waitFor();
  assert.equal(await menu.locator('option[value=PROPOSE],option[value=AUTHORIZE]').count(), 0);
  await panel.getByLabel(/Evidence reference/).fill('SYN-DIRECTE');
  const submitDecision = panel.getByRole('button', { name: 'Save dispute decision' });
  assert.ok(await submitDecision.isDisabled());
  for (const width of [320, 390, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (process.env.SCOPE_SHOTS) await archived.screenshot({
      path: process.env.SCOPE_SHOTS + 'history-' + width + '.png',
    });
    if (process.env.SCOPE_SHOTS) await menu.locator('xpath=ancestor::form').screenshot({
      path: process.env.SCOPE_SHOTS + 'declined-' + width + '.png',
    });
  }
  await panel.getByRole('checkbox').check();
  await submitDecision.click();
  await panel.getByText(/Another member of your team/).waitFor();
  await archived.locator('summary').waitFor();
  const resolve = { ...directDecision, action: 'DISPUTE_DECISION', sequence: 4,
    decision: 'NO_CHANGE', reference: 'SYN-DIRECTC' };
  await assert.rejects(workspace.command(other, resolve), /INDEPENDENT_REVIEW_REQUIRED/);
  await assert.rejects(workspace.command(independent, { ...resolve, decision: 'ESCALATE' }), /STALE_REVIEW/);
  await assert.rejects(workspace.command(independent, { ...resolve, decision: 'APPEAL' }), /STALE_REVIEW/);
  const appealed = (await workspace.inbox(independent)).rows.find(r => r.taskId === direct.taskId);
  assert.equal(appealed.disputes.at(-1).deadline, '2099-01-01');
  assert.equal(appealed.disputes.at(-1).events.at(-1).reference, 'SYN-DIRECTE');
  await workspace.command(independent, resolve);
  const record = (await workspace.inbox(finance)).rows.find(r => r.taskId === direct.taskId);
  assert.deepEqual(record.disputes.at(-1).events.map(e => e.decision),
    ['OPEN', 'PROPOSE', 'DECLINE', 'APPEAL', 'NO_CHANGE']);
  history.settlement = snapshot;
  const docs = {
    submittedReference: 'SYN-P',
    provider: 'SYN-PROVIDER',
    billed: 10000,
    original: remit('000000701', 'X', 'SYN-P*1*100.00*1.00'),
    reversal: remit('000000702', 'SYN-REV', 'SYN-P*22*-100.00*-1.00'),
    subsequent: remit('000000703', 'SYN-NEW', 'SYN-000000913*1*150.25*30.00'),
  };
  for (const part of ['original', 'reversal', 'subsequent']) {
    const document = docs[part].document.replace('ZZ*SYN-PARTNER', 'XX*SYN-PARTNER');
    assert.notEqual(document, docs[part].document);
    const approvedDigest = createHash('sha256').update(document).digest('hex');
    history.settlement.correctionFiles = { ...docs, [part]: { document, approvedDigest } };
    assert.equal((await review()).exposure.chain, undefined);
  }
  for (const part of ['original', 'reversal', 'subsequent']) {
    const alternate = docs[part].document.replaceAll('*', '|');
    for (const document of [alternate, alternate.replace('0||SYN-ORIGINAL', '0|*SYN-ORIGINAL')]) {
      const approvedDigest = createHash('sha256').update(document).digest('hex');
      history.settlement.correctionFiles = { ...docs, [part]: { document, approvedDigest } };
      assert.equal(Boolean((await review()).exposure.chain), document === alternate);
    }
  }
  for (const reversal of [
    remit('000000702', 'SYN-REV', 'SYN-P*22*-100.00*-2.00'),
    remit('000000702', 'X', 'SYN-P*22*-100.00*-1.00'),
    { ...docs.reversal, approvedDigest: '0'.repeat(64) },
  ]) {
    history.settlement.correctionFiles = { ...docs, reversal };
    assert.equal((await review()).exposure.chain, undefined);
  }
  history.settlement.correctionFiles = docs;
  const task = await review();
  assert.equal(task.exposure.chain?.subsequent.amount, 3000);
  const proof = task.exposure.adjustment;
  assert.deepEqual(
    [proof.kind, proof.amount, proof.expected, proof.entries.length],
    ['SUPPLEMENT', 2900, 3000, 2],
  );
  const base = { taskId: task.taskId, fingerprint: task.fingerprint, confirmed: true };
  await workspace.command(finance, {
    ...base,
    action: 'RECORD',
    outcome: 'DISPUTE',
    dispute: { reason: 'PAYMENT', amount: 2900, reference: 'SYN-ADJUST', deadline: '2099-01-01' },
  });
  const decision = {
    ...base,
    action: 'ADJUSTMENT',
    sequence: 2,
    requestId: task.taskId,
    decision: 'AUTHORIZE',
    reference: 'SYN-APPROVE',
  };
  await assert.rejects(workspace.command(finance, { ...decision, sequence: 1 }));
  const open = async (actor) => {
    selectActor(actor);
    await openScheduleQueue(page, actor);
    await panel
      .locator('.schedule-row')
      .filter({ hasText: task.taskId.slice(0, 8) })
      .click();
    await panel.getByText('Supplemental payment · $29.00', { exact: true }).waitFor();
  };
  await open(finance);
  const send = async (choice, ref) => {
    await panel.getByLabel('Dispute decision').selectOption(choice);
    await panel.getByLabel(/Evidence reference/).fill(ref);
    const submit = panel.getByRole('button', { name: 'Save dispute decision' });
    assert.ok(await submit.isDisabled());
    await panel.getByRole('checkbox').check();
    await submit.click();
  };
  await send('PROPOSE', 'SYN-PROPOSE');
  await panel.getByText(/Another member of your team/).waitFor();
  await assert.rejects(workspace.command(finance, decision), /REVIEW_NOT_ALLOWED/);
  await assert.rejects(workspace.command(pricing, decision));
  await assert.rejects(workspace.command(other, { ...decision, confirmed: false }));
  history.settlement.posting.amount = 0;
  await assert.rejects(workspace.command(other, decision), /STALE_REVIEW/);
  history.settlement.posting.amount = 100;
  await open(other);
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    if (process.env.SCOPE_SHOTS)
      await panel.screenshot({ path: process.env.SCOPE_SHOTS + 'adjustment-' + width + '.png' });
  }
  const stage = { ...base, action: 'STAGE_CORRECTION', requestId: task.taskId, sequence: 3 };
  await assert.rejects(workspace.command(other, { ...stage, sequence: 2 }));
  await send('AUTHORIZE', 'SYN-APPROVE');
  await panel.getByText(/Authorized for internal staging only/).waitFor();
  await assert.rejects(workspace.command(other, decision));
  await assert.rejects(workspace.command(pricing, stage));
  await assert.rejects(workspace.command(other, { ...stage, confirmed: false }));
  // Restore drill in the disposable database. A signature for another
  // original must not unlock this chain, even if the amount still matches.
  const approval = (await db.query(
    "SELECT event_id, authorization_key FROM local_dispute_events WHERE request_id=$1 AND decision='AUTHORIZE'",
    [task.taskId],
  )).rows[0];
  const restoreKey = key => db.query(
    'UPDATE local_dispute_events SET authorization_key=$1 WHERE event_id=$2', [key, approval.event_id],
  );
  const assertHeld = async () => {
    const held = (await workspace.inbox(other)).rows.find(r => r.taskId === task.taskId);
    assert.equal(held.reason, 'VERIFY_DISPUTE_HISTORY');
    assert.deepEqual(held.disputes, []);
    await assert.rejects(workspace.command(other, stage), /UNVERIFIED_DISPUTE/);
    assert.equal((await db.query(
      'SELECT 1 FROM local_correction_chains WHERE authorization_id=$1', [approval.event_id],
    )).rowCount, 0);
  };
  const setAmount = amount => db.query(
    "UPDATE local_dispute_events SET amount=$1 WHERE request_id=$2 AND decision='OPEN'",
    [amount, task.taskId],
  );
  const setComparison = comparison => db.query(
    "UPDATE local_dispute_events SET adjustment=$1 WHERE request_id=$2 AND decision IN ('PROPOSE','AUTHORIZE')",
    [comparison, task.taskId],
  );
  await db.query('ALTER TABLE local_dispute_events DISABLE TRIGGER preserve_dispute_events');
  try {
    await restoreKey('1'.repeat(64));
    await assertHeld();
    await restoreKey(approval.authorization_key);
    await setAmount(proof.amount + 1);
    await assertHeld();
    await setAmount(proof.amount);
    await setComparison({ ...proof, posting: 'SYN-OTHER' });
    await assertHeld();
  } finally {
    await restoreKey(approval.authorization_key);
    await setAmount(proof.amount);
    await setComparison(proof);
    await db.query('ALTER TABLE local_dispute_events ENABLE TRIGGER preserve_dispute_events');
  }
  docs.reversal.document += '!';
  await assert.rejects(workspace.command(other, stage));
  docs.reversal.document = docs.reversal.document.slice(0, -1);
  const stageButton = panel.getByRole('button', { name: 'Stage linked 835s' });
  assert.ok(await stageButton.isDisabled());
  await panel.getByRole('button', { name: 'Inspect reversal 835' }).click();
  await page
    .getByRole('dialog', { name: 'Linked remittance' })
    .getByText('-1.00', { exact: true })
    .first()
    .waitFor();
  await page.getByRole('button', { name: 'Close analysis' }).click();
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    if (process.env.SCOPE_SHOTS)
      await panel.screenshot({ path: process.env.SCOPE_SHOTS + 'chain-' + width + '.png' });
  }
  await panel.getByRole('checkbox').check();
  // Submit the same reviewed command concurrently, before either request completes.
  let successes;
  await page.route('**/api/schedule-inbox', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const results = await Promise.all([route.fetch(), route.fetch()]);
    successes = results.filter((r) => r.ok()).length;
    await route.fulfill({ response: results.find((r) => r.ok()) ?? results[0] });
  });
  await stageButton.click();
  await panel.getByText('Linked 835s staged', { exact: true }).waitFor();
  assert.equal(successes, 1);
  await assert.rejects(workspace.correctionExport(pricing,task.taskId));
  await assert.rejects(alternate.correctionExport(finance,task.taskId),/INVALID_SCOPE/);
  await assert.rejects(workspace.correctionExport(finance,id));
  await verifyRestoredProof(db, workspace, other, task.taskId, task.taskId, id, stage);
  const audit=await workspace.correctionExport(other,task.taskId);
  const [header,...entries]=audit.trim().split('\r\n').map(line=>line.split(','));
  assert.ok(entries.every(e=>e.length===header.length&&e[0]===task.taskId&&e[1]===id));
  assert.deepEqual(entries.map(e=>e[17]),['OPEN','PROPOSE','AUTHORIZE','ORIGINAL','REVERSAL','SUBSEQUENT']);
  assert.deepEqual(entries.slice(-3).map(e=>Number(e[18])),[100,-100,3000]);
  assert.notEqual(entries[1][13],entries[2][13]);
  const decisions = entries.slice(0, 4).map(row => ({ id: row[10], at: new Date(row[11]) }));
  checkCorrectionOrder(decisions);
  const sameTime = { ...decisions[3], at: decisions[2].at };
  checkCorrectionOrder([...decisions.slice(0, 3), sameTime]);
  for (const changed of [
    { ...sameTime, at: new Date(sameTime.at.getTime() - 1) },
    { ...sameTime, at: new Date(NaN) },
    { ...sameTime, id: decisions[0].id },
  ]) assert.throws(() => checkCorrectionOrder([...decisions.slice(0, 3), changed]), /INVALID_SEQUENCE/);
  assert.ok(entries[0].slice(19).every(value => value === 'NA'));
  assert.equal(entries[1][24], 'NA');
  for(const row of entries.slice(2)){
    assert.deepEqual(row.slice(19,24), ['SUPPLEMENT','3000','100','100','100']);
    assert.equal(row[24],entries[2][10]);
    assert.match(row[25],/^[a-f0-9]{64}$/);
    assert.match(row[26],/^[a-f0-9]{64}$/);
    assert.equal(row[27],'2');
  }
  assert.deepEqual(entries.slice(-3).map(e=>e[16]),Object.values(docs).slice(-3).map(f=>f.approvedDigest));
  assert.ok(entries.slice(-3).every(e=>e[28]==='STAGED_ONLY'));
  assert.equal(entries.slice(-3).reduce((sum,row)=>sum+Number(row[18]),0),Number(entries[2][20]));
  assert.doesNotMatch(audit,/SYN-POST|SYN-NEW|SYN-REV/);
  assert.doesNotMatch(audit,/SYN-PROVIDER|CLP\*|SYN-P,|SYN-ORIGINAL/);
  const download=panel.getByRole('button',{name:'Download correction audit'});
  for(const width of [320,1440]){
    await page.setViewportSize({width,height:900});
    assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(process.env.SCOPE_SHOTS)await panel.screenshot({path:process.env.SCOPE_SHOTS+'corrected-'+width+'.png'});
  }
  const [saved]=await Promise.all([page.waitForEvent('download'),download.click()]);
  assert.equal(await (await import('node:fs/promises')).readFile(await saved.path(),'utf8'),audit);
  await saved.delete();
  await verifyExportReceipt(db, task.taskId, audit, 2);
  await page.unroute('**/api/schedule-inbox');
  await open(other);
  assert.equal(await stageButton.count(), 0);
  const retries = await Promise.allSettled(
    [finance, other].map((actor) => workspace.command(actor, stage)),
  );
  assert.ok(retries.every((r) => r.status === 'rejected'));
  assert.equal((await db.query('SELECT * FROM local_correction_controls')).rowCount, 6);
  assert.equal((await db.query('SELECT * FROM local_correction_chains')).rowCount, 1);
  await assert.rejects(db.query('DELETE FROM local_correction_chains'));
  const result = await db.query(
    "SELECT adjustment,authorization_key FROM local_dispute_events WHERE decision='AUTHORIZE'",
  );
  assert.equal(result.rows.length, 1);
  assert.deepEqual(result.rows[0].adjustment, proof);
  assert.equal(result.rows[0].authorization_key.length, 64);
  assert.equal(
    (await db.query('SELECT * FROM local_schedule_steps WHERE delta_cents IS NOT NULL')).rowCount,
    0,
  );
}

// The original 835 reports $1, the bank settled $9 and the replacement prices
// at $30. Correct only the remittance. The $21 pricing gap is still unresolved.
export async function verifyRemittanceOnly(workspace, id, history, finance, other, appellant) {
  const original = 'SYN-PRIOR', payerControl = 'SYN-REMIT', trace = 'SYN-BANK';
  Object.assign(history.history[0], { claimId: original, payerControl, remit: 'ACKNOWLEDGED' });
  const files = {
    submittedReference: 'SYN-P', provider: 'SYN-PROVIDER', billed: 10000,
    original: remit('000000741', trace, 'SYN-P*1*100.00*1.00', payerControl),
    reversal: remit('000000742', 'SYN-R2', 'SYN-P*22*-100.00*-1.00', payerControl),
    subsequent: remit('000000743', 'SYN-N2', 'SYN-000009744*1*150.25*30.00', payerControl),
  };
  history.settlement = {
    original, expected: 900, acknowledged: true,
    bank: { trace, state: 'SETTLED', amount: 900 },
    report: { issues: [], evidence: { trace, paid: 100, payment: 100 } },
    posting: { original, trace, amount: 100, reference: 'SYN-POST2', verified: true },
    correctionFiles: files,
  };
  const wrong = await workspace.process(id, 1);
  assert.equal(wrong.evidence.exposure.adjustment.kind, 'CORRECT_835');
  assert.equal(wrong.evidence.exposure.chain, undefined);
  files.subsequent = remit('000000743', 'SYN-N2', 'SYN-000009744*1*150.25*9.00', payerControl);
  const task = await workspace.process(id, 1);
  assert.equal(task.evidence.exposure.chain.subsequent.amount, 900);
  const key = { taskId: task.taskId, fingerprint: task.fingerprint, confirmed: true };
  await workspace.command(finance, { ...key, action: 'RECORD', outcome: 'DISPUTE',
    dispute: { reason: 'REMITTANCE', amount: 800, deadline: '2099-01-01', reference: 'SYN-MISMATCH' } });
  const action = { ...key, requestId: task.taskId, action: 'ADJUSTMENT' };
  await workspace.command(appellant, { ...action, action: 'DISPUTE_DECISION',
    decision: 'APPEAL', sequence: 1, reference: 'SYN-APPEAL' });
  await workspace.command(finance, { ...action, decision: 'PROPOSE', sequence: 2, reference: 'SYN-FIX1' });
  const approve = { ...action, decision: 'AUTHORIZE', sequence: 3, reference: 'SYN-FIX2' };
  await assert.rejects(workspace.command(appellant, approve), /INDEPENDENT_REVIEW_REQUIRED/);
  await workspace.command(other, approve);
  const stage = { ...action, action: 'STAGE_CORRECTION', sequence: 4 };
  const attempts = await Promise.allSettled([finance, other].map(actor => workspace.command(actor, stage)));
  assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 1);
  const audit = await workspace.correctionExport(other, task.taskId);
  assert.match(audit, /,APPEAL,/);
  const links = audit.trim().split('\r\n').slice(-3).map(row => row.split(','));
  for(const row of links) {
    assert.equal(row[19], 'CORRECT_835');
    assert.deepEqual(row.slice(21,24), ['900','100','100']);
    assert.equal(row[28], 'STAGED_ONLY');
  }
  assert.equal(links.reduce((sum,row)=>sum+Number(row[18]),0),Number(links[0][21]));
  assert.deepEqual(links.map(row => row.slice(17,19)),
    [['ORIGINAL', '100'], ['REVERSAL', '-100'], ['SUBSEQUENT', '900']]);
  return task.taskId;
}

export async function verifyPostingOnly(workspace,id,history,finance,other,pricing,page,panel,db) {
  const original='SYN-POSTPRIOR', trace='SYN-POSTBANK';
  Object.assign(history.history[0],{claimId:original,payerControl:'SYN-POSTING',remit:'ACKNOWLEDGED'});
  const post={original,trace,amount:100,reference:'SYN-BEFORE',verified:true};
  history.settlement={original,expected:900,acknowledged:true,
    bank:{trace,state:'SETTLED',amount:900},
    report:{issues:[],evidence:{trace,paid:900,payment:900}},posting:post};
  const task=await workspace.process(id,1);
  assert.equal(task.evidence.exposure.adjustment.kind,'CORRECT_POSTING');
  const key={taskId:task.taskId,fingerprint:task.fingerprint,confirmed:true};
  await workspace.command(finance,{...key,action:'RECORD',outcome:'DISPUTE',
    dispute:{reason:'REMITTANCE',amount:800,deadline:'2099-01-01',reference:'SYN-POSTGAP'}});
  const action={...key,requestId:task.taskId,action:'ADJUSTMENT'};
  await workspace.command(finance,{...action,decision:'PROPOSE',sequence:1,reference:'SYN-POSTFIX'});
  await workspace.command(other,{...action,decision:'AUTHORIZE',sequence:2,reference:'SYN-POSTOK'});
  const confirm={...key,requestId:task.taskId,action:'CONFIRM_POSTING',sequence:3};
  await assert.rejects(workspace.command(finance,confirm));
  post.amount=900;
  for(const changes of [{},{reference:'SYN-AFTER',verified:false},{reference:'SYN-AFTER',trace:'OTHER'},
      {reference:'SYN-AFTER',amount:800}]) {
    history.settlement.posting={...post,...changes};
    const bad=await workspace.process(id,1);
    assert.equal(bad.evidence.exposure?.postingCandidate,undefined);
    await assert.rejects(workspace.command(finance,{...confirm,taskId:bad.taskId,fingerprint:bad.fingerprint}));
  }
  history.settlement.posting={...post,reference:'SYN-AFTER'};
  const fresh=await workspace.process(id,1);
  assert.equal(fresh.evidence.exposure.postingCandidate,task.taskId);
  assert.equal(fresh.evidence.exposure.adjustment.amount,2100);
  assert.equal(fresh.evidence.exposure.chain,undefined);
  const cmd={...confirm,taskId:fresh.taskId,fingerprint:fresh.fingerprint};
  await assert.rejects(workspace.command(finance,confirm));
  await assert.rejects(workspace.command(pricing,cmd));
  for(const changes of [{confirmed:false},{sequence:2},{requestId:fresh.taskId},{action:'STAGE_CORRECTION'}])
    await assert.rejects(workspace.command(finance,{...cmd,...changes}));
  await openScheduleQueue(page);
  await panel.locator('.schedule-row').filter({hasText:fresh.taskId.slice(0,8)}).click();
  const button=panel.getByRole('button',{name:'Confirm corrected posting'});
  await button.waitFor();
  assert.ok(await button.isDisabled());
  await panel.getByLabel(/I verified the corrected posting/).check();
  assert.ok(await button.isEnabled());
  for(const width of [320,1440]){
    await page.setViewportSize({width,height:900});
    assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(process.env.SCOPE_SHOTS)await panel.screenshot({path:process.env.SCOPE_SHOTS+'posting-'+width+'.png'});
  }
  const attempts=await Promise.allSettled([finance,other].map(actor=>workspace.command(actor,cmd)));
  assert.equal(attempts.filter(a=>a.status==='fulfilled').length,1);
  assert.equal((await workspace.process(id,1)).taskId,fresh.taskId);
  const row=(await workspace.inbox(finance)).rows.find(r=>r.taskId===fresh.taskId);
  const proof=row.disputes.at(-1).postingConfirmation;
  assert.ok(proof.current && proof.amount===900 && proof.reference==='SYN-AFTER');
  assert.equal(row.disputes.at(-1).staged,null);
  await assert.rejects(workspace.correctionExport(pricing,task.taskId));
  await verifyRestoredProof(db, workspace, finance, task.taskId, fresh.taskId, id, cmd);
  const csv=await workspace.correctionExport(finance,task.taskId);
  const records=csv.trim().split('\r\n').map(line=>line.split(','));
  await verifyExportReceipt(db, task.taskId, csv, 1);
  assert.equal(records.at(-1)[14],'CONFIRM_POSTING');
  assert.equal(records.at(-2)[23],'100');
  assert.equal(records.at(-1)[23],'900');
  assert.notEqual(records.at(-2)[26],records.at(-1)[26]);
  assert.ok(!csv.includes('SYN-AFTER')&&!csv.includes('STAGE_CORRECTION'));

  assert.equal((await db.query("SELECT count(*) FROM audit_events WHERE entity_id=$1 AND action='CONFIRM_POSTING' AND employee_role='finance'",[fresh.taskId])).rows[0].count,'1');
  await openScheduleQueue(page);
  await panel.locator('.schedule-row').filter({hasText:fresh.taskId.slice(0,8)}).click();
  await panel.getByText(/Finance must review a separate/).waitFor();
  assert.equal(await button.count(),0);
}

// Exercise both completed correction paths in the disposable database.
// An export refusal must also keep the inbox and subsequent processing on hold.
async function verifyRestoredProof(db, workspace, actor, request, current, receipt, command) {
  const posting = command.action === 'CONFIRM_POSTING';
  const [table, trigger, query] = posting
    ? ['local_posting_confirmations', 'preserve_posting_confirmation',
       'SELECT scope_key FROM local_posting_confirmations WHERE task_id=$1']
    : ['local_correction_controls', 'preserve_correction_controls',
       `SELECT c.scope_key FROM local_correction_controls c
        JOIN local_correction_chains q ON q.event_id=c.event_id
        JOIN local_dispute_events a ON a.event_id=q.authorization_id
        WHERE a.request_id=$1 LIMIT 1`];
  const key = (await db.query(query, [current])).rows[0].scope_key;
  const other = '2'.repeat(64);
  const change = (from, to) =>
    db.query(`UPDATE ${table} SET scope_key=$1 WHERE scope_key=$2`, [to, from]);
  await db.query(`ALTER TABLE ${table} DISABLE TRIGGER ${trigger}`);
  try {
    await change(key, other);
    await assert.rejects(workspace.correctionExport(actor, request),
      posting ? /INVALID_HISTORY/ : /INVALID_CONTROLS/);
    const blocked = (await workspace.inbox(actor)).rows.find(r => r.taskId === current);
    assert.equal(blocked.reason, 'VERIFY_DISPUTE_HISTORY');
    assert.deepEqual(blocked.disputes, []);
    assert.equal(blocked.exposure, undefined);
    await assert.rejects(workspace.process(receipt, 1), /UNVERIFIED_DISPUTE/);
    await assert.rejects(workspace.command(actor, command), /UNVERIFIED_DISPUTE/);
    if (posting) {
      const result = await db.query(
        'DELETE FROM local_posting_confirmations WHERE task_id=$1 RETURNING *', [current],
      );
      const row = result.rows[0];
      try {
        const orphan = (await workspace.inbox(actor)).rows.find(r => r.taskId === current);
        assert.equal(orphan.reason, 'VERIFY_DISPUTE_HISTORY');
        await assert.rejects(workspace.process(receipt, 1), /UNVERIFIED_DISPUTE/);
        await assert.rejects(workspace.command(actor, command), /UNVERIFIED_DISPUTE/);
      } finally {
        await db.query(
          'INSERT INTO local_posting_confirmations(event_id,authorization_id,task_id,scope_key) VALUES ($1,$2,$3,$4)',
          [row.event_id, row.authorization_id, row.task_id, row.scope_key],
        );
      }
    }
  } finally {
    await change(other, key);
    await db.query(`ALTER TABLE ${table} ENABLE TRIGGER ${trigger}`);
  }
  assert.equal((await workspace.process(receipt, 1)).taskId, current);
}

async function verifyExportReceipt(db, request, contents, expected) {
  const { rows } = await db.query(
    `SELECT id, employee_id, employee_role, export_revision, export_rows, export_sha256
       FROM audit_events WHERE entity='correction_export' AND entity_id=$1`, [request]);
  const lines = contents.trim().split('\r\n');
  assert.equal(rows.length, expected);
  for (const row of rows) {
    assert.ok(row.employee_id);
    assert.equal(row.employee_role, 'finance');
    assert.equal(row.export_revision, Number(lines.at(-1).split(',')[5]));
    assert.equal(row.export_rows, lines.length - 1);
    assert.equal(row.export_sha256, createHash('sha256').update(contents).digest('hex'));
    await assert.rejects(db.query('UPDATE audit_events SET export_rows=1 WHERE id=$1', [row.id]), /immutable/);
    await assert.rejects(db.query('DELETE FROM audit_events WHERE id=$1', [row.id]), /immutable/);
  }
  await assert.rejects(db.query(
    `INSERT INTO audit_events (actor,entity,entity_id,action)
     VALUES ('finance','correction_export',$1,'PREPARE_CORRECTION_AUDIT')`, [request]), /required/);
}
