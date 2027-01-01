import { openScheduleQueue, verifyAdjustment, verifyRemittanceOnly, verifyPostingOnly } from './finance-adjustment.mjs';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { browserSandbox } from './lab-db.mjs';
import { withControlBrowser } from './control-browser.mjs';
import {
  createScheduleTasks,
  createScheduleStore,
  createLocalClaims,
  createReceiptStore,
} from '@rez-claims/db';
import { register837, verifyTestControls } from '../apps/worker/dist/claimArchive.js';
import { file, library, policy, schedule } from './schedule-task-fixtures.mjs';
import { route } from './submission-fixtures.mjs';
const restore = process.argv.includes('--restore');
const lab = restore ? await import('./recovery-lab.mjs') : undefined;
await (lab?.sandbox ?? browserSandbox)(async ({ name, url, root, db }) => {
  const receipts = createReceiptStore(url),
    local = createLocalClaims(url),
    schedules = createScheduleStore(url, 'synthetic-fixtures');
  const prior = {
    organization: policy.organization,
    group: policy.group,
    form: '837P',
    payerControl: 'SYN-ORIGINAL',
    verified: true,
    claimId: 'original',
    payment: 'SETTLED',
    remit: 'SENT',
  };
  const history = {
    history: [prior],
    settlement: {
      original: 'original',
      report: { issues: [], evidence: { trace: 'X', payment: 100, paid: 100 } },
      bank: { trace: 'X', amount: 100, state: 'SETTLED' },
      acknowledged: false,
      expected: 100,
    },
  };
  const posting = structuredClone(history);
  const correction = structuredClone(history);
  const tasks = createScheduleTasks(url, library, async (id) => id === ids[3] ? correction : id === ids[4] ? posting : history);
  const files = new Map(),
    ids = [];
  const host = {
    route,
    profiles: [
      { ...policy, replacementComparison: true, adjustmentReview: true, correctionStaging: true, postingConfirmation: true },
      { ...policy, revision: 2, professional: false, outpatient: false },
    ],
    readVerifiedArchive: async (hash) => files.get(hash),
  };
  const workspace = tasks.workspace(host);
  const person = (role) => ({
    role,
    employeeId: randomUUID(),
    workspaceKey: randomUUID(),
    expiresAt: Date.now() + 240000,
  });
  const admin = person('admin'),
    pricing = person('pricing'),
    finance = person('finance');
  let current = admin;
  try {
    for (const name of ['office', 'P-replace', 'P-void']) {
      const bytes =
          name === 'P-replace'
            ? Buffer.from(
                file('multiple')
                  .toString()
                  .replace('11:B:1', '11:B:7')
                  .replace('~HI*', '~REF*F8*SYN-ORIGINAL~HI*')
                  .replace('SE*28*', 'SE*29*'),
              )
            : file(name),
        sha256 = createHash('sha256').update(bytes).digest('hex');
      files.set(sha256, bytes);
      await receipts.record({
        sourceHash: sha256,
        sha256,
        size: bytes.length,
        archiveRef: sha256 + '.bin',
      });
      const id = (await receipts.list())[0].id;
      ids.push(id);
      await register837(receipts, host, id, route);
    }
    await verifyTestControls(receipts, host);
    const scheduleId = await schedules.importProposal({
      ...schedule,
      status: 'PROPOSED',
      signedBy: null,
    });
    const options = (await workspace.inbox(admin)).choices;
    const activate = {
      action: 'ACTIVATE',
      previous: 0,
      fingerprint: options[0].fingerprint,
      confirmed: true,
    };
    await assert.rejects(workspace.command(admin, activate), /UNSIGNED/);
    await assert.rejects(workspace.command(pricing, activate), /NOT_ALLOWED/);
    await assert.rejects(workspace.process(ids[0], 1), /NO_POLICY/);
    await db.query("UPDATE fee_schedules SET status='SIGNED',signed_by='SYN-TEST' WHERE id=$1", [
      scheduleId,
    ]);
    await withControlBrowser(
      root,
      receipts,
      async (page, origin) => {
        const panel = page.getByRole('region', { name: 'Schedule review' });
        await page.goto(origin + '/operations?tab=Reference%20data');
        await panel.getByLabel('Available revisions').selectOption({ index: 1 });
        const button = (name) => panel.getByRole('button', { name, exact: true });
        assert.ok(await button('Activate revision').isDisabled());
        await panel.getByRole('checkbox').check();
        await button('Activate revision').click();
        await panel.getByText(/Revision activated/).waitFor();
        await assert.rejects(workspace.command(admin, activate), /STALE_POLICY/);
        const originalHistory = structuredClone(history);
        const unpaid = { history: [{ ...prior, payment: 'NONE', remit: 'NONE' }] };
        const before = createScheduleTasks(url, library, async () => unpaid);
        try {
          const pending = before.workspace(host);
          const review = await pending.process(ids[1], 1);
          assert.equal(review.evidence.followup, 'COMPARE_REPLACEMENT');
          assert.equal(review.evidence.owner, 'pricing');
          assert.equal(review.evidence.lines.length, 2);
          assert.equal((await pending.process(ids[1], 1)).taskId, review.taskId);
          // A new bank record now routes the correction to Finance. Pricing
          // still owns its dispute and must finish it before the team changes.
          await pending.command(pricing, {
            action: 'RECORD', taskId: review.taskId, fingerprint: review.fingerprint,
            outcome: 'DISPUTE', confirmed: true, dispute: {
              amount: 100, deadline: '2099-02-01', reason: 'RATE', reference: 'SYN-RATE1',
            },
          });
          let handoff = await workspace.process(ids[1], 1);
          assert.equal(handoff.evidence.owner, 'pricing');
          assert.equal(handoff.evidence.followup, 'DISPUTE_HANDOFF');
          // Losing the bank record mid-dispute cannot restore the unpaid path.
          const stale = await pending.process(ids[1], 1);
          assert.equal(stale.evidence.followup, 'DISPUTE_HANDOFF');
          assert.equal(stale.evidence.owner, 'pricing');
          assert.equal(stale.evidence.handoffTeam, 'finance');
          assert.deepEqual(stale.evidence.lines, []);
          assert.notEqual(stale.taskId, handoff.taskId);
          assert.equal(stale.revision, handoff.revision + 1);
          assert.equal((await pending.process(ids[1], 1)).taskId, stale.taskId);
          handoff = await workspace.process(ids[1], 1);
          assert.equal(handoff.revision, stale.revision + 1);
          assert.equal((await workspace.process(ids[1], 1)).taskId, handoff.taskId);
          assert.equal((await workspace.inbox(finance)).rows.length, 0);
          const held = (await workspace.inbox(pricing)).rows.find(r => r.taskId === handoff.taskId);
          assert.equal(held.disputes[0].deadline, '2099-02-01');
          assert.equal(held.disputes[0].contract, policy.scheduleVersion);
          assert.ok(!held.exposure && !held.replacement && !held.comparable && !held.guidance);
          assert.deepEqual(held.lines, []);
          current = pricing;
          await openScheduleQueue(page, current);
          await panel.locator('.schedule-row').filter({hasText: handoff.taskId.slice(0, 8)}).click();
          await panel.getByText('Response due 2099-02-01').waitFor();
          assert.equal(await panel.getByLabel('Finding', {exact:true}).count(), 0);
          for (const width of [320, 768, 1440]) {
            await page.setViewportSize({width,height:900});
            assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
            if (process.env.SCOPE_SHOTS)
              await panel.screenshot({path:process.env.SCOPE_SHOTS+'handoff-'+width+'.png'});
          }
          const finish = {
            action: 'DISPUTE_DECISION', decision: 'NO_CHANGE', taskId: handoff.taskId,
            fingerprint: handoff.fingerprint, requestId: review.taskId, sequence: 1,
            reference: 'SYN-RATE2', confirmed: true,
          };
          await assert.rejects(workspace.command(finance, finish));
          await assert.rejects(workspace.command(pricing, {...finish, confirmed: false}));
          await assert.rejects(workspace.command(pricing, {
            action:'RECORD', taskId:handoff.taskId, fingerprint:handoff.fingerprint,
            outcome:'REQUEST_EVIDENCE', confirmed:true,
          }));
          // Losing the employee grant at commit must roll back both the
          // disposition and the Finance handoff. Retry with the same reference.
          await assert.rejects(workspace.command(pricing, finish, async () => false), /SERVICE_DENIED/);
          assert.equal((await workspace.inbox(finance)).rows.length, 0);
          assert.equal((await workspace.inbox(pricing)).rows[0].disputes[0].events.length, 1);
          await panel.getByText('Next team · Finance · Payment held').waitFor();
          assert.equal(await panel.getByText(/0 lines/).count(), 0);
          await panel.getByLabel('Dispute decision').selectOption('NO_CHANGE');
          await panel.getByLabel('Evidence reference').fill('SYN-RATE2');
          const closeDispute = button('Save dispute decision');
          assert.ok(await closeDispute.isDisabled());
          await panel.getByRole('checkbox').check();
          await closeDispute.click();
          await page.getByText('Dispute closed without adjustment. Sent to Finance with payment on hold.').waitFor();
          await assert.rejects(workspace.command(pricing, finish));
          assert.equal((await workspace.inbox(pricing)).rows.length, 0);
          const resumed = (await workspace.inbox(finance)).rows[0];
          assert.equal(resumed.reason, 'AWAIT_ACKNOWLEDGMENT');
          assert.deepEqual(resumed.disputes, []);
          assert.deepEqual((await db.query(
            'SELECT decision FROM local_dispute_events WHERE request_id=$1 ORDER BY sequence',
            [review.taskId],
          )).rows.map(r => r.decision), ['OPEN','NO_CHANGE']);
        } finally {
          await before.close();
        }
        current = finance;
        for (const [state, reason, action, detail] of [
          ['PENDING', 'CHECK_PENDING_PAYMENT', 'Await the bank outcome', 'Do not initiate a second payment'],
          ['RETURNED', 'RECONCILE_RETURN', 'Match the return to the original bank trace', 'Confirm the funds returned'],
          ['NONE', 'MATCH_BANK_TRACE', 'Match the bank amount and trace', 'The 835 alone does not establish settlement'],
        ]) {
          prior.payment = state;
          history.settlement.bank = state === 'NONE' ? null : { ...originalHistory.settlement.bank, state };
          const held = await workspace.process(ids[1], 1);
          assert.equal(held.evidence.owner, 'finance');
          assert.equal(held.evidence.followup, reason);
          assert.ok(!held.evidence.settlement && !held.evidence.exposure.adjustment);
          await openScheduleQueue(page, current);
          await panel.locator('.schedule-row').filter({ hasText: action }).click();
          await panel.getByText(detail, {exact:false}).waitFor();
          assert.equal(await panel.locator('option[value="CONFIRM_COMPARISON"]').count(), 0);
          for (const width of [320, 768, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
            if (process.env.SCOPE_SHOTS) await panel.screenshot({
              path: process.env.SCOPE_SHOTS + state + '-' + width + '.png',
            });
          }
          // A subsequent history-only read must not silently discard the
          // pending, returned or remittance-only evidence from this revision.
          const lost = createScheduleTasks(url, library, async () => unpaid);
          try {
            const again = lost.workspace(host);
            const blocked = await again.process(ids[1], 1);
            assert.equal(blocked.evidence.followup, 'VERIFY_PRIOR_FINANCES');
            assert.equal(blocked.evidence.owner, 'finance');
            assert.ok(!blocked.evidence.replacement && !blocked.evidence.exposure);
            assert.deepEqual(blocked.evidence.gate.matches, []);
            assert.equal((await again.process(ids[1], 1)).taskId, blocked.taskId);
            assert.equal((await workspace.process(ids[1], 1)).evidence.followup, reason);
          } finally {
            await lost.close();
          }
        }
        prior.payment = originalHistory.history[0].payment;
        history.settlement.bank = originalHistory.settlement.bank;
        for (const id of ids) await workspace.process(id, 1);
        assert.deepEqual(history, originalHistory);
        assert.equal((await workspace.inbox(finance)).rows.length, 2);
        assert.equal((await workspace.inbox(finance)).rows[0].reason, 'AWAIT_ACKNOWLEDGMENT');
        current = finance;
        await openScheduleQueue(page, current);
        const replacementTask = await workspace.process(ids[1], 1);
        await panel.locator('.schedule-row').filter({hasText: replacementTask.taskId.slice(0,8)}).click();
        await panel.getByText(/Prior financial activity/).waitFor();
        await panel.getByText(/Bank · Settled/).waitFor();
        for (const width of [320, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
          if (process.env.SCOPE_SHOTS)
            await panel.screenshot({ path: process.env.SCOPE_SHOTS + 'finance-' + width + '.png' });
        }
        await panel.getByLabel('Finding', { exact: true }).selectOption('DISPUTE');
        await panel.getByLabel('Dispute reason').selectOption('REMITTANCE');
        await panel.getByLabel(/Disputed amount/).fill('1.00');
        await panel.getByLabel('Response deadline').fill('2099-01-01');
        await panel.getByLabel(/Evidence reference/).fill('SYN-OPEN');
        await panel.getByRole('checkbox').check();
        await panel.getByLabel(/Disputed amount/).fill('0.75');
        assert.ok(await button('Record finding').isDisabled());
        await panel.getByRole('checkbox').check();
        await button('Record finding').click();
        await panel.getByText(/Dispute response due/).waitFor();
        const original = (await workspace.inbox(finance)).rows.find((r) => r.disputes?.length);
        const dispute = original.disputes[0];
        assert.equal(dispute.amount, 75);
        assert.equal(dispute.owner, 'finance');
        assert.equal(dispute.contract, policy.scheduleVersion);
        const decision = {
          action: 'DISPUTE_DECISION',
          decision: 'ESCALATE',
          taskId: original.taskId,
          fingerprint: original.fingerprint,
          requestId: original.taskId,
          sequence: 1,
          reference: 'SYN-ESC1',
          confirmed: true,
        };
        await assert.rejects(workspace.command(pricing, decision));
        await assert.rejects(workspace.command(finance, { ...decision, reference: 'SYN-OPEN' }));
        await assert.rejects(workspace.command(finance, { ...decision, confirmed: false }));
        history.settlement.acknowledged = true;
        prior.remit = 'ACKNOWLEDGED';
        assert.equal(
          (await workspace.process(ids[1], 1)).evidence.followup,
          'REVIEW_PAID_REPLACEMENT',
        );
        assert.equal(
          (await workspace.process(ids[2], 1)).evidence.followup,
          'REVIEW_REVERSAL_AND_835',
        );
        await assert.rejects(workspace.command(finance, decision));
        const updated = (await workspace.inbox(finance)).rows.find((r) => r.disputes?.length);
        assert.notEqual(updated.taskId, original.taskId);
        await assert.rejects(
          workspace.command(finance, {
            action: 'RECORD',
            taskId: updated.taskId,
            fingerprint: updated.fingerprint,
            confirmed: true,
            outcome: 'REQUEST_EVIDENCE',
          }),
          /DISPUTE_OPEN/,
        );
        await openScheduleQueue(page, current);
        await panel.locator('.schedule-row').filter({ hasText: 'Dispute response due' }).click();
        for (const [choice, ref, expected] of [
          ['ESCALATE', 'SYN-ESC1', 'Escalated for independent review'],
          ['NO_CHANGE', 'SYN-DONE', 'Dispute closed · Payment held'],
        ]) {
          if (choice === 'NO_CHANGE') {
            await panel.getByText(/Another member of your team/).waitFor();
            await assert.rejects(
              workspace.command(finance, {
                ...decision,
                taskId: updated.taskId,
                fingerprint: updated.fingerprint,
                sequence: 2,
                decision: choice,
                reference: ref,
              }),
              /INDEPENDENT_REVIEW_REQUIRED/,
            );
            current = person('finance');
            const inbox = await openScheduleQueue(page, current);
            const task = inbox.rows.find(r => r.taskId === updated.taskId);
            const escalation = task?.disputes?.find(d => d.requestId === original.taskId)?.events.at(-1);
            assert.equal(escalation?.decision, 'ESCALATE');
            assert.equal(escalation.mine, false);
            await panel.locator('.schedule-row')
              .filter({ hasText: updated.taskId.slice(0, 8) })
              .filter({ hasText: 'Independent review due 2099-01-01' })
              .click();
          }
          await panel.getByLabel('Dispute decision').selectOption(choice);
          await panel.getByLabel(/Evidence reference/).fill(ref);
          const save = button('Save dispute decision');
          assert.ok(await save.isDisabled());
          await panel.getByRole('checkbox').check();
          if (choice === 'NO_CHANGE')
            for (const width of [320, 1440]) {
              await page.setViewportSize({ width, height: 900 });
              assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
              if (process.env.SCOPE_SHOTS)
                await panel.screenshot({
                  path: process.env.SCOPE_SHOTS + 'dispute-' + width + '.png',
                });
            }
          await save.click();
          await panel
            .locator('.schedule-proof')
            .getByText(expected, { exact: false })
            .first()
            .waitFor();
        }
        await panel.getByText('Original deadline · 2099-01-01').waitFor();
        const closed = (await workspace.inbox(finance)).rows.find(
          (r) => r.taskId === updated.taskId,
        );
        assert.deepEqual(
          closed.disputes[0].events.map((e) => e.decision),
          ['OPEN', 'ESCALATE', 'NO_CHANGE'],
        );
        await assert.rejects(
          workspace.command(finance, {
            ...decision,
            taskId: updated.taskId,
            fingerprint: updated.fingerprint,
            sequence: 3,
            reference: 'SYN-AGAIN',
          }),
        );
        await assert.rejects(db.query('DELETE FROM local_dispute_events'), /immutable/);
        // Disposable restore drill. An invalid closure cannot release this claim,
        // and another receipt remains available to the same reviewer.
        const corruptClosure = async (field, value) => {
          const event = (await db.query(
            `SELECT a.* FROM audit_events a JOIN local_dispute_events e ON e.event_id=a.id
             WHERE e.request_id=$1 AND e.decision='NO_CHANGE'`, [dispute.requestId],
          )).rows[0];
          const change = v => db.query(`UPDATE audit_events SET ${field}=$1 WHERE id=$2`, [v, event.id]);
          await db.query('ALTER TABLE audit_events DISABLE TRIGGER preserve_schedule_audit');
          try {
            await change(value);
            await assert.rejects(workspace.process(ids[1], 1), /UNVERIFIED_DISPUTE/);
            const cases = (await workspace.inbox(current)).rows;
            const blocked = cases.find(r => r.taskId === updated.taskId);
            assert.equal(blocked.reason, 'VERIFY_DISPUTE_HISTORY');
            assert.deepEqual(blocked.disputes, []);
            if (field === 'employee_id') {
              await openScheduleQueue(page, current);
              await panel.locator('.schedule-row').filter({hasText:'Verify the dispute history'}).click();
              await panel.getByText('Dispute history could not be verified').waitFor();
              assert.equal(await panel.getByLabel('Dispute decision').count(), 0);
              assert.equal(await panel.getByText(/SYN-DONE/).count(), 0);
              for (const width of [320,1440]) {
                await page.setViewportSize({width,height:900});
                assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
                if (process.env.SCOPE_SHOTS)
                  await panel.screenshot({path:process.env.SCOPE_SHOTS+'hold-'+width+'.png'});
              }
              await change(event[field]);
              await panel.getByRole('button', {name:'Recheck dispute history'}).click();
              await panel.getByText('Original deadline · 2099-01-01').waitFor();
            }
            assert.equal(cases.find(r => r.taskId !== updated.taskId).reason, 'REVIEW_REVERSAL_AND_835');
          } finally {
            await change(event[field]);
            await db.query('ALTER TABLE audit_events ENABLE TRIGGER preserve_schedule_audit');
          }
        };
        await corruptClosure('employee_id', finance.employeeId);
        await corruptClosure('employee_role', 'reviewer');
        await corruptClosure('entity_id', original.taskId);
        assert.equal((await workspace.process(ids[1], 1)).taskId, updated.taskId);
        const alternate = tasks.workspace({
          ...host, profiles: [{...host.profiles[0],group:'SYN-OTHER'}],
        });
        await alternate.command(admin, {
          ...activate, fingerprint:(await alternate.inbox(admin)).choices[0].fingerprint,
        });
        await verifyAdjustment({
          alternate,
          history,
          workspace,
          id: ids[1],
          finance,
          pricing,
          other: person('finance'),
          independent: person('finance'),
          page,
          panel,
          db,
          selectActor: (actor) => {
            current = actor;
          },
        });
        // The void references the same original as the authorized replacement.
        // It must not offer a second financial action, even after a replay.
        const conflict = await workspace.process(ids[2], 1);
        assert.equal(conflict.evidence.followup, 'VERIFY_PRIOR_FINANCES');
        assert.equal(conflict.evidence.owner, 'finance');
        assert.equal((await workspace.process(ids[2], 1)).taskId, conflict.taskId);
        const held = (await workspace.inbox(finance)).rows.find(r => r.taskId === conflict.taskId);
        assert.ok(held && !held.settlement && !held.exposure && !held.unpaidVoid);
        for (const step of ['MATCH_SETTLEMENT', 'REVERSE', 'STAGE_835'])
          await assert.rejects(workspace.command(finance, {
            action: 'STEP', taskId: held.taskId, fingerprint: held.fingerprint, step, confirmed: true,
          }), /REVIEW_NOT_ALLOWED/);
        const authorized = await workspace.process(ids[1], 1);
        assert.equal(authorized.evidence.followup, 'REVIEW_PAID_REPLACEMENT');
        assert.equal((await db.query('SELECT count(*) FROM local_dispute_events WHERE authorization_key IS NOT NULL')).rows[0].count, '1');
        const rows = (await workspace.inbox(pricing)).rows;
        assert.equal(rows.length, 1);
        const cmd = {
          action: 'RECORD',
          taskId: rows[0].taskId,
          fingerprint: rows[0].fingerprint,
          confirmed: true,
          outcome: 'CONFIRM_COMPARISON',
        };
        await assert.rejects(workspace.command(finance, cmd), /STALE_REVIEW/);
        current = pricing;
        await openScheduleQueue(page, current);
        await panel.locator('.schedule-row').filter({ hasText: 'Review' }).click();
        await panel.getByRole('combobox').selectOption('CONFIRM_COMPARISON');
        assert.ok(await button('Record finding').isDisabled());
        for (const width of [1440, 768, 320]) {
          await page.setViewportSize({ width, height: 900 });
          assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
          if (process.env.SCOPE_SHOTS)
            await panel.screenshot({ path: process.env.SCOPE_SHOTS + width + '.png' });
        }
        await panel.getByRole('checkbox').check();
        await button('Record finding').click();
        await panel.getByText(/Finding recorded/).waitFor();
        await openScheduleQueue(page, current);
        await panel.locator('.schedule-row').filter({ hasText: 'Recorded' }).click();
        await panel.getByText(/Comparison confirmed/).waitFor();
        await assert.rejects(workspace.command(pricing, cmd), /STALE_REVIEW/);
        await page.goto(origin + '/operations?tab=Claims');
        await panel.locator('.schedule-row').filter({ hasText: 'Recorded' }).waitFor();
        // Separate archive and payer control for a remittance-only correction.
        const bytes = Buffer.from(file('multiple').toString()
          .replaceAll('000000913', '000009744')
          .replace('11:B:1', '11:B:7')
          .replace('~HI*', '~REF*F8*SYN-REMIT~HI*')
          .replace('SE*28*', 'SE*29*'));
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        files.set(sha256, bytes);
        await receipts.record({ sourceHash: sha256, sha256, size: bytes.length, archiveRef: sha256 + '.bin' });
        const remitId = (await receipts.list())[0].id;
        ids.push(remitId);
        await register837(receipts, host, remitId, route);
        await verifyTestControls(receipts, host);
        const requestId = await verifyRemittanceOnly(workspace, remitId, correction, finance, person('finance'), person('finance'));
        const posted = Buffer.from(bytes.toString().replaceAll('000009744', '000009745').replace('SYN-REMIT', 'SYN-POSTING'));
        const postedHash = createHash('sha256').update(posted).digest('hex');
        files.set(postedHash, posted);
        await receipts.record({sourceHash: postedHash, sha256: postedHash, size: posted.length, archiveRef: postedHash + '.bin'});
        const postingId = (await receipts.list())[0].id;
        ids.push(postingId);
        await register837(receipts, host, postingId, route);
        await verifyTestControls(receipts, host);
        current = finance;
        await verifyPostingOnly(workspace,postingId,posting,finance,person('finance'),pricing,page,panel,db);
        if (lab) {
          // Compare the original receipts before making any new export on the restored database.
          const receiptsFor = async client => (await client.query(
            "SELECT * FROM audit_events WHERE entity='correction_export' ORDER BY id",
          )).rows;
          const expected = await receiptsFor(db);
          assert.ok(expected.length >= 3);
          const dump = lab.archiveDatabase('pg_dump', name, ['-Fc', '--no-owner', '--no-acl']);
          await lab.sandbox(async target => {
            lab.archiveDatabase('pg_restore', target.name,
              ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'], dump);
            assert.deepEqual(await receiptsFor(target.db), expected);
            const restored = createScheduleTasks(target.url, library, async id =>
              id === remitId ? correction : id === postingId ? posting : history);
            try {
              const csv = await restored.workspace(host).correctionExport(finance, requestId);
              const after = await receiptsFor(target.db);
              const added = after.filter(row => !expected.some(old => old.id === row.id));
              assert.equal(added.length, 1);
              assert.equal(added[0].employee_id, finance.employeeId);
              assert.equal(added[0].entity_id, requestId);
              assert.equal(added[0].export_sha256, createHash('sha256').update(csv).digest('hex'));
              assert.ok(expected.some(row => row.entity_id === requestId &&
                row.export_sha256 === added[0].export_sha256 && row.export_revision === added[0].export_revision));
              assert.deepEqual(after.filter(row => row.id !== added[0].id), expected);
              await assert.rejects(target.db.query('DELETE FROM audit_events WHERE id=$1', [expected[0].id]), /immutable/);
            } finally {
              await restored.close();
            }
          }, { migrate: false });
          assert.deepEqual(await receiptsFor(db), expected);
          console.log('Restored Finance receipts matched and one new export reproduced the original correction.');
        }
        await workspace.command(admin, {
          ...activate,
          previous: 1,
          fingerprint: options[1].fingerprint,
        });
        // Old identifiers cannot bypass the newly disabled export gate.
        await assert.rejects(workspace.correctionExport(finance, requestId), /FORBIDDEN/);
        assert.equal((await workspace.inbox(pricing)).rows.length, 0);
        assert.equal((await workspace.inbox(admin)).outstanding, 5);
        assert.deepEqual(await workspace.recheck(), { checked: 5, failed: 0 });
        assert.equal((await workspace.inbox(admin)).outstanding, 0);
        assert.deepEqual(await workspace.recheck(), { checked: 0, failed: 0 });
        assert.equal(
          (await workspace.process(ids[0], 1)).evidence.gate.reason,
          'PROCESSING_DISABLED',
        );
        assert.equal(
          (
            await db.query(
              "SELECT count(*) FROM audit_events WHERE employee_id=$1 AND action='CONFIRM_COMPARISON'",
              [pricing.employeeId],
            )
          ).rows[0].count,
          '1',
        );
      },
      local,
      'dist',
      {
        access: async () => current,
        schedule: (e) => (e.workspaceKey === current.workspaceKey ? workspace : undefined),
      },
    );
    console.log('Managed schedule review, scope changes, corrections, Finance and audit passed.');
  } finally {
    await Promise.all([tasks.close(), schedules.close(), local.close(), receipts.close()]);
  }
});
