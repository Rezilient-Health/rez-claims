import { restoreClosedAlerts } from './closed-alert-restore.mjs';
import { followup } from './incident-followup.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { createApiServer } from '@rez-claims/api';
import { paymentRecordsAgree } from '@rez-claims/contracts';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { checkPhonePanel } from './phone-layout.mjs';

// Faults and restoration are confined to a newly created disposable database.
await browserSandbox((lab) =>
  stage(lab, 1, async ({ store, rows, ids, worker }) => {
    const batch = ids[0];
    const id = rows[0].id;
    const claim = async () =>
      (await store.list(undefined, batch))[0].claims.find((c) => c.id === id);
    const act = async (action, role, more = {}) =>
      store.command({ id, version: (await claim()).version, action, ...more }, role);
    await act('approve', 'reviewer');
    await act('reserve', 'finance');
    await act('initiate', 'finance');
    await act('settle', 'finance', { confirmedCents: 12500, bankReference: randomUUID() });
    await worker.tick();
    const doc = (await claim()).documents.find((d) => d.kind === '835');
    const incident = { batch, claim: id, documentId: doc.id };
    const response = followup(lab, store, { ...incident, reason: 'Response overdue' });
    const finance = followup(lab, store, { ...incident, reason: 'Reconciliation overdue' });
    try {
      const waiting = await response.start();
      await assert.rejects(store.incidentRecovery({ ...response.scope, documentId: randomUUID() }));
      await assert.rejects(store.incidentRecovery(finance.scope), /INVALID_RECONCILIATION/);
      await act('acknowledge', 'admin', { documentId: doc.id, response: '999_ACCEPTED' });
      await response.finish(waiting);
      const closed = await response.current();
      const matching = await finance.start();
      await act('reconcile', 'finance');
      await finance.finish(matching);
      assert.deepEqual(await response.current(), closed);
      if (process.argv.includes('--restore')) await restoreClosedAlerts(lab, response, finance);
    } finally {
      await response.close();
      await finance.close();
    }
    const original = await claim();
    const reply = original.documents.find((d) => d.kind === '835');
    const api = createApiServer(undefined, undefined, store);
    let web, browser;
    try {
      api.listen(0, '127.0.0.1');
      await once(api, 'listening');
      web = await preview({
        configFile: false,
        root: 'apps/web',
        preview: {
          host: '127.0.0.1',
          port: 0,
          proxy: { '/api': 'http://127.0.0.1:' + api.address().port },
        },
      });
      const origin = 'http://127.0.0.1:' + web.httpServer.address().port;
      browser = await chromium.launch();
      const page = await browser.newPage();
      page.setDefaultTimeout(10000);
      let writes = 0;
      page.on('request', (r) => {
        if (r.method() !== 'GET') writes++;
      });
      const region = page.getByRole('region', { name: '835 response', exact: true });
      const check = async (problem) => {
        const c = await claim();
        const summary = (await store.overview()).rows.find((r) => r.id === id);
        await assert.rejects(store.incidentRecovery(response.scope), /RESPONSE_EVIDENCE_MISMATCH/);
        await assert.rejects(store.incidentRecovery(finance.scope), /RESPONSE_EVIDENCE_MISMATCH/);
        assert.equal(c.responseProblem, problem);
        assert.equal(summary.responseProblem, problem);
        assert.equal(c.responseIssue, true);
        assert.equal(c.documents.find((d) => d.kind === '835').summary, null);
        assert.ok(paymentRecordsAgree(batch, c, summary));
        assert.ok(!paymentRecordsAgree(batch, c, { ...summary, responseProblem: 'DOCUMENT' }));
        assert.equal(c.payment, 'RECONCILED');
        const result = await page.request.get(origin + '/api/payment-register.csv?batch=' + batch);
        if (c.approvalAuditIssue || c.bankIssue) {
          assert.equal(result.status(), 409);
          assert.equal(result.headers()['content-disposition'], undefined);
        } else {
          // A reply-only dispute keeps the internal ledger available with a warning.
          assert.equal(result.status(), 200);
          assert.match(await result.text(), /Check 835 response.*Needs verification/);
        }
        await assert.rejects(
          store.registeredReport(batch),
          c.approvalAuditIssue ? /INVALID_RESULT/ : /RESPONSE_EVIDENCE_MISMATCH/,
        );
      };
      await lab.db.query(
        "UPDATE local_events SET actor_id=NULL WHERE claim_id=$1 AND action IN ('APPROVE','RESERVE')",
        [id],
      );
      await check('RESERVATION');
      assert.equal((await store.alerts({ team: 'Operations' })).total, 0);
      await page.goto(origin + '/operations?alerts=0&alertTeam=Finance');
      await page.getByRole('button', { name: /Remittance mismatch/ }).click();
      await region.getByText('Approval and reservation', { exact: true }).waitFor();
      await region.getByText('Recorded', { exact: true }).waitFor();
      assert.equal(await region.getByText(/locate the original 999/).count(), 0);
      await checkPhonePanel(page, region);
      await page.locator('.exception-step').getByRole('link', { name: 'Review payment' }).click();
      await page.waitForURL(
        (u) => u.searchParams.get('tab') === 'Payments' && u.searchParams.get('claim') === id,
      );
      await region.getByText('Payment authorization could not be verified').waitFor();
      await lab.db.query(
        'UPDATE local_documents SET response_kind=NULL,response_result=NULL,responded_at=NULL WHERE id=$1',
        [doc.id],
      );
      await lab.db.query(
        "UPDATE local_events SET action='LOST_REPLY' WHERE claim_id=$1 AND action='999_ACCEPTED'",
        [id],
      );
      await check('REPLY_AUDIT');
      const auditAction = (from, to) =>
        lab.db.query(
          "UPDATE audit_events SET action=$3 WHERE entity='local_claim' AND entity_id=$1 AND action=$2",
          [id, from, to],
        );
      assert.equal((await auditAction('999_ACCEPTED', 'LOST_REPLY')).rowCount, 1);
      await check('RESERVATION');
      const ops = await store.alerts({ team: 'Operations' });
      assert.equal(ops.total, 1);
      assert.equal(ops.rows[0].missingAcceptance, true);
      assert.equal(ops.rows[0].responseProblem, 'RESERVATION');
      await page.goto(origin + '/operations?alerts=0&alertTeam=Operations');
      await page
        .getByRole('button', { name: /Remittance mismatch.*Locate the original 999/ })
        .click();
      await region.getByText(/locate the original 999/).waitFor();
      assert.equal(await region.getByText('Missing', { exact: true }).count(), 2);
      await checkPhonePanel(page, region);
      await page.goto(origin + '/runs?batch=' + batch + '&claim=' + id);
      const task = page.getByRole('group',{name:'Remittance responsibility'});
      await task.getByRole('button',{name:'Resolution paths'}).click();
      const paths = page.getByRole('dialog',{name:'Resolution paths'});
      await paths.getByText('Expected inbound reply · 999 accepted').waitFor();
      await paths.getByText('Recorded reply · Missing').waitFor();
      await paths.getByText('Acceptance event · Missing').waitFor();
      assert.equal(await paths.getByText(/999 · Sent|Prepare FinThrive/).count(),0);
      await paths.getByText('Need records from FinThrive').click();
      await paths.getByText('Prepare FinThrive follow-up').click();
      assert.match(await paths.getByLabel('Draft for FinThrive').inputValue(), /Do not retransmit/);
      await paths.getByRole('button',{name:'Close'}).click();
      for (const team of ['finance', 'admin']) {
        await page.goto(origin + '/?team=' + team);
        const row = page.getByRole('row').filter({ hasText: id.slice(0, 8).toUpperCase() });
        await row.getByText(/Finance · Verify approval audit/).waitFor();
        await row.getByText(/Operations · Verify 999 acceptance/).waitFor();
      }
      for (const e of original.events.filter((e) => ['APPROVE', 'RESERVE'].includes(e.action))) {
        await lab.db.query('UPDATE local_events SET actor_id=$1 WHERE claim_id=$2 AND action=$3', [
          e.actor_id,
          id,
          e.action,
        ]);
      }
      await check('REPLY');
      assert.equal((await auditAction('LOST_REPLY', '999_ACCEPTED')).rowCount, 1);
      await check('REPLY_AUDIT');
      await page.goto(origin + '/runs?batch=' + batch + '&claim=' + id);
      await region.getByText('Reply audit could not be verified').waitFor();
      await page.getByRole('link', { name: 'Review 835 evidence' }).click();
      await page.waitForURL(
        (u) => u.searchParams.get('tab') === 'Exceptions' && u.searchParams.get('claim') === id,
      );
      await lab.db.query(
        "UPDATE local_events SET action='999_ACCEPTED' WHERE claim_id=$1 AND action='LOST_REPLY'",
        [id],
      );
      await check('REPLY');
      await lab.db.query(
        "UPDATE local_documents SET response_kind='999',response_result='ACCEPTED',responded_at=$1 WHERE id=$2",
        [reply.respondedAt, doc.id],
      );
      assert.deepEqual(await claim(), original);
      assert.equal((await store.alerts({ team: 'Operations' })).total, 0);
      assert.equal(writes, 0);
      console.log(
        '835 conflicts verified independently and together. Restored original evidence, one payment and one 835.',
      );
    } finally {
      await browser?.close();
      await web?.close();
      api.close();
      api.closeAllConnections();
    }
  }),
);

if (process.argv.includes('--restore')) {
  await import('./exchange-referral-browser.mjs');
  await import('./reservation-referral-browser.mjs');
}
