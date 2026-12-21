import assert from 'node:assert/strict';

export async function verifyAdjustment({
  history,
  workspace,
  id,
  finance,
  pricing,
  other,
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
  await workspace.command(finance, propose);
  const decline = { ...propose, decision: 'DECLINE', sequence: 2, reference: 'SYN-REJECT' };
  await assert.rejects(workspace.command(finance, decline));
  await workspace.command(other, decline);
  await assert.rejects(
    workspace.command(other, {
      ...decline,
      sequence: 3,
      decision: 'AUTHORIZE',
      reference: 'SYN-AFTER',
    }),
  );
  await workspace.command(other, {
    ...decline,
    action: 'DISPUTE_DECISION',
    sequence: 3,
    decision: 'NO_CHANGE',
    reference: 'SYN-NONE',
  });
  history.settlement = snapshot;
  const task = await review();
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
    await page.reload();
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
  await send('AUTHORIZE', 'SYN-APPROVE');
  await panel.getByText(/Authorized for internal staging only/).waitFor();
  await assert.rejects(workspace.command(other, decision));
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
