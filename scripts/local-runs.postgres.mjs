import '../packages/db/tests/guard.mjs';
import { randomUUID } from 'node:crypto';
import { readdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserSandbox } from './lab-db.mjs';
import { LocalCommand, paymentRegister } from '@rez-claims/contracts';
import { createLocalClaims } from '@rez-claims/db';
import { claimsAdapter } from '../packages/db/dist/claimsAdapter.js';
import { PrismaClient } from '../packages/db/dist/generated/prisma/client.js';
import { localRuns } from '../apps/worker/dist/localRuns.js';

for (const trigger of ['INITIATION', 'SETTLEMENT'])
  test('14 synthetic claims through local worker, review and bank / ' + trigger, () =>
    browserSandbox((lab) => exerciseRun(lab, trigger)));

async function exerciseRun({ url, db, root }, trigger) {
  const store = createLocalClaims(url);
  let worker = await localRuns(url, root);
  const id = randomUUID();
  try {
    const work = async (kind = 'ALL', hours = '0', page = '0') =>
      store.worklist({ kind, hours, page });
    const flagged = async (kind, claim = null) =>
      (await work(kind)).items.some((i) => i.batch === id && i.claim === claim);
    const get = async () => (await store.list()).find((r) => r.id === id);
    const start = { action: 'start', id, empty: trigger === 'SETTLEMENT', trigger };
    await store.command(start);
    await store.command(start);
    await worker.tick();
    const source = join(root, 'rehearsal', 'inbound', id + '-professional.json');
    const saved = await readFile(source);
    // Corrupt a generated input before the stable poll. No archive or claim can be accepted.
    await writeFile(source, 'unexpected fixture');
    await worker.tick();
    const stopped = await get();
    assert.equal(stopped.problem, 'ARCHIVE_FAILED');
    assert.equal(stopped.failureStage, 'SOURCE_CHECK');
    assert.ok(await flagged('RUN_STOPPED'));
    assert.equal((await get()).claims.length, 0);
    await writeFile(source, saved);
    await store.command({ action: 'retry', id });
    await worker.tick();
    await worker.tick();
    const batch = await get();
    assert.equal(batch.failureStage, null);
    assert.ok(!(await flagged('RUN_STOPPED')));
    const first = await work(),
      second = await work('ALL', '0', '1');
    assert.equal(first.total, 11);
    assert.equal(first.items.length, 10);
    assert.equal(second.items.length, 1);
    assert.equal(new Set([...first.items, ...second.items].map((r) => r.claim)).size, 11);
    assert.equal((await work('HELD')).total, 6);
    assert.equal((await work('REVIEW', '24')).total, 0);
    assert.equal((await store.list(undefined, id))[0].id, id);
    assert.deepEqual(await store.list(undefined, randomUUID()), []);
    assert.ok(!JSON.stringify(first).includes('receipt'));
    assert.equal(batch.ready, true);
    assert.equal(batch.claims.length, 14);
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM local_claims c JOIN claim_jobs j ON j.id=c.job_id WHERE batch_id=$1 AND j.status='DONE'",
          [id],
        )
      ).rows[0].n,
      11,
    );
    const links = async () =>
      (
        await db.query(
          'SELECT id,receipt_id,job_id FROM local_claims WHERE batch_id=$1 ORDER BY id',
          [id],
        )
      ).rows;
    const original = await links();
    const alertRow = (await get()).claims.find((c) => c.scenario === 'unlisted');
    await db.query(
      "UPDATE local_events SET at=now()-interval '10 minutes' WHERE claim_id=$1 AND revision=0",
      [alertRow.id],
    );
    const alerts = await store.alerts({ review: '5' });
    assert.ok(alerts.rows.some((i) => i.kind === 'Review overdue' && i.claim === alertRow.id));
    assert.ok(!(await store.alerts({ review: '60' })).rows.some((i) => i.claim === alertRow.id));
    await assert.rejects(store.alerts({ review: '0' }));
    const newer = Array.from({ length: 10 }, () => randomUUID());
    try {
      await db.query(
        "INSERT INTO local_batches(id,trigger_at,created_at,ready,opening_cents) SELECT unnest($1::uuid[]),'SETTLEMENT',now()+interval '1 day',true,0",
        [newer],
      );
      const recent = await store.list();
      assert.ok(recent.every((row) => newer.includes(row.id)));
      const earlier = await store.list(recent.at(-1).id);
      assert.ok(earlier.some((row) => row.id === id));
      assert.ok(earlier.every((row) => !newer.includes(row.id)));
    } finally {
      await db.query('DELETE FROM local_batches WHERE id=ANY($1::uuid[])', [newer]);
    }
    // Simulate losing the batch completion marker after pricing commits.
    await db.query('UPDATE local_batches SET ready=false WHERE id=$1', [id]);
    await worker.tick();
    assert.deepEqual(await links(), original);
    assert.equal((await get()).ready, true);
    const getCase = async (scenario) => (await get()).claims.find((c) => c.scenario === scenario);
    const expected = {
      professional: 12500,
      facility: 40000,
      'multi-line': 15000,
      'multi-unit': 25000,
      modifier: 15000,
    };
    for (const [scenario, total] of Object.entries(expected)) {
      const c = await getCase(scenario);
      assert.equal(c.claim, 'REVIEW', scenario);
      assert.equal(c.review.total, total, scenario);
      assert.ok(c.review.eligible);
    }
    const rejected = {
      'bad-isa': 'INVALID_ISA',
      'reused-control': 'REUSED_CONTROL',
      'exact-duplicate': 'EXACT_DUPLICATE',
    };
    const held = {
      unlisted: 'CODE_NOT_ON_SCHEDULE',
      'possible-duplicate': 'POTENTIAL_DUPLICATE',
      'unknown-provider': 'PROVIDER_NOT_ON_LIST',
      ineligible: 'NOT_ELIGIBLE_ON_DOS',
      'below-rate': 'BILLED_LESS_THAN_ALLOWED',
      'zero-pay': 'ZERO_PAY_REVIEW',
    };
    for (const [name, reason] of Object.entries({ ...held, ...rejected })) {
      const row = await getCase(name);
      assert.equal(row.claim, name in rejected ? 'REJECTED' : 'HELD', name);
      assert.ok(row.reasons.includes(reason), name);
      await assert.rejects(store.command({ action: 'approve', id: row.id, version: row.version }));
      assert.ok(!row.documents.some((d) => d.kind === '835'));
    }
    const update = async (scenario, operation, owner) => {
      const { id, version } = await getCase(scenario);
      return store.command({
        action: 'review_update',
        id,
        version,
        owner,
        operation,
        ...(operation === 'RETURN' && { confirmedReview: 'CLAIM_EVIDENCE' }),
        note: 'Synthetic evidence checked',
      });
    };
    await update('unlisted', 'ESCALATE', 'PRICING');
    await update('unlisted', 'NOTE', 'PRICING');
    assert.ok((await work('ESCALATED')).items.some((r) => r.scenario === 'unlisted'));
    await update('unlisted', 'RETURN', 'REVIEWER');
    const retained = await getCase('unlisted');
    assert.equal(retained.claim, 'HELD');
    assert.equal(retained.updates.length, 3);
    assert.ok(retained.reasons.includes('CODE_NOT_ON_SCHEDULE'));
    const row = await getCase('professional');
    const assign = {
      action: 'review_update',
      id: row.id,
      version: row.version,
      owner: 'REVIEWER',
      operation: 'ASSIGN',
      note: 'Synthetic case',
    };
    const race = await Promise.allSettled([store.command(assign), store.command(assign)]);
    assert.equal(race.filter((x) => x.status === 'fulfilled').length, 1);
    await update('professional', 'ESCALATE', 'BENEFITS');
    await assert.rejects(
      store.command({
        action: 'approve',
        id: row.id,
        version: (await getCase('professional')).version,
      }),
      /ESCALATED/,
    );
    await update('professional', 'RETURN', 'REVIEWER');
    const reference = randomUUID();
    const move = async (action, scenario = 'professional') => {
      const c = await getCase(scenario);
      const request = { action, id: c.id, version: c.version };
      if (action === 'settle') {
        const confirmation = {
          ...request,
          confirmedCents: c.review.total,
          bankReference: reference,
        };
        if (scenario !== 'professional') {
          await assert.rejects(store.command(confirmation), /REFERENCE_CONFLICT/);
          confirmation.bankReference = randomUUID();
        }
        await store.command(confirmation);
        await store.command(confirmation);
        await assert.rejects(
          store.command({ ...confirmation, confirmedCents: 0 }),
          /REFERENCE_CONFLICT/,
        );
      } else await store.command(request);
    };
    const revoke = (role, flag) =>
      db.query('UPDATE local_roles SET revoked=$3 WHERE batch_id=$1 AND role=$2', [id, role, flag]);
    await revoke('reviewer', true);
    await store.command(start);
    await assert.rejects(move('resolve', 'possible-duplicate'), /FORBIDDEN/);
    await assert.rejects(move('approve'), /FORBIDDEN/);
    await revoke('reviewer', false);
    const priorClaim = await getCase('professional');
    const heldClaim = await getCase('possible-duplicate');
    assert.equal(heldClaim.duplicateOf, priorClaim.id);
    assert.equal((await getCase('exact-duplicate')).duplicateOf, priorClaim.id);
    assert.equal((await getCase('facility')).duplicateOf, undefined);
    const replaceReference = (reference) =>
      db.query(
        "UPDATE local_claims SET canonical=jsonb_set(canonical,'{claimReference}',to_jsonb($1::text)) WHERE id=$2",
        [reference, priorClaim.id],
      );
    await replaceReference('SYN-CHANGED');
    assert.equal((await getCase('possible-duplicate')).duplicateOf, undefined);
    await assert.rejects(move('resolve', 'possible-duplicate'), /DUPLICATE_EVIDENCE_MISMATCH/);
    assert.equal((await getCase('possible-duplicate')).version, heldClaim.version);
    await replaceReference(priorClaim.submission.claimReference);
    await move('resolve', 'possible-duplicate');
    const resolved = await getCase('possible-duplicate');
    assert.equal(resolved.duplicateOf, priorClaim.id);
    const changeEvidence = (receipt) =>
      db.query("UPDATE local_events SET evidence_ref=$1 WHERE claim_id=$2 AND action='RESOLVE'", [
        receipt,
        resolved.id,
      ]);
    await changeEvidence(priorClaim.receipt);
    assert.equal((await getCase('possible-duplicate')).duplicateOf, undefined);
    await assert.rejects(move('approve', 'possible-duplicate'), /DUPLICATE_EVIDENCE_MISMATCH/);
    await changeEvidence(resolved.receipt);
    assert.equal(resolved.events.at(-1).evidence_ref, resolved.receipt);
    assert.equal(resolved.events.at(-1).resolution, 'DISTINCT_SYNTHETIC_ENCOUNTER');
    assert.equal((await getCase('possible-duplicate')).claim, 'REVIEW');
    await assert.rejects(move('initiate'));
    const c = await getCase('professional');
    assert.equal(c.submission.type, '837P');
    assert.ok(!('memberId' in c.submission));
    assert.equal(c.submission.billedCents, 30000);
    const command = { action: 'approve', id: c.id, version: c.version };
    assert.equal(LocalCommand.safeParse({...command, action:'deny'}).success, false);
    // A one-cent transfer preserves both line equations and all claim totals.
    // Approval must still agree with each pinned rate.
    const multi = await getCase('multi-line');
    const shifted = structuredClone(multi.review);
    for (const [index, delta] of [[0,-1],[1,1]]) {
      shifted.lines[index].paid += delta;
      shifted.lines[index].adjustment -= delta;
    }
    assert.equal(shifted.lines.reduce((sum,line)=>sum+line.paid,0), multi.review.total);
    await db.query('UPDATE local_claims SET review=$2 WHERE id=$1',[multi.id,shifted]);
    await assert.rejects(store.command({action:'approve', id:multi.id, version:multi.version}), /REPRICE_REQUIRED/);
    const blocked = await getCase('multi-line');
    assert.equal(blocked.version,multi.version);
    assert.equal(blocked.claim,'REVIEW');
    assert.equal(blocked.payment,'NONE');
    assert.equal(blocked.remit,'NONE');
    await db.query('UPDATE local_claims SET review=$2 WHERE id=$1',[multi.id,multi.review]);
    const altered = structuredClone(c.review);
    altered.total--;
    altered.lines[0].paid--;
    altered.lines[0].adjustment++;
    const replaceReview = async (review) =>
      db.query('UPDATE local_claims SET review=$2 WHERE id=$1', [c.id, review]);
    await replaceReview(altered);
    await assert.rejects(store.command(command), /REPRICE_REQUIRED/);
    assert.equal((await getCase('professional')).version, c.version);
    // Removing evidence must never downgrade verification to a totals-only comparison.
    const incomplete = structuredClone(c.review);
    delete incomplete.evidence;
    await replaceReview(incomplete);
    await assert.rejects(store.command(command), /REPRICE_REQUIRED/);
    incomplete.lines[0].hold = 'AMBIGUOUS_CODE_MATCH';
    await replaceReview(incomplete);
    await assert.rejects(store.command(command), /REPRICE_REQUIRED/);
    assert.equal((await getCase('professional')).version, c.version);
    await replaceReview(c.review);
    const results = await Promise.allSettled([store.command(command), store.command(command)]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    await assert.rejects(store.command({ ...start, empty: !start.empty }));
    const result = async () =>
      (
        await db.query(
          "SELECT amount,consumed_at FROM local_events WHERE claim_id=$1 AND action='APPROVE'",
          [c.id],
        )
      ).rows;
    assert.deepEqual(await result(), [{ amount: 12500, consumed_at: null }]);
    const setReasons = (values) =>
      db.query('UPDATE local_claims SET reasons=$2 WHERE id=$1', [c.id, values]);
    await setReasons(['ZERO_PAY_REVIEW']);
    await assert.rejects(move('reserve'), /REVIEW_BLOCKED/);
    assert.equal((await getCase('professional')).payment, 'NONE');
    await setReasons([]);
    await revoke('payment_approver', true);
    await assert.rejects(move('reserve'), /FORBIDDEN/);
    assert.equal((await getCase('professional')).payment, 'NONE');
    await revoke('payment_approver', false);
    if (start.empty) {
      await move('reserve');
      const waiting = await getCase('professional');
      assert.ok(await flagged('AWAITING_FUNDS', waiting.id));
      assert.equal(paymentRegister(await get()).outstanding, 12500);
      assert.ok((await store.alerts({})).rows.some((a) => a.kind === 'Funding wait'));
      assert.equal(waiting.payment, 'AWAITING_FUNDS');
      assert.equal(waiting.remit, 'NONE');
      await assert.rejects(move('initiate'));
      await assert.rejects(move('reserve'));
      assert.equal((await result())[0].consumed_at, null);
      const opening = async () => (await db.query(
        'SELECT entries, funded, available FROM local_ledger_balances WHERE batch_id=$1', [id])).rows[0];
      assert.deepEqual(await opening(), { entries: '0', funded: '0', available: '0' });
      await move('replenish');
      await assert.rejects(move('replenish'));
      assert.deepEqual(await opening(), { entries: '1', funded: '500000', available: '500000' });
    }
    await move('reserve');
    assert.ok((await result())[0].consumed_at);
    await assert.rejects(move('reserve'));
    // A restored result can have the right amounts and actors but the wrong decision order.
    const reserved = await getCase('professional');
    const approvalRevision = reserved.events.find((e) => e.action === 'APPROVE').revision;
    const setApprovalRevision = (revision) =>
      db.query("UPDATE local_events SET revision=$2 WHERE claim_id=$1 AND action='APPROVE'", [c.id, revision]);
    await setApprovalRevision(reserved.version + 1);
    await assert.rejects(move('initiate'), /BANK_EVIDENCE_MISMATCH|INVALID_RESULT/);
    await setApprovalRevision(approvalRevision);
    const setApprovalAmount = (amount) =>
      db.query("UPDATE local_events SET amount=$2 WHERE claim_id=$1 AND action='APPROVE'", [c.id, amount]);
    for (const amount of [null, 12499]) {
      await setApprovalAmount(amount);
      assert.equal(await flagged('INITIATE', c.id), false);
      assert.equal(await flagged('APPROVAL_AUDIT_CONFLICT', c.id), true);
      await assert.rejects(move('initiate'), /INVALID_RESULT|BANK_EVIDENCE_MISMATCH/);
    }
    const blockedPayout = await getCase('professional');
    assert.equal(blockedPayout.version, reserved.version);
    assert.equal(blockedPayout.payment, 'RESERVED');
    assert.equal(blockedPayout.remit, 'NONE');
    assert.ok(!blockedPayout.events.some((e) => e.action === 'INITIATE'));
    await setApprovalAmount(12500);
    assert.equal(await flagged('INITIATE', c.id), true);
    await move('initiate');
    const initiated = await getCase('professional');
    const mismatch = {
      action: 'settle',
      id: initiated.id,
      version: initiated.version,
      bankReference: randomUUID(),
      confirmedCents: 12499,
    };
    await setApprovalAmount(null);
    await assert.rejects(store.command(mismatch), /BANK_EVIDENCE_MISMATCH/);
    assert.equal((await getCase('professional')).version, initiated.version);
    await setApprovalAmount(12500);
    await store.command(mismatch);
    await store.command(mismatch);
    const pending = await getCase('professional');
    assert.ok(await flagged('BANK_MISMATCH', pending.id));
    assert.equal(paymentRegister(await get()).reserved, 12500);
    assert.equal(paymentRegister(await get()).exceptions, 1);
    assert.ok((await store.alerts({})).rows.some((a) => a.kind === 'Bank mismatch'));
    assert.equal(pending.payment, 'INITIATED');
    assert.equal(pending.events.at(-1).action, 'BANK_MISMATCH');
    await assert.rejects(move('reconcile'));
    assert.equal(
      (await getCase('professional')).remit,
      trigger === 'INITIATION' ? 'READY' : 'NONE',
    );
    await worker.close();
    worker = await localRuns(url, root);
    await worker.tick();
    if (trigger === 'SETTLEMENT') {
      await move('settle');
      await worker.tick();
    }
    await assert.rejects(move('reconcile'));
    const sent = await getCase('professional');
    const ack = {
      action: 'acknowledge',
      id: sent.id,
      version: sent.version,
      documentId: sent.documents.find((d) => d.kind === '835').id,
      response: '999_ACCEPTED',
    };
    await assert.rejects(store.command({ ...ack, documentId: randomUUID() }), /UNMATCHED_RESPONSE/);
    await store.command(ack);
    await store.command(ack);
    await assert.rejects(
      store.command({ ...ack, response: 'TA1_REJECTED' }),
      /CONFLICTING_RESPONSE/,
    );
    if (trigger === 'INITIATION') {
      assert.equal((await getCase('professional')).payment, 'INITIATED');
      await assert.rejects(move('reconcile'));
      await move('settle');
    }
    assert.ok(await flagged('RECONCILE', c.id));
    await move('reconcile');
    assert.ok(!(await flagged('RECONCILE', c.id)));
    assert.ok(!(await flagged('BANK_MISMATCH', c.id)));
    await worker.tick();
    const done = await getCase('professional');
    assert.equal(done.documents.find((d) => d.kind === '835').summary.amount, 12500);
    assert.equal(done.payment, 'RECONCILED');
    assert.equal(done.remit, 'ACKNOWLEDGED');
    assert.equal(done.events.filter((e) => e.action === 'SETTLE').length, 1);
    const out = join(root, 'rehearsal', 'outbound');
    assert.equal((await readdir(out)).length, 27);
    const doc = done.documents.find((d) => d.kind === '835');
    const actual = JSON.parse(await readFile(join(out, doc.id + '.json'), 'utf8'));
    assert.equal(actual.amount, 12500);
    assert.equal(actual.trace, c.id);
    for (const action of ['approve', 'reserve', 'initiate', 'settle'])
      await move(action, 'multi-unit');
    await worker.tick();
    const rejectedClaim = await getCase('multi-unit');
    const reject = {
      action: 'acknowledge',
      id: rejectedClaim.id,
      version: rejectedClaim.version,
      documentId: rejectedClaim.documents.find((d) => d.kind === '835').id,
      response: trigger === 'INITIATION' ? 'TA1_REJECTED' : '999_REJECTED',
    };
    await assert.rejects(
      store.command({ ...reject, documentId: ack.documentId }),
      /UNMATCHED_RESPONSE/,
    );
    await store.command(reject);
    assert.ok(await flagged('RESPONSE_REJECTED', rejectedClaim.id));
    assert.equal((await getCase('multi-unit')).remit, 'REJECTED');
    await assert.rejects(move('reconcile', 'multi-unit'));
    const declined = await getCase('multi-unit');
    const investigation = {
      ...reject,
      action: 'review_rejection',
      version: declined.version,
      digest: declined.documents.find((d) => d.id === reject.documentId).sha256,
    };
    const admin = { role: 'admin', employeeId: randomUUID() };
    await assert.rejects(store.operate(investigation, { ...admin, role: 'finance' }), /FORBIDDEN/);
    for (const change of [
      { digest: '0'.repeat(64) },
      { documentId: randomUUID() },
      { response: reject.response === 'TA1_REJECTED' ? '999_REJECTED' : 'TA1_REJECTED' },
    ])
      await assert.rejects(
        store.operate({ ...investigation, ...change }, admin),
        /RESPONSE_EVIDENCE_MISMATCH/,
      );
    const attempts = await Promise.allSettled([
      store.operate(investigation, admin),
      store.operate(investigation, admin),
    ]);
    assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1);
    const investigated = await getCase('multi-unit');
    assert.equal(investigated.version, declined.version + 1);
    assert.equal(investigated.payment, 'SETTLED');
    assert.equal(investigated.remit, 'REJECTED');
    assert.ok(!investigated.responseIssue);
    assert.deepEqual(investigated.documents, declined.documents);
    assert.deepEqual(investigated.events.slice(0, -1), declined.events);
    const investigationEvent = investigated.events.at(-1);
    assert.equal(investigationEvent.action, reject.response.split('_')[0] + '_REJECTION_REVIEWED');
    assert.equal(investigationEvent.evidence_ref, investigation.documentId);
    await assert.rejects(
      store.operate({ ...investigation, version: investigated.version }, admin),
      /REJECTION_REVIEW_CONFLICT/,
    );
    await assert.rejects(move('reconcile', 'multi-unit'));
    const auditKey = [declined.id, investigationEvent.action];
    const audit = await db.query(
      'SELECT employee_role,employee_id FROM audit_events WHERE entity_id=$1 AND action=$2',
      auditKey,
    );
    assert.deepEqual(audit.rows, [{ employee_role: 'admin', employee_id: admin.employeeId }]);
    await db.query('UPDATE local_events SET evidence_ref=$3 WHERE claim_id=$1 AND action=$2', [
      ...auditKey,
      randomUUID(),
    ]);
    assert.ok((await getCase('multi-unit')).responseIssue);
    await db.query('UPDATE local_events SET evidence_ref=$3 WHERE claim_id=$1 AND action=$2', [
      ...auditKey,
      investigation.documentId,
    ]);
    await db.query(
      "UPDATE audit_events SET employee_role='finance' WHERE entity_id=$1 AND action=$2",
      auditKey,
    );
    assert.ok((await getCase('multi-unit')).responseIssue);
    await db.query(
      "UPDATE audit_events SET employee_role='admin' WHERE entity_id=$1 AND action=$2",
      auditKey,
    );
    assert.ok(!(await getCase('multi-unit')).responseIssue);
    // Simulate losing a publication confirmation and finding different bytes at its destination.
    await db.query(
      "UPDATE local_documents SET sent_at=NULL,sha256=NULL WHERE kind='999' AND claim_id=$1",
      [c.id],
    );
    const otherDoc = done.documents.find((d) => d.kind === '999');
    // Simulate loss of the entire atomic confirmation in this disposable fixture.
    await db.query(
      "DELETE FROM audit_events WHERE entity='local_document' AND entity_id=$1 AND action='LOCAL_PUBLICATION'",
      [otherDoc.id],
    );
    const conflict = join(out, otherDoc.id + '.json');
    await rename(conflict, join(root, 'original'));
    await writeFile(conflict, 'conflict');
    await worker.tick();
    assert.equal(
      (await getCase('professional')).documents.find((d) => d.kind === '999').failed,
      true,
    );
    assert.equal(await readFile(conflict, 'utf8'), 'conflict');
    await rename(join(root, 'original'), conflict);
    await worker.tick();
    assert.equal(
      (await getCase('professional')).documents.find((d) => d.kind === '999').sent,
      true,
    );
    // Force a failed final lease in the isolated DB. It must not stall the rest of this batch.
    const victim = await getCase('facility');
    await db.query('DELETE FROM local_events WHERE claim_id=$1 AND revision=1', [victim.id]);
    await db.query(
      "UPDATE local_claims SET claim_state='QUEUED',review=NULL,version=0 WHERE id=$1",
      [victim.id],
    );
    await db.query(
      "UPDATE claim_jobs SET status='RUNNING',attempts=max_attempts,lease=gen_random_uuid(),locked_by=gen_random_uuid(),locked_at=now()-interval '1 hour' WHERE id=(SELECT job_id FROM local_claims WHERE id=$1)",
      [victim.id],
    );
    await db.query('UPDATE local_batches SET ready=false WHERE id=$1', [id]);
    await worker.tick();
    await worker.tick();
    assert.equal((await get()).ready, true);
    assert.deepEqual((await getCase('facility')).reasons, ['JOB_EXHAUSTED']);
    await assert.rejects(move('approve', 'facility'));
  } finally {
    await worker.close();
    await store.close();
  }
}

test('overlapping transaction queries stay ordered and recover after rollback', async (t) => {
  const db = new PrismaClient({ adapter: claimsAdapter(process.env.DATABASE_URL) });
  t.after(() => db.$disconnect());
  await assert.rejects(db.$transaction(async (tx) => {
    await tx.$executeRaw`CREATE TEMP TABLE synthetic_order (seq int PRIMARY KEY) ON COMMIT DROP`;
    const outcomes = await Promise.allSettled([
      tx.$executeRaw`INSERT INTO synthetic_order VALUES (1)`,
      tx.$queryRaw`SELECT seq FROM synthetic_order`,
      tx.$executeRaw`INSERT INTO synthetic_order VALUES (1)`,
    ]);
    assert.deepEqual(outcomes.map((r) => r.status), ['fulfilled', 'fulfilled', 'rejected']);
    assert.deepEqual(outcomes[1].value, [{ seq: 1 }]);
    assert.match(outcomes[2].reason.message, /23505/);
    await assert.rejects(tx.$executeRaw`INSERT INTO synthetic_order VALUES (2)`,
      /25P02/);
    throw Error('ROLLBACK_SYNTHETIC_ORDER');
  }), /ROLLBACK_SYNTHETIC_ORDER/);
  const recovered = await db.$transaction((tx) => Promise.all([
    tx.$queryRaw`SELECT 1 AS seq`,
    tx.$queryRaw`SELECT 2 AS seq`,
    tx.$queryRaw`SELECT 3 AS seq`,
  ]));
  assert.deepEqual(recovered, [[{ seq: 1 }], [{ seq: 2 }], [{ seq: 3 }]]);
});
