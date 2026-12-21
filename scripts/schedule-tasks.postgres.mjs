import { checkScheduleSource } from './schedule-source.mjs';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createReceiptStore, createScheduleTasks, createScheduleStore } from '@rez-claims/db';
import {
  reviewTest837,
  register837,
  verifyTestControls,
} from '../apps/worker/dist/claimArchive.js';
import { browserSandbox } from './lab-db.mjs';
import { route } from './submission-fixtures.mjs';
import { file, library, policy, schedule } from './schedule-task-fixtures.mjs';

await browserSandbox(async ({ url, db }) => {
  const receipts = createReceiptStore(url),
    schedules = createScheduleStore(url, 'synthetic-fixtures');
  let tasks = createScheduleTasks(url, library);
  try {
    const bytes = file('office');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    await receipts.record({
      sourceHash: sha256,
      sha256,
      size: bytes.length,
      archiveRef: sha256 + '.bin',
    });
    const id = (await receipts.list())[0].id;
    const archive = { readVerifiedArchive: async () => bytes };
    const run = (config, sign) => tasks.evaluate(id, 1, bytes, route, config, sign);
    await assert.rejects(run(policy), /CONTROL_REQUIRED/);
    await register837(receipts, archive, id, route);
    await verifyTestControls(receipts, archive);
    const ref = await schedules.importProposal({ ...schedule, status: 'PROPOSED', signedBy: null });
    const { task: draft } = await reviewTest837(tasks, receipts, archive, id, 1, policy);
    assert.equal((await run(policy)).taskId, draft.taskId);
    assert.equal(draft.evidence.gate.reason, 'SCHEDULE_NOT_SIGNED');
    await db.query("UPDATE fee_schedules SET status='SIGNED',signed_by='SYN-TEST' WHERE id=$1", [
      ref,
    ]);
    const current = await run(policy);
    assert.equal(current.revision, 2);
    assert.equal(current.evidence.gate.status, 'REVIEW_REQUIRED');
    assert.equal(current.evidence.gate.matches[0].allowedCents, 1000);
    const employee = { employeeId: randomUUID(), role: 'pricing' };
    const sign = ({ taskId, fingerprint }) => ({
      employee,
      review: { taskId, fingerprint, confirmed: true, outcome: 'CONFIRM_COMPARISON' },
    });
    await assert.rejects(run(policy, sign(draft)), /STALE_REVIEW/);
    await assert.rejects(
      run(policy, { ...sign(current), employee: { ...employee, role: 'reviewer' } }),
      /REVIEW_NOT_ALLOWED/,
    );
    const missing = sign(current);
    missing.review.confirmed = false;
    await assert.rejects(run(policy, missing), /REVIEW_NOT_ALLOWED/);
    const changed = Buffer.from(bytes);
    changed[110] ^= 1;
    await assert.rejects(
      tasks.evaluate(id, 1, changed, route, policy, sign(current)),
      /ARCHIVE_MISMATCH/,
    );
    const signed = await Promise.allSettled([
      run(policy, sign(current)),
      run(policy, sign(current)),
    ]);
    assert.equal(signed.filter((r) => r.status === 'fulfilled').length, 1);
    await tasks.close();
    tasks = createScheduleTasks(url, library);
    assert.equal((await run(policy)).outcome, 'CONFIRM_COMPARISON');
    const off = { ...policy, professional: false, revision: 2 };
    const held = await run(off);
    assert.equal(held.outcome, null);
    assert.equal(held.evidence.gate.reason, 'PROCESSING_DISABLED');
    await assert.rejects(run(policy), /STALE_POLICY/);
    await assert.rejects(run(off, sign(held)), /REVIEW_NOT_ALLOWED/);
    const fresh = await run({ ...policy, revision: 3 });
    await db.query('UPDATE fee_schedule_entries SET rate_cents=500 WHERE schedule_id=$1', [ref]);
    await assert.rejects(run({ ...policy, revision: 3 }, sign(fresh)), /STALE_REVIEW/);
    const audit = await db.query('SELECT employee_id,action FROM audit_events WHERE entity=$1', [
      'schedule_task',
    ]);
    assert.deepEqual(audit.rows, [
      { employee_id: employee.employeeId, action: 'CONFIRM_COMPARISON' },
    ]);
    await assert.rejects(db.query('DELETE FROM local_schedule_reviews'), /immutable/);
    assert.equal((await db.query('SELECT * FROM claim_jobs')).rowCount, 0);
    console.log(
      'Verified archive, flags, evidence revisions, concurrent confirmation, role, audit and restart passed.',
    );
  } finally {
    await Promise.all([tasks.close(), receipts.close(), schedules.close()]);
  }
});

await checkScheduleSource();
