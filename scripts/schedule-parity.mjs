// Replay the same archive and employee decisions without assistance in an
// independent database. Compare the business result separately from AI events.
import assert from 'node:assert/strict';
import { createScheduleStore, createReceiptStore, managedRuntime } from '@rez-claims/db';
import { managedTick } from '@rez-claims/worker';
import { browserSandbox } from './lab-db.mjs';
import { schedule } from './schedule-task-fixtures.mjs';

export async function verifyManualParity({
  settings,
  readVerifiedArchive,
  admin,
  pricing,
  initial,
  reviewed,
  events,
}) {
  return browserSandbox(async ({ url, db }) => {
    const receipts = createReceiptStore(url),
      schedules = createScheduleStore(url, 'synthetic-fixtures');
    let runtime;
    try {
      const assignment = settings.receipts[0];
      const { sha256 } = assignment;
      const bytes = await readVerifiedArchive(sha256);
      await receipts.record({
        sourceHash: sha256,
        sha256,
        size: bytes.length,
        archiveRef: sha256 + '.bin',
      });
      const id = (await receipts.list())[0].id;
      const profiles = [settings.profiles[0], settings.profiles[2]].map((p) => ({
        ...p,
        assistance: false,
      }));
      for (const [i, profile] of profiles.entries()) {
        const sid = await schedules.importProposal({
          ...schedule,
          version: profile.scheduleVersion,
          sourceSha256: profile.sourceSha256,
          status: 'PROPOSED',
          signedBy: null,
          entries: schedule.entries.slice(0, i + 1),
        });
        await db.query(
          "UPDATE fee_schedules SET status='SIGNED',signed_by='SYN-TEST' WHERE id=$1",
          [sid],
        );
      }
      runtime = managedRuntime(
        url,
        { profiles, receipts: [{ ...assignment, id }] },
        readVerifiedArchive,
      );
      const w = runtime.workspace;
      const tick = managedTick(runtime, receipts, { readVerifiedArchive });
      const activate = async (previous) => {
        const [choice] = (await w.inbox(admin)).choices;
        await w.command(admin, {
          action: 'ACTIVATE',
          previous,
          confirmed: true,
          fingerprint: choice.fingerprint,
        });
        await tick();
      };
      await activate(0);
      const row = async () => (await w.inbox(pricing)).rows[0];
      const first = await row();
      const selected = (await w.inbox(pricing, first.fingerprint)).rows[0];
      assert.equal(selected.archiveCheck, 'VERIFIED');
      assert.equal(selected.guidance, null);
      assert.equal(first.guidance, null);
      assert.deepEqual(first.rateEvidence, initial.rateEvidence);
      assert.deepEqual(first.amendment, initial.amendment);
      assert.deepEqual(first.lines, initial.lines);
      const base = ({ taskId, fingerprint }) => ({ taskId, fingerprint, confirmed: true });
      await w.command(pricing, { ...base(first), action: 'STEP', step: 'INSPECT' });
      await assert.rejects(
        w.command(pricing, { ...base(first), action: 'STEP', step: 'ACCEPT_GUIDANCE' }),
      );
      await w.command(pricing, { ...base(first), action: 'RECORD', outcome: 'REQUEST_EVIDENCE' });
      const waiting = await row();
      assert.equal(waiting.outcome, reviewed.outcome);
      const history = await db.query(
        "SELECT action,employee_id FROM audit_events WHERE entity='schedule_task' AND entity_id=$1 ORDER BY action",
        [first.taskId],
      );
      assert.equal(events.filter((e) => e.action === 'ACCEPT_GUIDANCE').length, 1);
      assert.deepEqual(
        history.rows,
        events
          .filter((e) => e.action !== 'ACCEPT_GUIDANCE')
          .sort((a, b) => a.action.localeCompare(b.action)),
      );
      await activate(1);
      const corrected = await row();
      assert.equal(corrected.reason, 'VERIFY_SCHEDULE');
      assert.equal(corrected.outcome, null);
      await w.command(pricing, {
        ...base(corrected),
        action: 'RECORD',
        outcome: 'CONFIRM_COMPARISON',
      });
      const closed = await row();
      assert.equal(closed.outcome, 'CONFIRM_COMPARISON');
      return { matches: closed.matches, outcome: closed.outcome, lines: closed.lines };
    } finally {
      await Promise.all([runtime?.close(), receipts.close(), schedules.close()]);
    }
  });
}
