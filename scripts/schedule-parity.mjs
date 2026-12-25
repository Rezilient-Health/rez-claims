// Replay the same archive and employee decisions without assistance in an
// independent database. Compare the business result separately from AI events.
import assert from 'node:assert/strict';
import { createScheduleStore, createReceiptStore, managedRuntime } from '@rez-claims/db';
import { managedTick } from '@rez-claims/worker';
import { browserSandbox } from './lab-db.mjs';
import { schedule } from './schedule-task-fixtures.mjs';

// Compare the final signed decision independently of its displayed outcome.
// The two databases allocate different task and event IDs.
async function signedReview(db, row, pricing, action) {
  const { rows } = await db.query(
    `SELECT a.action, a.employee_id, a.employee_role, r.confirmed, r.outcome
       FROM audit_events a
       LEFT JOIN local_schedule_reviews r ON r.event_id=a.id AND r.task_id=a.entity_id
      WHERE a.entity='schedule_task' AND a.entity_id=$1 AND a.action=$2`,
    [row.taskId, action],
  );
  assert.deepEqual(rows, [{
    action, employee_id: pricing.employeeId, employee_role: 'pricing',
    confirmed: true, outcome: action,
  }]);
  return rows;
}

export async function verifiedComparison(db, row, pricing) {
  const audit = await signedReview(db, row, pricing, 'CONFIRM_COMPARISON');
  return { matches: row.matches, outcome: row.outcome, lines: row.lines, audit };
}

export async function verifyManualParity(input, db) {
  await signedReview(db, input.reviewed, input.pricing, 'REQUEST_EVIDENCE');
  const baseline = await replay('disabled', input);
  for (const mode of ['unavailable', 'declined', 'interrupted']) {
    assert.deepEqual(await replay(mode, input), baseline, mode);
  }
  return baseline;
}

async function replay(mode, {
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
      const profiles = [settings.profiles[0], settings.profiles[2]].map((p, i) => ({
        ...p,
        assistance: i === 0 && mode !== 'disabled',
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
      const start = (guidance) => managedRuntime(
        url,
        { profiles, receipts: [{ ...assignment, id }], guidance },
        readVerifiedArchive,
      );
      runtime = start(mode === 'unavailable' ? undefined : settings.guidance);
      let w = runtime.workspace;
      const activate = async (previous) => {
        const [choice] = (await w.inbox(admin)).choices;
        await w.command(admin, {
          action: 'ACTIVATE',
          previous,
          confirmed: true,
          fingerprint: choice.fingerprint,
        });
        await managedTick(runtime, receipts, { readVerifiedArchive })();
      };
      await activate(0);
      const row = async () => (await w.inbox(pricing)).rows[0];
      const first = await row();
      const selected = (await w.inbox(pricing, first.fingerprint)).rows[0];
      assert.equal(selected.archiveCheck, 'VERIFIED');
      const guided = mode === 'declined' || mode === 'interrupted';
      assert.deepEqual(selected.guidance, guided ? { provider: settings.guidance.provider, action: null } : null);
      assert.deepEqual(first.matches, initial.matches);
      assert.equal(first.guidance, null);
      assert.deepEqual(first.rateEvidence, initial.rateEvidence);
      assert.deepEqual(first.amendment, initial.amendment);
      assert.deepEqual(first.lines, initial.lines);
      const base = ({ taskId, fingerprint }) => ({ taskId, fingerprint, confirmed: true });
      await w.command(pricing, { ...base(first), action: 'STEP', step: 'INSPECT' });
      const inspect = async () => (await w.inbox(pricing, first.fingerprint)).rows[0];
      if (guided) assert.equal((await inspect()).guidance.action, settings.guidance.signed.action);
      if (mode === 'declined') {
        const decline = { ...base(first), action: 'STEP', step: 'DECLINE_GUIDANCE' };
        await w.command(pricing, decline);
        await assert.rejects(w.command(pricing, decline));
      }
      if (mode === 'interrupted') {
        await runtime.close();
        runtime = start(undefined);
        w = runtime.workspace;
        assert.equal((await w.process(id, 1)).taskId, first.taskId);
      }
      await assert.rejects(
        w.command(pricing, { ...base(first), action: 'STEP', step: 'ACCEPT_GUIDANCE' }),
      );
      const manual = await inspect();
      assert.equal(manual.guidance, null);
      assert.equal(manual.inspected, true);
      assert.equal(manual.outcome, null);
      assert.equal(manual.archiveCheck, 'VERIFIED');
      for (const key of ['taskId', 'submittedCoding', 'rateEvidence', 'matches', 'amendment', 'lines'])
        assert.deepEqual(manual[key], selected[key], key);
      const request = { ...base(first), action: 'RECORD', outcome: 'REQUEST_EVIDENCE' };
      await assert.rejects(w.command(pricing, { ...request, confirmed: false }));
      await w.command(pricing, request);
      await assert.rejects(w.command(pricing, request));
      const waiting = await row();
      assert.equal(waiting.outcome, reviewed.outcome);
      await signedReview(db, waiting, pricing, 'REQUEST_EVIDENCE');
      const history = await db.query(
        "SELECT action,employee_id FROM audit_events WHERE entity='schedule_task' AND entity_id=$1 ORDER BY action",
        [first.taskId],
      );
      assert.equal(events.filter((e) => e.action === 'ACCEPT_GUIDANCE').length, 1);
      assert.deepEqual(
        history.rows.filter((e) => e.action === 'DECLINE_GUIDANCE'),
        mode === 'declined' ? [{ action: 'DECLINE_GUIDANCE', employee_id: pricing.employeeId }] : [],
      );
      assert.deepEqual(
        history.rows.filter((e) => e.action !== 'DECLINE_GUIDANCE'),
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
      return await verifiedComparison(db, closed, pricing);
    } finally {
      await Promise.all([runtime?.close(), receipts.close(), schedules.close()]);
    }
  });
}
