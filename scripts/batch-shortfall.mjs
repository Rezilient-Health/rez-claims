import { followup } from './incident-followup.mjs';
import assert from 'node:assert/strict';
import { createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { checkPhonePanel } from './phone-layout.mjs';
import { stage } from './contention.mjs';

await browserSandbox(lab => stage(lab, 1, async ({ store, ids: [batch] }) => {
  let incident;
  const receipts = createReceiptStore(lab.url);
  const read = async () => (await store.list(undefined, batch))[0];
  const approved = run => run.claims.filter(c => c.claim === 'APPROVED');
  try {
    for (const { id, version } of (await read()).claims.filter(c =>
      ['professional', 'facility'].includes(c.scenario))) {
      await store.command({ action: 'approve', id, version }, 'reviewer');
    }
    const request = run => ({
      action: 'group', batch, total: 52500, reportShortfall: true,
      items: approved(run).map(({ id, version }) => ({ id, version })),
    });
    const pending = request(await read());
    await assert.rejects(store.operate(pending, undefined, async () => false), /SERVICE_DENIED/);
    assert.equal(pending.items.length, 2);
    await assert.rejects(store.operate({ ...pending, total: 1 }), /AMOUNT_CHANGED/);
    // A disputed second member must roll back the first hold and its audit.
    const last = pending.items[1].id;
    const { rows: [source] } = await lab.db.query('SELECT canonical FROM local_claims WHERE id=$1', [last]);
    await lab.db.query(`UPDATE local_claims SET canonical=jsonb_set(canonical,'{lines,0,units}','"9"') WHERE id=$1`, [last]);
    try {
      await assert.rejects(store.operate(pending), /SUBMISSION_MISMATCH/);
      assert.equal((await lab.db.query("SELECT id FROM local_events WHERE action='FUNDING_SHORTFALL'")).rowCount, 0);
      assert.equal((await lab.db.query("SELECT id FROM audit_events WHERE action IN ('FUNDING_SHORTFALL','GROUP_SHORTFALL')")).rowCount, 0);
    } finally {
      await lab.db.query('UPDATE local_claims SET canonical=$2 WHERE id=$1', [last, source.canonical]);
    }
    await withControlBrowser(lab.root, receipts, async (page, origin) => {
      const finance = origin + '/operations?tab=Payments&view=Finance';
      const claim = approved(await read()).find(c => c.scenario === 'professional');
      const preview = page.getByRole('region', {name:'Payment preview'});
      const queue = page.getByRole('region', {name:'Outstanding claims'});
      async function openClaim() {
        await page.goto(finance);
        await queue.getByText(/2 unpaid/).waitFor();
        await queue.getByRole('searchbox').fill(claim.id.toUpperCase());
        await queue.getByRole('link').click();
        const local = page.locator('.local-claim-funding');
        await local.getByText('Local test only').waitFor();
        assert.equal(await preview.isVisible(),false);
        await local.locator('summary').click();
        await preview.waitFor();
        assert.equal(new URL(page.url()).searchParams.get('claim'), claim.id);
      }
      await openClaim();
      await preview.getByText(/\$125.00 more funding needed/).waitFor();
      assert.equal(await preview.getByRole('button').count(), 0);
      await page.getByRole('button',{name:'Back to Finance'}).click();
      await page.getByRole('link',{name:'Funding & settlement'}).click();
      await page.waitForURL(url => url.searchParams.get('run') === batch);
      const panel = page.getByRole('region', { name: 'Batch funding', exact: true });
      const button = name => panel.getByRole('button', { name, exact: true });
      const click = async name => {
        page.once('dialog', dialog => dialog.accept());
        await button(name).click();
      };
      await panel.getByText(/Shortfall · \$525.00/).waitFor();
      await checkPhonePanel(page, panel);
      for (const width of [1440, 390]) {
        await page.setViewportSize({width, height: 850});
        assert.ok(await panel.evaluate(p => p.scrollWidth <= p.clientWidth));
        if (process.env.PLAN_SHOTS)
          await panel.screenshot({ path: process.env.PLAN_SHOTS + 'batch-' + width + '.png' });
      }
      await click('Record funding shortfall');
      const add = 'Add $5,000 to account';
      await button(add).waitFor();
      await checkPhonePanel(page, panel);
      const held = await read();
      const history = await lab.db.query(`
        SELECT e.evidence_ref, a.action FROM local_events e JOIN audit_events a
        ON e.evidence_ref=a.entity_id AND a.entity='local_operations'
        WHERE e.action='FUNDING_SHORTFALL' AND a.action='GROUP_SHORTFALL'`);
      assert.equal(history.rowCount, 2);
      assert.equal(new Set(history.rows.map(e => e.evidence_ref)).size, 1);
      assert.equal(held.ledger.balances.reserved, 0);
      const events = approved(held).map(c => {
        assert.equal(c.payment, 'AWAITING_FUNDS');
        return c.events.find(e => e.action === 'FUNDING_SHORTFALL');
      });
      assert.equal(events.filter(Boolean).length, 2);
      await assert.rejects(store.operate(pending), /STALE/);
      const { rows: [failure] } = await lab.db.query("SELECT id FROM local_events WHERE claim_id=$1 AND action='FUNDING_SHORTFALL'", [last]);
      incident = followup(lab, store, {batch,claim:last,failure:failure.id,reason:'Funding wait'});
      const signed = await incident.start();
      await assert.rejects(store.incidentRecovery({...incident.scope,claim:pending.items[0].id}));
      const trace = history.rows[0].evidence_ref;
      await assert.rejects(lab.db.query(
        'UPDATE local_events SET evidence_ref=NULL WHERE id=$1', [failure.id]), /append only/);
      const beforeDeposit = approved(held)[0];
      const replenish = { action: 'replenish', id: beforeDeposit.id, version: beforeDeposit.version };
      await lab.db.query("UPDATE audit_events SET actor='worker' WHERE entity_id=$1", [trace]);
      try {
        assert.equal((await read()).ledger.balances, null);
        await assert.rejects(store.command(replenish), /LEDGER_CONFLICT/);
        await assert.rejects(incident.current(), /LEDGER_CONFLICT/);
      } finally {
        await lab.db.query("UPDATE audit_events SET actor='simulated approver' WHERE entity_id=$1", [trace]);
      }
      await click(add);
      const reserve = 'Approve and reserve batch';
      await button(reserve).waitFor();
      const afterDeposit = await incident.current();
      assert.equal(afterDeposit.alert.recovery,'REPLENISHED');
      assert.notEqual(afterDeposit.alert.digest,signed.alert.digest);
      await assert.rejects(incident.decide(afterDeposit,'close'),/SERVICE_CHANGED/);
      const funded = await read();
      assert.equal(funded.ledger.balances.available, 500000);
      await assert.rejects(store.operate(request(funded)), /STALE/);
      assert.equal((await read()).ledger.balances.reserved, 0);
      // The posting amount alone cannot establish an authorized replenishment.
      const audit = await lab.db.query("SELECT id, actor FROM audit_events WHERE action='REPLENISH'");
      assert.equal(audit.rowCount, 1);
      const checkHold = async () => {
        const run = await read();
        await assert.rejects(incident.current(),/LEDGER_CONFLICT/);
        assert.equal(run.ledger.balances, null);
        assert.deepEqual(run.ledger.issues, [{ kind: 'FUNDING_RECEIVED', claim: null }]);
        const { reportShortfall, ...reserveBatch } = request(run);
        await assert.rejects(store.operate(reserveBatch), /LEDGER_CONFLICT/);
        assert.equal((await lab.db.query("SELECT id FROM local_events WHERE action='RESERVE'")).rowCount, 0);
      };
      // The deposit validates one claim. The other member still needs its own matching audit.
      const other = (await lab.db.query(
        "SELECT id FROM audit_events WHERE action='FUNDING_SHORTFALL' AND entity_id NOT IN (SELECT claim_id FROM local_events WHERE action='REPLENISH')"
      )).rows;
      assert.equal(other.length, 1);
      await lab.db.query("UPDATE audit_events SET employee_id=gen_random_uuid(), employee_role='finance' WHERE id=$1", [other[0].id]);
      try {
        await checkHold();
      } finally {
        await lab.db.query('UPDATE audit_events SET employee_id=NULL, employee_role=NULL WHERE id=$1', [other[0].id]);
      }
      const duplicate = await lab.db.query(
        "INSERT INTO audit_events(entity,entity_id,action,actor) SELECT entity,entity_id,action,actor FROM audit_events WHERE entity_id=$1 RETURNING id", [trace]);
      try {
        await checkHold();
      } finally {
        await lab.db.query('DELETE FROM audit_events WHERE id=$1', [duplicate.rows[0].id]);
      }
      const [{ id, actor }] = audit.rows;
      await lab.db.query("UPDATE audit_events SET actor='worker' WHERE id=$1", [id]);
      try {
        await checkHold();
      } finally {
        await lab.db.query('UPDATE audit_events SET actor=$1 WHERE id=$2', [actor, id]);
      }
      const { rows: [source] } = await lab.db.query('SELECT replenished_at FROM local_batches WHERE id=$1', [batch]);
      await lab.db.query('UPDATE local_batches SET replenished_at=null WHERE id=$1', [batch]);
      try {
        await checkHold();
      } finally {
        await lab.db.query('UPDATE local_batches SET replenished_at=$1 WHERE id=$2', [source.replenished_at, batch]);
      }
      await openClaim();
      await preview.getByRole('button',{name:'Preview reservation'}).click();
      const projected = () => preview.locator('tbody td:last-child').allTextContents();
      assert.deepEqual(await projected(), ['$4,875.00','$125.00','$0.00']);
      await preview.getByRole('button',{name:'Preview settlement'}).click();
      assert.deepEqual(await projected(), ['$4,875.00','$0.00','$125.00']);
      await checkPhonePanel(page, preview);
      assert.deepEqual((await read()).ledger, funded.ledger);
      await page.goto(origin + '/operations?tab=Payments&run=' + batch);
      await click(reserve);
      await panel.getByText(/No approved claims/).waitFor();
      await incident.finish(afterDeposit);
      const final = await read();
      assert.equal(final.ledger.balances.reserved, 52500);
      assert.equal(final.ledger.balances.available, 447500);
      assert.ok(approved(final).every(c => c.payment === 'RESERVED'));
      await openClaim();
      assert.deepEqual(await projected(), ['$4,475.00','$400.00','$125.00']);
      assert.equal(await preview.getByRole('button').count(), 0);
    }, store);
  } finally {
    await incident?.close();
    await receipts.close();
  }
}, 'SETTLEMENT', true));
console.log('Batch shortfall, replenishment, stale confirmations and independent reservation passed.');
