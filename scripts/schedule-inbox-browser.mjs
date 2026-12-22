import { verifyAdjustment, verifyRemittanceOnly } from './finance-adjustment.mjs';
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
await browserSandbox(async ({ url, root, db }) => {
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
  const correction = structuredClone(history);
  const tasks = createScheduleTasks(url, library, async (id) => id === ids[3] ? correction : history);
  const files = new Map(),
    ids = [];
  const host = {
    route,
    profiles: [
      { ...policy, replacementComparison: true, adjustmentReview: true, correctionStaging: true },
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
          await page.goto(origin + '/');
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
        }
        prior.payment = originalHistory.history[0].payment;
        history.settlement.bank = originalHistory.settlement.bank;
        for (const id of ids) await workspace.process(id, 1);
        assert.deepEqual(history, originalHistory);
        assert.equal((await workspace.inbox(finance)).rows.length, 2);
        assert.equal((await workspace.inbox(finance)).rows[0].reason, 'AWAIT_ACKNOWLEDGMENT');
        current = finance;
        await page.goto(origin + '/');
        await panel.locator('.schedule-row').first().click();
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
        await page.reload();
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
            await page.reload();
            await panel
              .locator('.schedule-row')
              .filter({ hasText: 'Independent review due' })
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
        await page.goto(origin + '/');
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
        await page.reload();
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
        const requestId = await verifyRemittanceOnly(workspace, remitId, correction, finance, person('finance'));
        await workspace.command(admin, {
          ...activate,
          previous: 1,
          fingerprint: options[1].fingerprint,
        });
        // Old identifiers cannot bypass the newly disabled export gate.
        await assert.rejects(workspace.correctionExport(finance, requestId), /FORBIDDEN/);
        assert.equal((await workspace.inbox(pricing)).rows.length, 0);
        assert.equal((await workspace.inbox(admin)).outstanding, 4);
        assert.deepEqual(await workspace.recheck(), { checked: 4, failed: 0 });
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
