import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { allowed, OpsCommand, paymentRegister } from '@rez-claims/contracts';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

for (const role of ['admin', 'reviewer', 'pricing', 'benefits', 'observer'])
  assert.equal(allowed(role, 'review_return'), false);
assert.ok(allowed('finance', 'review_return'));
await browserSandbox((lab) =>
  stage(lab, 1, async ({ store, worker, ids: [batch], rows: [first] }) => {
    const id = first.id;
    const read = async () => (await store.list(undefined, batch))[0];
    const claim = async () => (await read()).claims.find((c) => c.id === id);
    const move = async (action, extra = {}) =>
      store.command({ id, action, version: (await claim()).version, ...extra });
    const settlementReference = randomUUID();
    const returnReference = randomUUID();
    const amount = first.review.total;
    async function checkHold(attempt) {
      const before = await claim();
      const { rows: [source] } = await lab.db.query('SELECT canonical FROM local_claims WHERE id=$1', [id]);
      await lab.db.query(`UPDATE local_claims SET canonical=jsonb_set(canonical,'{lines,0,units}','"9"') WHERE id=$1`, [id]);
      try {
        await assert.rejects(attempt(), /SUBMISSION_MISMATCH/);
      } finally {
        await lab.db.query('UPDATE local_claims SET canonical=$2 WHERE id=$1', [id, source.canonical]);
      }
      assert.deepEqual(await claim(), before);
    }
    for (const action of ['approve', 'reserve', 'initiate']) {
      await checkHold(() => move(action));
      await move(action);
    }
    const settle = () =>
      move('settle', { bankReference: settlementReference, confirmedCents: amount });
    await move('settle', { bankReference: randomUUID(), confirmedCents: amount - 1 });
    // Change only the audit copy. The corresponding ledger entry remains intact.
    async function challenge(action, command) {
      const before = await claim();
      const change = async (from, to) =>
        assert.equal(
          (
            await lab.db.query(
              "UPDATE audit_events SET action=$3 WHERE entity='local_claim' AND entity_id=$1 AND action=$2",
              [id, from, to],
            )
          ).rowCount,
          1,
        );
      await change(action, 'MISSING');
      assert.equal((await claim()).bankIssue, true);
      await assert.rejects(command(), /BANK_EVIDENCE_MISMATCH/);
      assert.equal((await claim()).version, before.version);
      await change('MISSING', action);
      assert.equal((await claim()).bankIssue, undefined);
    }
    await challenge('INITIATE', settle);
    await challenge('BANK_MISMATCH', settle);
    await settle();
    await worker.tick();
    await move('acknowledge', {
      documentId: (await claim()).documents.find((d) => d.kind === '835').id,
      response: '999_ACCEPTED',
    });
    await challenge('SETTLE', () => move('reconcile'));
    const duplicate = await lab.db.query(
      `INSERT INTO audit_events(actor,entity,entity_id,action,at)
      SELECT actor,entity,entity_id,action,at FROM audit_events WHERE entity_id=$1 AND action='SETTLE' RETURNING id`,
      [id],
    );
    assert.equal(duplicate.rowCount, 1);
    await assert.rejects(move('reconcile'), /BANK_EVIDENCE_MISMATCH/);
    await lab.db.query('DELETE FROM audit_events WHERE id=$1', [duplicate.rows[0].id]);
    for (const [bad, restore] of [
      ["actor='unexpected'", "actor='local bank'"],
      [
        "employee_role='reviewer',employee_id=gen_random_uuid()",
        'employee_role=NULL,employee_id=NULL',
      ],
    ]) {
      const alter = (fields) =>
        lab.db.query(
          'UPDATE audit_events SET ' + fields + " WHERE entity_id=$1 AND action='SETTLE'",
          [id],
        );
      await alter(bad);
      assert.equal((await claim()).bankIssue, true);
      assert.ok(
        (await store.worklist({ kind: 'BANK_HISTORY_CONFLICT' })).items.some(
          (item) => item.claim === id,
        ),
      );
      await assert.rejects(store.registeredReport(batch), /BANK_EVIDENCE_MISMATCH/);
      await assert.rejects(move('reconcile'), /BANK_EVIDENCE_MISMATCH/);
      await alter(restore);
    }
    await move('reconcile');
    const paid = await claim();
    const cmd = OpsCommand.parse({
      action: 'review_return',
      id,
      version: paid.version,
      settlementReference,
      returnReference,
      amount,
    });
    await challenge('RECONCILE', settle);
    await assert.rejects(store.operate(cmd), /BANK_EVIDENCE_MISMATCH/);
    const postReturn = () => store.operate({
      action: 'return_payment',
      id,
      version: paid.version,
      reference: returnReference,
    });
    await assert.rejects(store.operate({
      action: 'return_payment', id, version: paid.version, reference: settlementReference,
    }), /REFERENCE_CONFLICT/);
    assert.deepEqual(await claim(), paid);
    await checkHold(postReturn);
    await postReturn();
    await assert.rejects(store.operate(cmd), /RETURN_REVIEW_CONFLICT/);
    await challenge('PAYMENT_RETURNED', settle);
    const returned = await claim();
    cmd.version = returned.version;
    for (const wrong of [
      { settlementReference: randomUUID() },
      { returnReference: randomUUID() },
      { amount: amount + 1 },
    ])
      await assert.rejects(store.operate({ ...cmd, ...wrong }), /BANK_EVIDENCE_MISMATCH/);
    const finance = { role: 'finance', employeeId: randomUUID() };
    await assert.rejects(store.operate(cmd, { ...finance, role: 'reviewer' }), /FORBIDDEN/);
    const access = (revoked) =>
      store.operate({ action: 'access', batch, role: 'payment_approver', revoked });
    await access(true);
    await assert.rejects(store.operate(cmd, finance), /FORBIDDEN/);
    await access(false);
    assert.deepEqual(await claim(), returned);
    await checkHold(postReturn);
    await checkHold(() => store.operate(cmd, finance));
    // Keep the bank and claim evidence intact but invalidate the opening ledger entry.
    const shift = (seconds) => lab.db.query(
      "UPDATE local_batches SET created_at=created_at + $2::int * interval '1 second' WHERE id=$1",
      [batch, seconds],
    );
    await shift(1);
    try {
      await assert.rejects(postReturn(), /LEDGER_CONFLICT/);
      await assert.rejects(settle(), /LEDGER_CONFLICT/);
      await assert.rejects(store.operate(cmd, finance), /LEDGER_CONFLICT/);
      assert.equal((await claim()).version, returned.version);
      assert.equal((await lab.db.query(
        "SELECT 1 FROM audit_events WHERE entity_id=$1 AND action='RETURN_REVIEWED'", [id],
      )).rowCount, 0);
    } finally {
      await shift(-1);
    }
    const outcomes = await Promise.allSettled([
      store.operate(cmd, finance),
      store.operate(cmd, { ...finance, employeeId: randomUUID() }),
    ]);
    assert.equal(outcomes.filter((x) => x.status === 'fulfilled').length, 1);
    const reviewed = await claim();
    assert.equal(reviewed.version, cmd.version + 1);
    assert.equal(reviewed.events.filter((e) => e.action === 'RETURN_REVIEWED').length, 1);
    assert.equal(reviewed.bankIssue, undefined);
    assert.deepEqual(reviewed.documents, paid.documents);
    const audit = await lab.db.query(
      "SELECT employee_id,employee_role FROM audit_events WHERE entity_id=$1 AND action='RETURN_REVIEWED'",
      [id],
    );
    assert.equal(audit.rowCount, 1);
    assert.equal(audit.rows[0].employee_role, 'finance');
    assert.ok(audit.rows[0].employee_id);
    await assert.rejects(
      store.operate({ ...cmd, version: reviewed.version }),
      /RETURN_REVIEW_CONFLICT/,
    );
    for (const action of ['initiate', 'reconcile', 'reserve']) await assert.rejects(move(action));
    const register = async () => paymentRegister(await read()).rows.find((r) => r.trace === id);
    const row = await register();
    assert.equal(row.paidCents, 0);
    assert.equal(row.outstandingCents, amount);
    assert.equal(row.returnedCents, amount);
    assert.equal(row.verification, 'Return reviewed · Unpaid');
    assert.ok(
      (await store.worklist({ kind: 'BANK_RETURN', hours: '0', page: '0' })).items.some(
        (item) => item.claim === id,
      ),
    );
    const replace = (ref) =>
      lab.db.query(
        "UPDATE local_events SET evidence_ref=$1 WHERE claim_id=$2 AND action='RETURN_REVIEWED'",
        [ref, id],
      );
    await replace(randomUUID());
    assert.equal((await claim()).bankIssue, true);
    assert.equal((await register()).verification, 'Needs verification');
    await replace(returnReference);
    assert.equal((await claim()).bankIssue, undefined);
    await lab.db.query(
      "UPDATE local_events SET action='REVIEW_MISSING' WHERE claim_id=$1 AND action='RETURN_REVIEWED'",
      [id],
    );
    assert.equal((await claim()).bankIssue, true);
    await lab.db.query(
      "UPDATE local_events SET action='RETURN_REVIEWED' WHERE claim_id=$1 AND action='REVIEW_MISSING'",
      [id],
    );
    assert.equal((await claim()).bankIssue, undefined);
    await lab.db.query("DELETE FROM audit_events WHERE entity_id=$1 AND action='RETURN_REVIEWED'", [
      id,
    ]);
    assert.equal((await claim()).bankIssue, true);
    console.log(
      'Finance review checked role, revocation, stale and concurrent decisions, mismatches, audit loss, full outstanding balance and retained 835.',
    );
  }),
);
