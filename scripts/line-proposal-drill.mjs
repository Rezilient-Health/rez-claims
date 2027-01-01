import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { withControlBrowser } from './control-browser.mjs';
import { sandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';

await sandbox((lab) =>
  stage(lab, 1, async ({ store, worker, ids: [batch] }) => {
    const api = await operatorLab(store);
    try {
      const find = async (scenario = 'multi-line') =>
        (await store.list(undefined, batch))[0].claims.find((c) => c.scenario === scenario);
      const original = await find();
      const { id, version } = original;
      const proposal = {
        action: 'propose_line',
        id,
        version,
        lineNo: 2,
        amountCents: 3001,
        reason: 'Check the lab fee.',
      };
      for (const role of ['pricing', 'benefits', 'finance', 'observer', 'admin'])
        await api.denied(role, proposal);
      const access = { action: 'access', role: 'reviewer', batch };
      await api.run('admin', { ...access, revoked: true }, 'operations');
      await api.denied('reviewer', proposal);
      await api.run('admin', { ...access, revoked: false }, 'operations');
      await assert.rejects(api.run('reviewer', { ...proposal, reason: '  ' }), /invalid_request/);
      await assert.rejects(
        api.run('reviewer', { ...proposal, amountCents: 5001 }),
        /command_conflict/,
      );
      const held = await find('possible-duplicate');
      await assert.rejects(
        api.run('reviewer', { ...proposal, id: held.id, version: held.version, lineNo: 1 }),
        /command_conflict/,
      );
      assert.deepEqual(await find(), original);
      const attempts = await Promise.allSettled([
        api.run('reviewer', proposal),
        api.run('reviewer', proposal),
      ]);
      assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1);
      const pending = await find();
      assert.equal(pending.owner, 'PRICING');
      assert.ok(pending.escalated);
      assert.deepEqual(pending.review, original.review);
      assert.deepEqual(pending.events, original.events);
      assert.equal(pending.updates.length, 1);
      assert.deepEqual(pending.updates[0].proposal, {
        lineNo: 2,
        code: 'LAB',
        billed: 5000,
        original: 2500,
        proposed: 3001,
        adjustment: 1999,
        originalTotal: 15000,
        proposedTotal: 15501,
      });
      assert.equal(pending.updates[0].note, proposal.reason);
      assert.equal(
        (await store.audit({ search: id })).rows.filter((r) => r.action === 'LINE_CHANGE_PROPOSED')
          .length,
        1,
      );
      await assert.rejects(
        api.run('reviewer', { action: 'approve', id, version: pending.version }),
        /command_conflict/,
      );
      // A restored projection can disagree with the review record.
      const expectBlocked = async (role, action, version) => {
        const state = async () => (await lab.db.query(`
          SELECT version,claim_state,payment_state,remit_state,
            (SELECT count(*) FROM local_events WHERE claim_id=$1) events,
            (SELECT count(*) FROM audit_events WHERE entity_id=$1) audits
          FROM local_claims WHERE id=$1`, [id])).rows[0];
        const before = await state();
        await assert.rejects(api.run(role, { action, id, version }), /command_conflict/);
        assert.deepEqual(await state(), before);
      };
      await lab.db.query('UPDATE local_claims SET escalated=false WHERE id=$1', [id]);
      await expectBlocked('reviewer', 'approve', pending.version);
      await lab.db.query('UPDATE local_claims SET escalated=true WHERE id=$1', [id]);
      const response = {
        action: 'review_update',
        id,
        version: pending.version,
        owner: 'REVIEWER',
        operation: 'RETURN', confirmedReview: 'CLAIM_EVIDENCE',
        note: 'Keep the original rate.',
      };
      await api.denied('benefits', response);
      await api.run('pricing', response);
      await assert.rejects(api.run('reviewer', proposal), /command_conflict/);
      const edit = 'UPDATE local_review_actions SET note=$2 WHERE claim_id=$1 AND proposal IS NOT NULL';
      for (const [role, action] of [
        ['reviewer', 'approve'],
        ['finance', 'reserve'],
        ['finance', 'initiate'],
        ['finance', 'settle'],
      ]) {
        const version = (await find()).version;
        if (action !== 'settle') {
          assert.equal((await lab.db.query(edit, [id, 'Different rate requested.'])).rowCount, 1);
          if (action !== 'approve') {
            const blocked = await find();
            assert.equal(blocked.approvalAuditIssue, true);
            assert.equal(blocked.bankIssue, true);
            const queue = (await store.overview()).rows.find(row => row.id === id);
            assert.equal(queue.approvalAuditIssue, true);
            if (action === 'initiate') {
              const flag = { action: 'flag_audit', id, version, confirmed: true };
              await api.denied('reviewer', flag);
              await assert.rejects(api.run('finance', { ...flag, version: version - 1 }), /command_conflict/);
              const route={action:'refer_exchange',issue:'APPROVAL',stage:'LEAD',previous:null,
                confirmed:true,id,version,receipt:blocked.receipt,document:null};
              await api.denied('finance',route);
              await assert.rejects(api.run('admin',route),/command_conflict/);
              await Promise.all([api.run('finance', flag), api.run('finance', flag)]);
              const referred = await find();
              assert.ok(referred.auditReferredAt);
              assert.deepEqual({ ...referred, auditReferredAt: undefined }, { ...blocked, auditReferredAt: undefined });
              await assert.rejects(api.run('admin',{...route,stage:'INTEGRATION'}),/command_conflict/);
              await withControlBrowser(lab.root,undefined,async(page,origin)=>{
                const click=name=>page.getByRole('button',{name,exact:true}).click();
                await page.goto(origin+'/operations');
                await page.locator('#referrals').getByText('Review approval evidence').click();
                await click('Locate signed records');
                await click('Missing or conflicting records');
                await click('Flag for Operations lead');
                await page.getByRole('heading',{name:'Operations lead review'}).waitFor();
                await page.reload();
                await page.getByRole('heading',{name:'Operations lead review'}).waitFor();
                if(process.env.CLAIMS_UI_CAPTURE) await page.screenshot({path:'/private/tmp/lead504.png'});
                await page.setViewportSize({width:390,height:850});
                const drawer=page.locator('button.local-launch');
                if(await drawer.isVisible() && await drawer.getAttribute('aria-expanded')==='false') await drawer.click();
                await click('Review evidence again');
                await click('Original records located');
                await click('Prepare verification request');
                if(process.env.CLAIMS_UI_CAPTURE) await page.screenshot({path:'/private/tmp/route504.png'});
                await click('Flag for audit administrator');
                await page.getByRole('heading',{name:'Audit administrator review'}).waitFor();
                await page.getByRole('button',{name:'Flag for audit administrator'}).waitFor({state:'hidden'});
                if(await drawer.isVisible() && await drawer.getAttribute('aria-expanded')==='false') await drawer.click();
                const dialog=page.getByRole('dialog').filter({hasText:'Audit administrator review'});
                await dialog.waitFor();
                await dialog.evaluate(n=>Promise.all(n.getAnimations({subtree:true}).filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished)));
                if(process.env.CLAIMS_UI_CAPTURE) await page.screenshot({path:'/private/tmp/admin504.png'});
                await page.goto(origin+'/operations');
                await page.locator('#referrals').getByText(/Audit administrator review/).waitFor();
              },store);
              const history=(await find()).exchangeReferrals;
              assert.deepEqual(history.map(r=>r.stage),['AUDIT_ADMIN','LEAD']);
              await assert.rejects(api.run('admin',route),/command_conflict/);
              await assert.rejects(api.run('admin',{...route,previous:history[0].audit,stage:'AUDIT_ADMIN'}),/command_conflict/);
              const alerts = await store.alerts({ view: 'Operations', batch });
              assert.ok(alerts.rows.some(r => r.claim === id && r.kind === 'Approval audit referral'));
              assert.equal((await lab.db.query("SELECT * FROM audit_events WHERE entity_id=$1 AND action='APPROVAL_AUDIT_REFERRED'", [id])).rowCount, 1);
            }
          }
          await expectBlocked(role, action, version);
          await lab.db.query(edit, [id, proposal.reason]);
          assert.ok(!(await find()).approvalAuditIssue);
          if (action === 'initiate') {
            assert.ok((await find()).auditReferredAt);
            assert.ok(!(await store.alerts({ view: 'Operations', batch })).rows.some(r => r.claim === id && r.kind === 'Approval audit referral'));
            await assert.rejects(api.run('finance', { action: 'flag_audit', id, version, confirmed: true }), /command_conflict/);
          }
        }
        await api.run(role, {
          id,
          action,
          version,
          ...(action === 'settle' ? { bankReference: randomUUID(), confirmedCents: 15000 } : {}),
        });
      }
      const outbound = (await store.unsent()).find(d => d.claim_id === id && d.kind === '835');
      assert.ok(outbound);
      await lab.db.query(edit, [id, 'Changed after payment initiation.']);
      await assert.rejects(store.verifyOutbound(outbound), /INVALID_HISTORY/);
      assert.ok((await store.unsent()).some(d => d.id === outbound.id));
      await lab.db.query(edit, [id, proposal.reason]);
      await store.verifyOutbound(outbound);
      await worker.tick();
      const final = await find();
      assert.deepEqual(final.review, original.review);
      assert.equal(final.documents.find((d) => d.kind === '835').summary.amount, 15000);
      assert.equal(final.events.find((e) => e.action === 'RESERVE').amount, 15000);
      assert.deepEqual(final.updates[0], pending.updates[0]);
      console.log(
        'Line proposal, role handoff, stale and concurrent actions, audit and original 835 verified.',
      );
    } finally {
      api.close();
    }
  }),
);
