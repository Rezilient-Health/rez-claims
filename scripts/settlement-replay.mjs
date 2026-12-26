import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { sandbox } from './lab-db.mjs';
import { createScheduleTasks, createScheduleStore, createReceiptStore } from '@rez-claims/db';
import { register837, verifyTestControls } from '../apps/worker/dist/claimArchive.js';
import { file, library, policy, schedule } from './schedule-task-fixtures.mjs';
import { route } from './submission-fixtures.mjs';
await sandbox(async ({ url, db }) => {
  const receipts = createReceiptStore(url),
    schedules = createScheduleStore(url, 'synthetic-fixtures');
  const histories = new Map(),
    assignments = new Map(),
    files = new Map();
  const tasks = createScheduleTasks(url, library, async (id) => histories.get(id), assignments);
  const host = {
    route,
    profiles: [{ ...policy, replacementComparison: true, adjustmentReview: true }],
    readVerifiedArchive: async (hash) => files.get(hash),
  };
  const workspace = tasks.workspace(host);
  const actor = (role) => ({
    role,
    employeeId: randomUUID(),
    workspaceKey: randomUUID(),
    expiresAt: Date.now() + 240000,
  });
  try {
    const scheduleId = await schedules.importProposal({
      ...schedule,
      status: 'PROPOSED',
      signedBy: null,
    });
    await db.query("UPDATE fee_schedules SET status='SIGNED',signed_by='SYN-TEST' WHERE id=$1", [
      scheduleId,
    ]);
    const admin = actor('admin'),
      pricing = actor('pricing');
    await workspace.command(admin, {
      action: 'ACTIVATE',
      previous: 0,
      fingerprint: (await workspace.inbox(admin)).choices[0].fingerprint,
      confirmed: true,
    });
    for (const form of ['837P', '837I']) {
      const professional = form === '837P',
        original = 'SYN-OLD-' + form,
        payerControl = 'SYN-ORIGINAL-' + form;
      const first = 'SYN-00000093' + (professional ? '0' : '4') + '-A';
      const line = {
        control: first,
        service: professional ? '99213' : '99283',
        modifiers: [],
        date: '2026-12-08',
        location: professional ? '11' : '13',
        revenue: professional ? null : '0450',
        units: 1,
        billed: 9000,
      };
      const extra = professional ? 'SV1*HC:99213*50*UN*2***1' : 'SV2*0450*HC:99283*50*UN*2';
      const bytes = Buffer.from(
        file(form[3] + '-replace')
          .toString()
          .replace('SYN-ORIGINAL', payerControl)
          .replace('100.25***', '150.25***')
          .replace(
            /SE\*(25|27)\*/,
            'LX*2~' +
              extra +
              '~DTP*472*D8*20261208~REF*6R*NEW-B~SE*' +
              (professional ? 29 : 31) +
              '*',
          ),
      );
      const hash = (bytes) => createHash('sha256').update(bytes).digest('hex'),
        sha256 = hash(bytes);
      files.set(sha256, bytes);
      await receipts.record({
        sourceHash: sha256,
        sha256,
        size: bytes.length,
        archiveRef: sha256 + '.bin',
      });
      const id = (await receipts.list())[0].id;
      await register837(receipts, host, id, route);
      await verifyTestControls(receipts, host);
      const unpaidOriginal = {
        original,
        form,
        payerControl,
        billed: 14000,
        payment: 'NONE',
        remit: 'NONE',
        comparison: {
          stableControls: true,
          lines: [line, { ...line, control: 'OLD-C', billed: 5000 }],
        },
      };
      const snapshot = structuredClone(unpaidOriginal);
      assignments.set(id + '/1', { id, ordinal: 1, sha256, unpaidOriginal });
      const prior = {
        organization: policy.organization,
        group: policy.group,
        form,
        payerControl,
        verified: true,
        claimId: original,
        payment: 'NONE',
        remit: 'NONE',
      };
      histories.set(id, { history: [prior] });
      // Re-read the same archived submission under concurrent worker retries.
      const repeat = async () => {
        const current = await workspace.process(id, 1);
        for (const replayed of await Promise.all([
          workspace.process(id, 1),
          workspace.process(id, 1),
        ]))
          assert.equal(replayed.taskId, current.taskId);
        return current;
      };
      const unpaid = await repeat();
      assert.equal(unpaid.evidence.owner, 'pricing');
      assert.deepEqual(
        unpaid.evidence.replacement.changes.map((x) => [x.kind, x.allowed]),
        [
          ['Changed', 1000],
          ['Added', 2000],
          ['Removed', null],
        ],
      );
      const amount = professional ? 2600 : 3500,
        trace = 'SYN-' + form;
      histories.set(id, {
        history: [{ ...prior, payment: 'SETTLED', remit: 'ACKNOWLEDGED' }],
        settlement: {
          original,
          expected: amount,
          acknowledged: true,
          report: { issues: [], evidence: { trace, paid: amount, payment: amount } },
          bank: { state: 'SETTLED', trace, amount },
          posting: { original, trace, amount, verified: true, reference: 'SYN-POST' },
        },
      });
      // Submit from the unpaid screen before any worker refreshes the task.
      const command = {
        action: 'RECORD',
        taskId: unpaid.taskId,
        fingerprint: unpaid.fingerprint,
        outcome: 'CONFIRM_COMPARISON',
        confirmed: true,
      };
      await assert.rejects(workspace.command(pricing, command), /STALE_REVIEW/);
      const settledTask = await repeat();
      assert.equal(settledTask.evidence.owner, 'finance');
      const adjustment = settledTask.evidence.exposure.adjustment;
      assert.deepEqual(
        [adjustment.expected, adjustment.kind, adjustment.amount],
        [3000, professional ? 'SUPPLEMENT' : 'RECOVERY', Math.abs(3000 - amount)],
      );
      assert.notEqual(unpaid.taskId, settledTask.taskId);
      assert.equal(
        (await db.query('select count(*) from local_schedule_tasks where receipt_id=$1', [id]))
          .rows[0].count,
        '2',
      );
      assert.equal(
        (await db.query('select count(*) from local_ledger_entries')).rows[0].count,
        '0',
      );
      // A missing bank record cannot restore Pricing authority.
      const settled = histories.get(id);
      histories.set(id, { history: [prior] });
      const missing = await repeat();
      assert.equal(missing.evidence.owner, 'finance');
      assert.equal(missing.evidence.followup, 'VERIFY_PRIOR_FINANCES');
      assert.ok(!missing.evidence.replacement && !missing.evidence.exposure);
      histories.set(id, settled);
      const restored = await repeat();
      assert.deepEqual(restored.evidence.exposure.adjustment, adjustment);
      await assert.rejects(workspace.command(pricing, command), /STALE_REVIEW/);
      assert.equal(
        (await db.query('select count(*) from local_schedule_reviews')).rows[0].count,
        '0',
      );
      assert.equal(
        (await db.query('select count(*) from local_ledger_entries')).rows[0].count,
        '0',
      );
      assert.deepEqual(unpaidOriginal, snapshot);
      assert.equal(hash(bytes), sha256);
      console.log(
        form,
        'stale confirmation rejected before refresh and after recovery, Finance retained ownership through missing history',
      );
      console.log(
        form,
        'unpaid comparison, concurrent repeats, Finance',
        adjustment.kind,
        adjustment.amount,
        'cents, unchanged prior and no ledger entries',
      );
    }
  } finally {
    await Promise.all([tasks.close(), schedules.close(), receipts.close()]);
  }
});
