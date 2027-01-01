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
  const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
  async function register(bytes) {
    const sha256 = hash(bytes);
    files.set(sha256, bytes);
    const prior = new Set((await receipts.list()).map((row) => row.id));
    assert.equal(await receipts.record({
      sourceHash: sha256, sha256, size: bytes.length, archiveRef: sha256 + '.bin',
    }), 'recorded');
    const added = (await receipts.list()).filter((row) => !prior.has(row.id));
    assert.equal(added.length, 1);
    const { id } = added[0];
    await register837(receipts, host, id, route);
    await verifyTestControls(receipts, host);
    return { id, sha256 };
  }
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
      const { id, sha256 } = await register(bytes);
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
      // A mismatched first read must not reserve the control. Test an unpaid
      // void separately because that route can otherwise offer confirmation.
      const voidControl = 'SYN-VOID-' + form;
      const { id: voidId, sha256: voidHash } = await register(
        Buffer.from(file(form[3] + '-void').toString().replace('SYN-ORIGINAL', voidControl)),
      );
      const voidOriginal = 'SYN-VOID-OLD-' + form;
      assignments.set(voidId + '/1', {
        id: voidId, ordinal: 1, sha256: voidHash,
        unpaidOriginal: { ...unpaidOriginal, original: voidOriginal, payerControl: voidControl },
      });
      const voidPrior = { ...prior, payerControl: voidControl, claimId: voidOriginal };
      for (const [receipt, record] of [[id, prior], [voidId, voidPrior]]) {
        histories.set(receipt, { history: [{ ...record, claimId: record.claimId + '-OTHER' }] });
        const conflict = await workspace.process(receipt, 1);
        assert.equal(conflict.evidence.followup, 'VERIFY_ORIGINAL');
        assert.equal(conflict.evidence.owner, 'reviewer');
        assert.ok(!conflict.evidence.unpaidVoid && !conflict.evidence.replacement);
        assert.equal((await workspace.process(receipt, 1)).taskId, conflict.taskId);
        assert.equal((await db.query(
          'SELECT task_id FROM local_original_links WHERE payer_control=$1', [record.payerControl],
        )).rowCount, 0);
        histories.set(receipt, { history: [record] });
      }
      const voidAssignment = assignments.get(voidId + '/1');
      assignments.set(voidId + '/1', { id: voidId, ordinal: 1, sha256: voidHash });
      const unlinked = await workspace.process(voidId, 1);
      assert.equal(unlinked.evidence.followup, 'VERIFY_ORIGINAL');
      assert.equal(unlinked.evidence.owner, 'reviewer');
      assert.ok(!unlinked.evidence.unpaidVoid);
      assignments.set(voidId + '/1', voidAssignment);
      const alignedVoid = await workspace.process(voidId, 1);
      assert.equal(alignedVoid.evidence.followup, 'CONFIRM_VOID');
      assert.equal(alignedVoid.evidence.unpaidVoid.original, voidOriginal);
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
        '3',
      );
      assert.equal(
        (await db.query('select count(*) from local_ledger_entries')).rows[0].count,
        '0',
      );
      // The history and bank can agree with each other but identify a different
      // claim than the archived assignment for this same payer control.
      const verified = histories.get(id);
      // Do not reuse an earlier settled comparison if later evidence is incomplete.
      for (const [state, remit, reason] of [
        ['PENDING', 'SENT', 'CHECK_PENDING_PAYMENT'],
        ['RETURNED', 'ACKNOWLEDGED', 'RECONCILE_RETURN'],
        ['SETTLED', 'SENT', 'AWAIT_ACKNOWLEDGMENT'],
        ['NONE', 'ACKNOWLEDGED', 'MATCH_BANK_TRACE'],
      ]) {
        const changed = structuredClone(verified);
        changed.history[0].payment = state;
        changed.history[0].remit = remit;
        changed.settlement.acknowledged = remit === 'ACKNOWLEDGED';
        changed.settlement.bank = state === 'NONE' ? null : { state, trace, amount };
        histories.set(id, changed);
        const { evidence } = await repeat();
        assert.equal(evidence.owner, 'finance');
        assert.equal(evidence.followup, reason);
        assert.equal(evidence.exposure.bank, state === 'NONE' ? null : state);
        assert.equal(evidence.exposure.paid, amount);
        assert.ok(!evidence.exposure.adjustment && !evidence.exposure.chain);
        assert.ok(!evidence.replacement && !evidence.unpaidVoid);
        await assert.rejects(workspace.command(pricing, command), /STALE_REVIEW/);
      }
      const conflicting = structuredClone(verified);
      const other = original + '-OTHER';
      conflicting.history[0].claimId = other;
      conflicting.settlement.original = other;
      conflicting.settlement.posting.original = other;
      histories.set(id, conflicting);
      const held = await workspace.process(id, 1);
      assert.equal(held.evidence.followup, 'VERIFY_ORIGINAL', form + ' conflicting original');
      assert.equal(held.evidence.owner, 'reviewer');
      assert.equal((await repeat()).taskId, held.taskId);
      assert.ok(!held.evidence.exposure && !held.evidence.replacement && !held.evidence.settlement);
      assert.deepEqual(held.evidence.gate.matches, []);
      histories.set(id, verified);
      assert.deepEqual((await repeat()).evidence.exposure.adjustment, adjustment);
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
        'conflicting originals held on receipt and settlement, stale confirmation rejected before refresh and after recovery, Finance retained ownership through missing history',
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
