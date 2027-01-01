import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { preview } from 'vite';
import { chromium } from 'playwright';
import { createLocalClaims } from '@rez-claims/db';
import { paymentRecordsAgree, paymentRegister, registerCSV } from '@rez-claims/contracts';
import { mockBank } from '@rez-claims/integrations';
import { operatorLab } from './operator-lab.mjs';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { checkPhonePanel, checkResizing } from './phone-layout.mjs';

await browserSandbox((lab) =>
  stage(lab, 3, async ({ ids, rows: [first, second, older], worker }) => {
    const bank = await mockBank();
    const missingRef = randomUUID();
    let visible = false,
      attempts = 0;
    const store = createLocalClaims(lab.url, undefined, false, {
      kind: 'loopback-claims-bank',
      availableCents: () => bank.client.availableCents(),
      lookup: (p) =>
        p.clientReference === older.id
          ? Promise.resolve({ ...p, state: 'ACCEPTED', bankReference: missingRef })
          : visible
            ? bank.client.lookup(p)
            : Promise.resolve(null),
      async submit(p) {
        attempts++;
        if (p.clientReference === second.id)
          return { ...p, state: 'REJECTED', bankReference: randomUUID() };
        return bank.client.submit(p);
      },
    });
    let comparisons = 0;
    store.approvalAdvisor = { complete:async({evidence})=>{
      comparisons++;
      assert.doesNotMatch(JSON.stringify(evidence), /claim|employee|12500/i);
      // The reservation is present but its signed approval was removed.
      return JSON.stringify({finding:'INSUFFICIENT',priority:'SIGNED_HISTORY',citations:['SIGNED_HISTORY']});
    }};
    const api = await operatorLab(store);
    const browser = await chromium.launch();
    let web;
    try {
      const finance = await api.issue('finance');
      for (const claim of [first, second]) {
        await api.run('reviewer', { action: 'approve', id: claim.id, version: claim.version });
        await api.run('finance', { action: 'reserve', id: claim.id, version: claim.version + 1 });
        const initiate = { action: 'initiate', id: claim.id, version: claim.version + 2 };
        await assert.rejects(api.run('finance', initiate), /command_conflict/);
        if (claim === second)
          await assert.rejects(api.run('finance', initiate), /command_conflict/);
      }
      const snapshot = async (i) => (await store.list(undefined, ids[i]))[0];
      assert.equal(paymentRegister(await snapshot(1)).rows[0].issues, 'Bank payout rejected');
      assert.equal((await store.alerts({ team: 'Finance' })).total, 2);
      const work = async (kind) => (await store.worklist({ kind })).items.map((item) => item.claim);
      assert.deepEqual(await work('BANK_CONFIRMATION_PENDING'), [first.id]);
      assert.deepEqual(await work('BANK_PAYOUT_REJECTED'), [second.id]);
      assert.deepEqual(await work('INITIATE'), []);
      const alterRejection = async (from, to) =>
        assert.equal(
          (
            await lab.db.query(
              "UPDATE audit_events SET action=$3 WHERE entity='local_claim' AND entity_id=$1 AND action=$2",
              [second.id, from, to],
            )
          ).rowCount,
          1,
        );
      await alterRejection('BANK_DISPATCH_REJECTED', 'MISSING');
      assert.deepEqual(await work('BANK_HISTORY_CONFLICT'), [second.id]);
      assert.deepEqual(await work('BANK_PAYOUT_REJECTED'), []);
      assert.equal((await snapshot(1)).claims.find((c) => c.id === second.id).bankIssue, true);
      await alterRejection('MISSING', 'BANK_DISPATCH_REJECTED');
      const duplicate = await lab.db.query(
        `INSERT INTO audit_events (entity,entity_id,action,actor,employee_id,employee_role)
        SELECT entity,entity_id,action,actor,employee_id,employee_role FROM audit_events WHERE entity_id=$1 AND action='BANK_DISPATCH_REJECTED' RETURNING id`,
        [second.id],
      );
      assert.equal(duplicate.rowCount, 1);
      assert.deepEqual(await work('BANK_HISTORY_CONFLICT'), [second.id]);
      await lab.db.query('DELETE FROM audit_events WHERE id=$1', [duplicate.rows[0].id]);
      assert.deepEqual(await work('BANK_HISTORY_CONFLICT'), []);
      const page = await browser.newPage({
        viewport: { width: 320, height: 760 },
        hasTouch: true,
        isMobile: true,
      });
      web = await preview({
        configFile: false, root: 'apps/web', preview: { host: '127.0.0.1', port: 0 },
      });
      const root = 'http://127.0.0.1:' + web.httpServer.address().port;
      const button = (name) => page.getByRole('button', { name, exact: true });
      const post = () => page.waitForResponse((r) => r.request().method() === 'POST');
      const commands = [];
      let sharedRef, detachedRef;
      let stalePayment = false;
      let stale835 = false;
      let disputedOverview = false, excessApproval = false;
      let changedReturn = false;
      let overviewDown = false;
      let denyHandoff = false;
      let specialistOnly = false;
      let activeJwt = finance.jwt;
      await page.route('**/api/**', async (route) => {
        const request = route.request(),
          url = new URL(request.url());
        const cmd = request.method() === 'POST' ? request.postDataJSON() : undefined;
        if (denyHandoff && cmd?.action === 'flag_audit')
          return route.fulfill({ status: 403, body: '' });
        if (cmd) commands.push(cmd);
        if (overviewDown && !cmd && url.pathname === '/api/operations')
          return route.fulfill({ status: 503, body: '' });
        const response = await api.request(activeJwt, cmd, url.pathname.slice(5) + url.search);
        let body = await response.text();
        // Exercise the Finance presentation independently of the reservation fault below.
        if (specialistOnly && response.ok && url.pathname === '/api/local-runs' &&
            url.searchParams.get('batch') === ids[1]) {
          const runs = JSON.parse(body);
          const claim = runs[0].claims.find(c => c.id === second.id);
          claim.approvalChecks = {reservation:true,handoff:false,signer:true};
          if (specialistOnly === 'sent') claim.auditReferredAt = new Date().toISOString();
          body = JSON.stringify(runs);
        }
        if (
          changedReturn &&
          !cmd &&
          response.ok &&
          url.pathname === '/api/local-runs' &&
          url.searchParams.get('batch') === ids[0]
        ) {
          const runs = JSON.parse(body);
          const claim = runs[0].claims.find((c) => c.id === first.id);
          claim.events.find((e) => e.action === 'PAYMENT_RETURNED').evidence_ref = randomUUID();
          body = JSON.stringify(runs);
        }
        if (
          (detachedRef || sharedRef || stalePayment || disputedOverview || excessApproval || stale835) &&
          url.pathname === '/api/operations' &&
          !cmd &&
          response.ok
        ) {
          const overview = JSON.parse(body);
          if (detachedRef) overview.rows.find(r => r.id === first.id).detachedReferences = [detachedRef];
          if (excessApproval) {
            const row = overview.rows.find(r => r.id === first.id);
            row.billed = row.amount - 1;
          }
          if (disputedOverview) overview.rows.find((r) => r.id === first.id).ledgerIssue = true;
          if (stale835)
            overview.rows.find(r => r.id === first.id).docs.find(d => d.kind === '835').state = 'Failed';
          if (stalePayment) overview.rows.find((r) => r.id === first.id).version--;
          if (sharedRef)
            overview.rows.find((r) => r.id === second.id).bank.push(sharedRef.toUpperCase());
          body = JSON.stringify(overview);
        }
        await route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body,
        });
      });
      const status = page.locator('.dispatch-status');
      const openActions = async () => {
        await page.getByRole('dialog', { name: 'Claim actions' }).waitFor({ state: 'detached' });
        await button('Claim actions').tap({ timeout: 8000 });
        await page.getByRole('dialog', { name: 'Claim actions' }).evaluate(async (el) => {
          await Promise.all(el.getAnimations().map((a) => a.finished));
        });
      };
      // The bank outcome remains visible while the 837 is disputed. Neither a
      // confirmation lookup nor a payout review may advance the claim.
      for (const [index, row, kind] of [
        [0, first, 'BANK_CONFIRMATION_PENDING'], [1, second, 'BANK_PAYOUT_REJECTED'],
      ]) {
        const before = (await snapshot(index)).claims.find(c => c.id === row.id);
        const beforeAttempts = attempts;
        const { rows: [saved] } = await lab.db.query('SELECT canonical FROM local_claims WHERE id=$1', [row.id]);
        await lab.db.query(`UPDATE local_claims SET canonical=jsonb_set(canonical,'{lines,0,units}','"9"') WHERE id=$1`, [row.id]);
        try {
          const alert = (await store.alerts({ team: 'Finance', batch: ids[index] })).rows.find(a => a.claim === row.id);
          assert.equal(alert.sourceHold, true);
          assert.deepEqual(await work(kind), []);
          await page.goto(root + '/runs?batch=' + ids[index] + '&claim=' + row.id);
          await openActions();
          await status.getByText(/Operations must verify the original 837/).waitFor();
          await checkPhonePanel(page, status);
          for (const name of ['Check bank confirmation', 'Record payout review', 'Initiate payout'])
            assert.equal(await button(name).count(), 0);
          const decision = index === 0 ? { action: 'initiate', lookupOnly: true } :
            { action: 'review_payout', amount: 12500, bankReference: before.bankDispatch.reference };
          assert.equal((await api.request(finance.jwt, {
            ...decision, id: row.id, version: before.version,
          })).status, 409);
          assert.equal(attempts, beforeAttempts);
        } finally {
          await lab.db.query('UPDATE local_claims SET canonical=$2 WHERE id=$1', [row.id, saved.canonical]);
        }
        assert.deepEqual((await snapshot(index)).claims.find(c => c.id === row.id), before);
        assert.deepEqual(await work(kind), [row.id]);
      }
      // Stop the open claim's polling before introducing a new audit fault.
      // Only the explicit authorization probes below should request an analysis.
      await page.goto('about:blank');
      await alterRejection('RESERVE', 'MISSING');
      const auditAlerts = async () =>
        (await store.alerts({ team: 'Finance', batch: ids[1] })).rows.map((r) => r.kind);
      assert.deepEqual(await auditAlerts(), ['Approval audit conflict']);
      assert.deepEqual(await work('APPROVAL_AUDIT_CONFLICT'), [second.id]);
      assert.deepEqual(await work('BANK_HISTORY_CONFLICT'), []);
      assert.deepEqual(await work('BANK_PAYOUT_REJECTED'), []);
      const disputed = await snapshot(1);
      assert.ok(disputed.claims.find((c) => c.id === second.id).approvalAuditIssue);
      const revision = disputed.claims.find(c=>c.id===second.id).version;
      const analysis = 'approval-analysis?batch='+ids[1]+'&claim='+second.id+'&version=';
      assert.equal((await api.request((await api.issue('observer')).jwt,undefined,analysis+revision)).status,403);
      assert.equal((await api.request(finance.jwt,undefined,analysis+(revision+1))).status,409);
      assert.equal(comparisons,0);
      const advisory=await api.request(finance.jwt,undefined,analysis+revision);
      assert.equal(advisory.status,200);
      assert.deepEqual(disputed.claims.find(c=>c.id===second.id).approvalChecks,
        {reservation:false,handoff:true,signer:true});
      assert.equal((await advisory.json()).priority,'SIGNED_HISTORY');
      assert.equal(comparisons,1);
      assert.match(paymentRegister(disputed).rows[0].issues, /Check approval audit/);
      const hold = page.getByRole('alert', { name: 'Approval audit conflict' });
      await page.goto(root + '/?search=' + second.id + '&team=finance&stage=Payment');
      await page
        .locator('tbody tr')
        .getByText('Finance · Verify approval audit')
        .waitFor({ timeout: 8000 });
      await page.goto(root + '/operations?tab=Payments&run=' + ids[1] + '&claim=' + second.id);
      await hold
        .getByText(/Ask Operations to verify the signed records/)
        .waitFor({ timeout: 8000 });
      await checkPhonePanel(page, hold);
      await button('Audit trail').tap();
      const trail = page.getByRole('dialog', { name: 'Claim audit trail' });
      await trail.getByText(/Compare the approval, reservation/).waitFor({ timeout: 8000 });
      assert.equal(
        await trail.getByRole('link', { name: 'View signed and service audit records' }).count(),
        0,
      );
      await page.goto(root + '/runs?batch=' + ids[1] + '&claim=' + second.id);
      await openActions();
      await hold.waitFor({ timeout: 8000 });
      await checkPhonePanel(page, hold);
      assert.equal(await button('Initiate payout').count(), 0);
      assert.equal(commands.length, 0);
      for (specialistOnly of ['pending', 'sent']) {
        await page.reload();
        await openActions();
        await hold.getByText(specialistOnly === 'sent' ? 'Flagged for Operations' : 'Signed handoff unverified').waitFor();
        assert.deepEqual(await hold.getByRole('button').allTextContents(),
          specialistOnly === 'sent' ? [] : ['Flag for Operations']);
        assert.equal(await page.getByRole('link', {name:'Review batch evidence'}).count(),0);
        await checkPhonePanel(page, hold);
      }
      specialistOnly = false;
      assert.equal(commands.length,0);
      activeJwt = (await api.issue('observer')).jwt;
      await page.goto(root + '/runs?batch=' + ids[1] + '&claim=' + second.id);
      await button('Audit trail').tap();
      await trail.getByText(/Check the signed records/).waitFor({ timeout: 8000 });
      await trail.getByRole('link', { name: 'View signed and service audit records' }).tap();
      await page.getByLabel('Search audit history').waitFor({ timeout: 8000 });
      assert.equal(await page.getByLabel('Search audit history').inputValue(), second.id);
      activeJwt = finance.jwt;
      await page.goto(root + '/runs?batch=' + ids[1] + '&claim=' + second.id);
      // The alerts panel remounts when the selected batch loads.
      await button('Audit trail').waitFor({ timeout: 8000 });
      await button('Run tools').tap({ timeout: 8000 });
      await page.getByText(/Bank totals paused/).waitFor({timeout:8000});
      assert.equal(await page.getByRole('region', {name:'Test funding account'}).count(),0);
      await page
        .locator('summary')
        .filter({ hasText: 'Operational alerts' })
        .first()
        .tap({ timeout: 8000 });
      const alert = page.getByRole('button', { name: /Approval audit conflict/ });
      await alert.getByText(/Compare the approval and reservation/).waitFor({ timeout: 8000 });
      await checkPhonePanel(page, page.locator('.operational-alerts'));
      await page.getByRole('button', { name: /Open worklist/ }).tap();
      await page.getByLabel('Needs attention').selectOption('APPROVAL_AUDIT_CONFLICT');
      const item = page.locator('.worklist .work-item').filter({ hasText: 'Check approval audit' });
      await item.waitFor({ timeout: 8000 });
      await checkPhonePanel(page, page.locator('.worklist'));
      await item.tap();
      await openActions();
      await hold.waitFor({ timeout: 8000 });
      const priorAttempts = attempts;
      await button('Review checks step by step').tap();
      await hold.getByText('Compare payment records').waitFor();
      await button('View audit trail').tap();
      assert.deepEqual(await trail.locator('.trail-identifiers dt').allTextContents(), ['Claim','Receipt']);
      await trail.getByRole('button',{name:'Open guided review'}).tap();
      await trail.waitFor({state:'detached'});
      await hold.getByText('Compare payment records').waitFor();
      await button('Check signed evidence').tap();
      await button('Previous check').tap();
      await button('Check signed evidence').tap();
      await button('Review next action').tap();
      assert.equal(commands.length, 0);
      await button('Flag for Operations').tap();
      await button('Cancel').tap();
      assert.equal(commands.length, 0);
      await button('Flag for Operations').tap();
      // A denied handoff must leave confirmation and show the failure inside the drawer.
      denyHandoff = true;
      await button('Confirm handoff').tap();
      await hold.getByText(/Your role cannot perform/).waitFor();
      assert.equal(await button('Confirm handoff').count(), 0);
      assert.equal(commands.length, 0);
      denyHandoff = false;
      await hold.getByRole('button', { name: 'Recheck records' }).tap();
      await button('Flag for Operations').tap();
      await button('Confirm handoff').tap();
      await page.getByText('Blocked pending Operations', { exact: true }).waitFor();
      await openActions();
      await hold.getByText(/Flagged for Operations/).waitFor();
      await hold.getByRole('button', { name: 'Recheck records' }).tap();
      await hold.getByText(/Still blocked pending Operations/).waitFor();
      assert.deepEqual(commands.map(c => c.action), ['flag_audit']);
      assert.equal(attempts, priorAttempts);
      assert.equal(await button('Flag for Operations').count(), 0);
      assert.equal(await button('Initiate payout').count(), 0);
      await checkPhonePanel(page, hold);
      await hold.getByRole('link', { name: 'View Operations queue' }).tap();
      const referrals = page.getByRole('region', { name: 'Operations work queue' });
      const referral = referrals.getByRole('link').filter({ hasText: second.id.slice(0,8).toUpperCase() });
      await referral.waitFor({ timeout: 8000 });
      await checkPhonePanel(page, referrals);
      await referral.tap();
      await page.getByText('Back to Operations', {exact: true}).waitFor({ timeout: 8000 });
      await openActions();
      await hold.waitFor();
      await alterRejection('MISSING', 'RESERVE');
      // A fresh read can remove the resolved blocker in-place, even without a
      // claim revision change. The separate payout rejection still needs Finance.
      await hold.getByRole('button', { name: 'Recheck records' }).tap();
      await hold.waitFor({ state: 'detached', timeout: 8000 });
      await page.getByRole('region', { name: 'Claim responsibilities', includeHidden: true })
        .getByText('Review rejected payout', { exact: true }).waitFor({ state: 'attached', timeout: 8000 });
      assert.deepEqual(commands.map(c => c.action), ['flag_audit']);
      assert.equal(attempts, priorAttempts);
      assert.deepEqual(await auditAlerts(), ['Bank payout rejected']);
      assert.deepEqual(await work('APPROVAL_AUDIT_CONFLICT'), []);
      await page.goto(root + '/operations');
      await referrals.getByText('No referrals awaiting Operations.').waitFor({timeout:8000});
      assert.equal(await referral.count(), 0);
      await page.getByRole('link',{name:'Payment transactions'}).tap();
      const report = page.getByRole('region',{name:'Payment transactions'});
      await report.getByLabel('Stage').selectOption('PAYMENT_RESERVED');
      await report.getByText(/2 transactions .*Net settled change .*0.00/).waitFor();
      assert.equal(await report.locator('.claim-event').count(),2);
      const exported = page.waitForEvent('download');
      await report.getByText('Export CSV').tap();
      const csv = await readFile(await (await exported).path(),'utf8');
      assert.equal(csv.trim().split('\n').length,3);
      assert.ok(csv.includes(first.id) && csv.includes(second.id) && !csv.includes(older.id));
      assert.equal((await api.request((await api.issue('reviewer')).jwt,undefined,
        'transactions.csv?org=&stage=&from=&through=')).status,403);
      await report.getByText('Close history').tap();
      const cards = page.locator('.overview-metrics .card');
      for (const title of ['Received today','Exceptions','Net settled','Approved unpaid']) {
        const card = cards.filter({hasText:title});
        const value = await card.locator('b').innerText();
        await card.tap();
        const results = page.getByRole('region',{name:title,exact:true});
        await results.waitFor();
        assert.ok((await results.locator('h2').innerText()).includes(value));
        assert.equal(await card.getAttribute('aria-current'),'page');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      const unpaid = page.getByRole('region',{name:'Approved unpaid'});
      const paymentRow = unpaid.locator('.claim-event a').filter({hasText:second.id.slice(0,8).toUpperCase()});
      await paymentRow.tap();
      await page.getByRole('button',{name:'Back to Operations'}).tap();
      await paymentRow.waitFor();
      await unpaid.getByRole('link',{name:'Back to overview'}).tap();
      await referrals.waitFor();

      for (const [claim, title] of [
        [first, 'Check bank confirmation'],
        [second, 'Review rejected payout'],
      ]) {
        await page.goto(root + '/?search=' + claim.id + '&team=finance&stage=Payment');
        await page
          .locator('tbody tr')
          .getByText('Finance · ' + title, { exact: true })
          .waitFor({ timeout: 8000 });
      }
      await page.goto(root + '/runs?batch=' + ids[1] + '&claim=' + second.id);
      const tasks = page.getByRole('region', { name: 'Claim responsibilities' });
      await tasks.getByText('Review rejected payout', { exact: true }).waitFor({ timeout: 8000 });
      await button('Audit trail').tap();
      const audit = page.getByRole('dialog', { name: 'Claim audit trail' });
      await audit.getByText(/Finance flagged approval records for Operations/).waitFor();
      await audit.getByText('Bank instruction authorized', { exact: true }).waitFor();
      await audit.getByText('Bank rejection recorded', { exact: true }).waitFor();
      await audit.getByText(/Funds remain reserved/).waitFor();
      await button('Close audit trail').tap();
      await audit.waitFor({ state: 'detached' });
      await openActions();
      await status.getByText('Bank payout rejected').waitFor();
      assert.equal(await button('Initiate payout').count(), 0);
      assert.equal(await button('Check bank confirmation').count(), 0);
      await checkPhonePanel(page, status);
      const held = (await snapshot(1)).claims.find((c) => c.id === second.id);
      const review = {
        action: 'review_payout',
        id: held.id,
        version: held.version,
        bankReference: held.bankDispatch.reference,
        amount: 12500,
      };
      await api.denied('reviewer', review);
      for (const change of [
        { amount: 12501 },
        { bankReference: first.id },
        { version: held.version - 1 },
      ])
        assert.equal((await api.request(finance.jwt, { ...review, ...change })).status, 409);
      page.once('dialog', (dialog) => dialog.accept());
      const decision = post();
      await button('Record payout review').tap({ timeout: 8000 });
      assert.equal((await decision).status(), 200);
      await tasks
        .getByText('Keep rejected payout on hold', { exact: true })
        .waitFor({ timeout: 8000 });
      await openActions();
      await status.getByText('Rejection reviewed · Funds on hold').waitFor({ timeout: 8000 });
      assert.equal(await button('Record payout review').count(), 0);
      assert.equal((await api.request(finance.jwt, review)).status, 409);
      const reviewed = await snapshot(1);
      const reviewedClaim = reviewed.claims.find((c) => c.id === held.id);
      assert.equal(reviewedClaim.events.filter((e) => e.action === 'PAYOUT_REVIEWED').length, 1);
      assert.equal(
        reviewedClaim.documents.some((d) => d.kind === '835'),
        false,
      );
      assert.equal(paymentRegister(reviewed).reserved, 12500);
      assert.equal(paymentRegister(reviewed).paid, 0);
      assert.deepEqual(await work('BANK_PAYOUT_REVIEWED'), [held.id]);
      assert.deepEqual(await work('BANK_PAYOUT_REJECTED'), []);
      assert.deepEqual(await work('INITIATE'), []);
      await alterRejection('PAYOUT_REVIEWED', 'MISSING');
      assert.deepEqual(await work('BANK_HISTORY_CONFLICT'), [held.id]);
      await alterRejection('MISSING', 'PAYOUT_REVIEWED');
      const holds = page.getByRole('region', { name: 'Bank holds' });
      const daily = page.getByRole('button', { name: 'Download daily CSV' });
      excessApproval = true;
      await page.goto(root + '/operations?tab=Reports');
      const proof = page.getByRole('region', { name: 'Payment evidence' });
      await proof.locator('strong').filter({hasText:'Approved amount exceeds billed charges'}).waitFor({timeout:8000});
      await proof.getByLabel('Filter payment evidence').selectOption('Approved amount exceeds billed charges');
      await proof.getByText('Billed $124.99 · Approved $125.00 · Excess $0.01').waitFor({timeout:8000});
      assert.equal(await daily.count(), 0);
      assert.equal(await page.getByRole('region', {name:'Payment follow-up'}).count(), 0);
      const size = page.viewportSize();
      for (const width of [320, 1440]) {
        await page.setViewportSize({width, height: 850});
        await checkPhonePanel(page, proof);
        if (process.env.CHARGE_SHOTS) await proof.screenshot({path:process.env.CHARGE_SHOTS+width+'.png'});
      }
      await page.setViewportSize(size);
      excessApproval = false;
      await page.goto(root + '/operations?tab=Reports');
      await holds.getByText('Awaiting bank confirmation · 1').waitFor({ timeout: 8000 });
      await holds.getByText('Reviewed rejection · 1').tap();
      await holds
        .getByText(/Reserved on pending or rejected instructions · .250.00/)
        .waitFor({ timeout: 8000 });
      await daily.waitFor();
      await checkPhonePanel(page, holds);
      const exports = [];
      page.on('download', (file) => exports.push(file));
      await page.route(
        '**/api/daily-report.csv*',
        async (route) => {
          await api.run('reviewer', { action: 'approve', id: older.id, version: older.version });
          await route.fallback();
        },
        { times: 1 },
      );
      await daily.tap();
      await page.getByText(/The report changed/).waitFor({ timeout: 8000 });
      await page
        .getByRole('heading', { name: 'Payment position' })
        .locator('..')
        .getByText('$375.00')
        .first()
        .waitFor({ timeout: 8000 });
      assert.equal(exports.length, 0);
      const followUp = page.getByRole('region',{name:'Payment follow-up'});
      await followUp.getByText('Evidence required').waitFor();
      const exceptionStage = followUp.locator('.stage-balance').filter({hasText:'Review return or exception'});
      await exceptionStage.locator('summary').click();
      await exceptionStage.getByText('$125.00 outstanding').waitFor();
      assert.ok(await exceptionStage.locator('summary').evaluate(el =>
        parseFloat(getComputedStyle(el).paddingInlineStart) >= 12));
      await exceptionStage.getByText('Unsettled · $125.00').waitFor();
      assert.equal(await exceptionStage.getByRole('link').getAttribute('href'),
        '/operations?tab=Payments&run=' + ids[1] + '&claim=' + second.id);
      await followUp.getByText(/Exception reasons/).click();
      await followUp.locator('.op-line').filter({hasText:'Payout rejected'}).getByText('1', {exact:true}).waitFor();
      await checkPhonePanel(page,followUp);
      if(process.env.PLAN_SHOTS){
        const previous=page.viewportSize();
        for(const width of [320,1440]){
          await page.setViewportSize({width,height:800});
          await followUp.screenshot({path:process.env.PLAN_SHOTS+'follow-'+width+'.png'});
        }
        await page.setViewportSize(previous);
      }
      await page.getByLabel('Exchange source').selectOption('local');
      const [saved] = await Promise.all([
        page.waitForEvent('download', { timeout: 8000 }),
        daily.tap(),
      ]);
      assert.equal(saved.suggestedFilename(), 'synthetic-claims-report.csv');
      const dailyText = await readFile(await saved.path(), 'utf8');
      assert.match(dailyText, /dateUTC,received,approved/);
      assert.ok(!dailyText.includes(older.id) && !dailyText.includes(review.bankReference));
      const delayed = Promise.withResolvers();
      await page.route(
        '**/api/daily-report.csv*',
        async (route) => {
          const result = await api.request(activeJwt, undefined, 'daily-report.csv?source=local');
          delayed.resolve({ route, body: await result.text() });
        },
        { times: 1 },
      );
      await daily.tap();
      const heldCsv = await delayed.promise;
      await page.getByLabel('Exchange source').selectOption('s3');
      await heldCsv.route.fulfill({
        body: heldCsv.body,
        contentType: 'text/csv',
        headers: { 'content-disposition': 'attachment; filename="synthetic-claims-report.csv"' },
      });
      assert.equal(await holds.count(), 0);
      assert.equal(await daily.count(), 0);
      await page.goto(root + '/runs?batch=' + ids[0] + '&claim=' + first.id);
      await openActions();
      await status.getByText('Bank confirmation pending').waitFor();
      assert.equal(await page.getByText('Initiate payout', { exact: true }).count(), 0);
      const lookup = button('Check bank confirmation');
      await checkPhonePanel(page, status);
      await checkPhonePanel(page, lookup.locator('..'));
      const unavailable = post();
      await lookup.tap();
      assert.equal((await unavailable).status(), 409);
      await page
        .getByRole('dialog', { name: 'Claim actions' })
        .getByText('Bank review required')
        .waitFor();
      assert.equal(commands.at(-1).lookupOnly, true);
      visible = true;
      const successful = post();
      await lookup.tap();
      assert.equal((await successful).status(), 200);
      await openActions();
      await status.getByText('Bank accepted the instruction').waitFor();
      const payment = { clientReference: first.id, amountCents: 12500 };
      const accepted = await bank.client.lookup(payment);
      await status.getByText('Bank reference · ' + accepted.bankReference).waitFor();
      await checkPhonePanel(page, status);
      const settle = button('Verify and record settlement');
      await checkPhonePanel(page, settle.locator('..'));
      const early = post();
      await settle.tap();
      assert.equal((await early).status(), 409);
      assert.equal(commands.at(-1).bankReference, accepted.bankReference);
      assert.equal(paymentRegister(await snapshot(0)).paid, 0);
      const rejected = (await snapshot(1)).claims.find((c) => c.id === second.id).bankDispatch
        .reference;
      const beforeSearch = commands.length;
      // Browser-only collision. The two claim records in PostgreSQL remain distinct.
      sharedRef = accepted.bankReference;
      await page.goto(root + '/operations?tab=Reports');
      const evidence = page.getByRole('region', { name: 'Payment evidence', exact: true });
      await evidence.getByLabel('Filter payment evidence').selectOption('Shared bank reference');
      assert.equal(await evidence.locator('.op-line').count(), 2);
      assert.equal(await daily.count(), 0);
      assert.equal(await page.getByRole('heading', { name: 'Payment position' }).count(), 0);
      assert.equal(await followUp.count(), 0);
      await holds.getByText(/Reserved on pending or rejected instructions · .0.00/).waitFor();
      await checkPhonePanel(page, evidence);
      await evidence.locator('a[href="/operations?tab=Payments&run=' + ids[0] + '&claim=' + first.id + '"]').tap();
      const collision = page.getByRole('region', { name: 'Shared bank reference' });
      await collision.getByText(/Multiple claims use this reference/).waitFor();
      assert.equal(await collision.getByRole('link').count(), 2);
      await checkPhonePanel(page, collision);
      assert.equal(commands.length, beforeSearch);
      sharedRef = undefined;
      await page.goto(root + '/operations?tab=Payments&run=' + ids[0]);
      const lookupPanel = page.getByRole('region', { name: 'Bank reference history' });
      const find = lookupPanel.getByRole('searchbox');
      await find.fill(rejected);
      await lookupPanel
        .getByText('Bank instruction rejected', { exact: true })
        .waitFor({ timeout: 8000 });
      await lookupPanel.getByText(/Finance reviewed the rejection/).waitFor({ timeout: 8000 });
      await checkPhonePanel(page, lookupPanel);
      await find.fill(accepted.bankReference);
      await lookupPanel
        .getByText('Bank instruction accepted', { exact: true })
        .waitFor({ timeout: 8000 });
      await lookupPanel.getByText(/Awaiting settlement/).waitFor();
      await page.getByLabel('Import synthetic settlement CSV').setInputFiles({
        name: 'trace.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(
          'trace,bankReference,amountCents\n' + first.id + ',' + first.id.toUpperCase() + ',12500',
        ),
      });
      const copied = page.locator('.op-line').filter({ hasText: 'Claim trace used as bank reference' });
      await copied.getByText(/Use the bank statement reference/).waitFor({ timeout: 8000 });
      assert.equal(await button('Record settlement').count(), 0);
      assert.equal(commands.length, beforeSearch);
      await checkPhonePanel(page, copied);
      if (process.env.TRACE_SHOTS) {
        const originalSize = page.viewportSize();
        for (const width of [320, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await copied.screenshot({ path: process.env.TRACE_SHOTS + width + '.png' });
        }
        await page.setViewportSize(originalSize);
      }
      await page.getByLabel('Import synthetic settlement CSV').setInputFiles({
        name: 'expected.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(
          'trace,bankReference,amountCents\n' + first.id + ',' + accepted.bankReference + ',12500',
        ),
      });
      await button('Record settlement').waitFor({ timeout: 8000 });
      // A newer overview may see a dispute while the claim detail and
      // imported statement still agree. Preserve the file for rechecking.
      disputedOverview = true;
      await button('Refresh').tap();
      await page.getByText('Verify the run ledger in Payment batches before recording settlement.').waitFor();
      await page.getByText('Refresh Operations to check the latest postings.').waitFor();
      assert.equal(await button('Record settlement').count(), 0);
      assert.equal(commands.length, beforeSearch);
      disputedOverview = false;
      await button('Refresh').tap();
      await button('Record settlement').waitFor({ timeout: 12000 });
      const conflict = async (reference) => {
        sharedRef = reference;
        await button('Refresh').tap();
        await page.getByText(/Bank reference shared with another claim/).waitFor({ timeout: 8000 });
      };
      const clearConflict = async () => {
        sharedRef = undefined;
        await button('Refresh').tap();
        await page
          .getByText(/Bank reference shared with another claim/)
          .waitFor({ state: 'detached' });
      };
      await conflict(accepted.bankReference);
      assert.equal(await button('Record settlement').count(), 0);
      await lookupPanel.getByText(/Multiple claims use this reference/).waitFor();
      assert.equal(await lookupPanel.getByRole('link').count(), 2);
      for (const [i, claim] of [first, second].entries())
        assert.equal(
          await lookupPanel
            .getByRole('link', { name: 'Review claim ' + claim.id.slice(0, 8) })
            .getAttribute('href'),
          '/runs?batch=' + ids[i] + '&claim=' + claim.id,
        );
      await checkPhonePanel(page, lookupPanel);
      await clearConflict();
      await button('Record settlement').waitFor({ timeout: 8000 });
      const rename = async (from, to) =>
        assert.equal(
          (
            await lab.db.query(
              "UPDATE audit_events SET action=$3 WHERE entity='local_claim' AND entity_id=$1 AND action=$2",
              [first.id, from, to],
            )
          ).rowCount,
          1,
        );
      await rename('APPROVE', 'MISSING');
      await page
        .getByText('Verify the approval and independent Finance reservation before posting.')
        .waitFor({ timeout: 12000 });
      assert.equal(await button('Record settlement').count(), 0);
      await rename('MISSING', 'APPROVE');
      await button('Record settlement').waitFor({ timeout: 22000 });
      assert.equal(commands.length, beforeSearch);
      await page.goto(root + '/runs?batch=' + ids[0] + '&claim=' + first.id);
      await openActions();
      await settle.waitFor();
      bank.settle(first.id);
      const confirmed = post();
      await settle.tap();
      assert.equal((await confirmed).status(), 200);
      await worker.tick();
      assert.equal(paymentRegister(await snapshot(0)).paid, 12500);
      await page.goto(root + '/operations?tab=Payments&run=' + ids[0]);
      const form = page.locator('.dispatch-return');
      await form.waitFor();
      assert.equal(
        await page.getByRole('region', { name: 'Payment authorization test' }).count(),
        0,
      );
      await checkPhonePanel(page, form);
      const settledClaim = (await snapshot(0)).claims.find((r) => r.id === first.id);
      const settledRow = (await store.overview()).rows.find((r) => r.id === first.id);
      assert.ok(paymentRecordsAgree(ids[0], settledClaim, settledRow));
      const remittance = settledRow.docs.find(d => d.kind === '835');
      assert.equal(remittance.state, 'Sent');
      const others = settledRow.docs.filter(d => d.kind !== '835');
      for (const docs of [others, [...others,remittance,remittance],
        ...[{id:randomUUID()}, {state:'Queued'}, {state:'Failed'}, {requested:!remittance.requested}]
          .map(patch => [...others,{...remittance,...patch}])]) {
        assert.equal(paymentRecordsAgree(ids[0], settledClaim, {...settledRow,docs}),false);
      }
      const hidden = structuredClone(settledClaim);
      hidden.documents.find(d => d.kind === '835').summary = null;
      assert.equal(paymentRecordsAgree(ids[0], hidden, settledRow), false);
      hidden.responseIssue = true;
      assert.ok(paymentRecordsAgree(ids[0], hidden, {...settledRow, responseIssue: true}));
      const fresh = await snapshot(0);
      for (const corrupt of [
        l => { l.paid--; l.adjustment++; },
        l => { l.code = 'OTHER'; },
        l => { l.serviceDate = '2000-01-01'; },
        l => { l.modifiers = ['XX']; },
        l => { l.units = '99'; },
        l => { l.adjustment++; },
      ]) {
        const changed = structuredClone(fresh);
        const affected = changed.claims.find(c => c.id === first.id);
        corrupt(affected.documents.find(d => d.kind === '835').summary.lines[0]);
        assert.equal(paymentRecordsAgree(ids[0], affected, settledRow),false);
        assert.match(paymentRegister(changed).rows[0].issues,/Remittance mismatch/);
      }
      for (const change of [
        { version: undefined },
        { receipt: randomUUID() },
        { returnReference: randomUUID() },
        { unmatchedReference: randomUUID() },
        { bank: [] },
        { approvalAuditIssue: true },
      ])
        assert.equal(
          paymentRecordsAgree(ids[0], settledClaim, { ...settledRow, ...change }),
          false,
        );
      const detailUrl = root + '/operations?tab=Payments&run=' + ids[0] + '&claim=' + first.id;
      const lines = page.locator('.claim-payment .remittance-lines');
      await page.goto(detailUrl);
      await lines.locator('summary').tap();
      await lines.getByText(/Bank settlement recorded/).waitFor();
      assert.deepEqual(await lines.locator('dd').allTextContents(),
        ['$300.00', '$300.00', '$175.00', '$175.00', '$125.00', '$125.00']);
      await checkPhonePanel(page, lines);
      await checkResizing(page, lines);
      stale835 = true;
      await button('Refresh').tap();
      await page.getByRole('heading', { name: 'Payment unavailable' }).waitFor();
      assert.equal(await lines.count(), 0);
      stale835 = false;
      await page.goto(root + '/operations?tab=Payments&run=' + ids[0]);
      await form.waitFor();
      const beforeRefresh = commands.length;
      await find.fill(accepted.bankReference);
      await lookupPanel.getByText(/Settlement · /).waitFor();
      await conflict(accepted.bankReference);
      assert.equal(await form.count(), 0);
      await clearConflict();
      await form.waitFor();
      stale835 = true;
      await button('Refresh').tap();
      await page.getByText(/Payment records differ/).waitFor({ timeout: 8000 });
      assert.equal(await form.count(), 0);
      await lookupPanel.getByText(/Payment records disagree/).waitFor();
      stale835 = false;
      await button('Refresh').tap();
      await form.waitFor();
      stalePayment = true;
      await button('Refresh').tap();
      await page.getByText(/Payment records differ/).waitFor({ timeout: 8000 });
      assert.equal(await form.count(), 0);
      await lookupPanel.getByText(/Payment records disagree/).waitFor();
      assert.equal(await lookupPanel.locator('article').count(), 0);
      overviewDown = true;
      await button('Refresh').tap();
      await lookupPanel.getByText(/Payment history unavailable/).waitFor();
      assert.equal(await form.count(), 0);
      overviewDown = false;
      stalePayment = false;
      await button('Refresh').tap();
      await form.waitFor();
      assert.equal(commands.length, beforeRefresh);
      const initialSource = (await lab.db.query('SELECT canonical FROM local_claims WHERE id=$1', [first.id])).rows[0];
      await lab.db.query(`UPDATE local_claims SET canonical=jsonb_set(canonical,'{lines,0,units}','"9"') WHERE id=$1`, [first.id]);
      try {
        await button('Refresh').tap();
        await page.getByText(/Verify original 837/).first().waitFor({ timeout: 8000 });
        await form.waitFor({ state: 'detached' });
        assert.equal(commands.length, beforeRefresh);
      } finally {
        await lab.db.query('UPDATE local_claims SET canonical=$2 WHERE id=$1', [first.id, initialSource.canonical]);
      }
      await button('Refresh').tap();
      await form.waitFor();
      bank.returnFunds(first.id);
      const returned = await bank.client.lookup(payment);
      await form.getByLabel('Return reference').fill(returned.returnReference);
      page.once('dialog', (d) => d.accept());
      const reversal = post();
      await button('Verify and record return').tap();
      assert.equal((await reversal).status(), 200);
      await form.waitFor({ state: 'detached' });
      const register = paymentRegister(await snapshot(0));
      assert.equal(register.paid, 0);
      assert.equal(register.outstanding, 12500);
      assert.equal(register.rows[0].returnedCents, 12500);
      assert.equal(register.returned, 12500);
      assert.equal(register.rows[0].returnReference, returned.returnReference);
      assert.equal(register.rows[0].reference, accepted.bankReference);
      assert.ok(register.rows[0].returnedAt);
      const legacy = registerCSV(register, 'recovery-v1');
      assert.equal(
        legacy.split('\r\n')[0],
        '"scenario","trace","approvedCents","outstandingCents","reservedCents","paidCents","returnedCents","unmatchedCents","payment","remittance","reference","settledAt","issues","verification"',
      );
      assert.ok(!legacy.includes(returned.returnReference));
      const inconsistent = await snapshot(0);
      const posted = inconsistent.claims
        .find((c) => c.id === first.id)
        .events.find((e) => e.action === 'PAYMENT_RETURNED');
      posted.evidence_ref = accepted.bankReference;
      assert.match(paymentRegister(inconsistent).rows[0].issues, /Check return evidence/);
      posted.evidence_ref = returned.returnReference;
      posted.amount--;
      assert.equal(paymentRegister(inconsistent).rows[0].verification, 'Needs verification');
      await page.goto(detailUrl);
      await lines.locator('summary').tap();
      await lines.getByText(/bank returned .*Net paid \$0\.00/).waitFor();
      assert.equal(await lines.locator('dd').last().innerText(), '$125.00');
      await page.goto(root + '/operations?tab=Payments&run=' + ids[1]);
      const beforeLookup = commands.length;
      const history = page.getByRole('region', { name: 'Bank reference history' });
      const keyInput = history.getByRole('searchbox');
      await keyInput.fill(accepted.bankReference.toUpperCase());
      await history.getByText('Settlement · $125.00', { exact: true }).waitFor({ timeout: 8000 });
      await history.getByText(/Net paid \$0.00/).waitFor();
      await history.getByText(/835 document/).waitFor();
      const paymentLink = history.getByRole('link', { name: 'Review payment and 835' });
      assert.equal(await paymentLink.getAttribute('href'), new URL(detailUrl).pathname + new URL(detailUrl).search);
      detachedRef = accepted.bankReference;
      await button('Refresh').tap();
      await history.getByText(/The ledger reserves this reference/).waitFor({ timeout: 8000 });
      assert.equal(await history.getByText(/Net paid/).count(), 0);
      assert.equal(await paymentLink.count(), 0);
      await checkPhonePanel(page, history);
      if (process.env.PLAN_SHOTS) {
        const originalSize = page.viewportSize();
        for (const width of [320, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await history.screenshot({ path: process.env.PLAN_SHOTS + 'detached-' + width + '.png' });
        }
        await page.setViewportSize(originalSize);
      }
      detachedRef = undefined;
      sharedRef = returned.returnReference;
      await button('Refresh').tap();
      await history
        .getByText(/Another claim uses a linked bank reference/)
        .waitFor({ timeout: 8000 });
      assert.equal(await history.getByText(/Net paid/).count(), 0);
      assert.equal(await paymentLink.count(), 0);
      await button('Compare linked claims').tap();
      await history.getByText(/Multiple claims use this reference/).waitFor();
      sharedRef = undefined;
      await button('Refresh').tap();
      await history
        .getByText(/Return · /)
        .first()
        .waitFor({ timeout: 8000 });
      await keyInput.fill(accepted.bankReference.toUpperCase());
      await history.getByText(/Net paid/).waitFor();
      // Keep the settlement reference and version intact. Only the linked return changes.
      changedReturn = true;
      await history.getByText(/Payment records disagree/).waitFor({ timeout: 12000 });
      assert.equal(await history.locator('article').count(), 0);
      await checkPhonePanel(page, history);
      changedReturn = false;
      await history
        .getByText('Return reference · ' + returned.returnReference)
        .waitFor({ timeout: 12000 });
      assert.equal(await keyInput.inputValue(), accepted.bankReference.toUpperCase());
      assert.equal(commands.length, beforeLookup);
      await rename('RESERVE', 'MISSING');
      await history.getByText('Check approval and reservation records').waitFor({ timeout: 12000 });
      assert.equal(await history.getByText(/Net paid/).count(), 0);
      await checkPhonePanel(page, history);
      await rename('MISSING', 'RESERVE');
      // The overview can poll every 15s, independently of the five-second bank lookup.
      // Refresh both snapshots after repairing the audit row in the disposable database.
      await button('Refresh').tap();
      await history.getByText(/Net paid \$0.00/).waitFor({ timeout: 15000 });
      await keyInput.fill(randomUUID());
      await history.getByText(/No exact posting/).waitFor();
      assert.equal(await history.locator('article').count(), 0);
      await page.getByLabel('Import synthetic settlement CSV').setInputFiles({
        name: 'reused.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(
          [
            'trace,bankReference,amountCents',
            [second.id, returned.returnReference, 12500].join(','),
          ].join('\n'),
        ),
      });
      await button('Inspect prior posting').tap({ timeout: 8000 });
      await history.getByText('Return · $125.00', { exact: true }).waitFor({ timeout: 8000 });
      assert.equal(await keyInput.inputValue(), returned.returnReference);
      assert.equal(await button('Record settlement').count(), 0);
      assert.equal(new URL(page.url()).searchParams.get('run'), ids[1]);
      await checkPhonePanel(page, history);
      await checkResizing(page, history);
      assert.equal(commands.length, beforeLookup);
      await history.getByRole('link', { name: 'Open original claim and history' }).tap();
      await page.waitForURL(root + '/runs?batch=' + ids[0] + '&claim=' + first.id);
      await button('Run tools').click();
      const account = page.getByRole('region', { name: 'Test funding account' });
      await account.getByText('SYN-PROVIDER', {exact:true}).waitFor();
      assert.deepEqual(await account.locator('.funding-parties b').allTextContents(),
        ['WakeMed', 'Rezilient', 'SYN-PROVIDER']);
      await checkPhonePanel(page, account);
      if (process.env.PLAN_SHOTS) {
        for (const width of [1440,320]) {
          await page.setViewportSize({width,height:760});
          await account.screenshot({path:process.env.PLAN_SHOTS+'funding-'+width+'.png'});
        }
      }
      const panel = page.locator('.payment-register');
      await panel.locator('summary').click();
      await panel.getByLabel('Payment view').selectOption('Returned');
      const search = panel.getByLabel('Find payment');
      await search.fill(randomUUID());
      await panel.getByText('No payments in this view.').waitFor();
      const downloadRegister = panel.getByRole('button', { name: /Export full register/ });
      const endpoint = 'payment-register.csv?batch=' + ids[0];
      await page.route(
        '**/api/payment-register.csv*',
        (route) => route.fulfill({ status: 503, json: { error: 'payment_read_unavailable' } }),
        { times: 1 },
      );
      await downloadRegister.tap();
      await panel.getByText(/Payment records could not be loaded/).waitFor({ timeout: 8000 });
      assert.equal(await downloadRegister.isEnabled(), true);
      assert.equal(exports.length, 1);
      assert.equal(await panel.getByText(/Totals and export paused/).count(), 0);
      await page.route(
        '**/api/payment-register.csv*',
        async (route) => {
          await rename('APPROVE', 'MISSING');
          await route.fallback();
        },
        { times: 1 },
      );
      await downloadRegister.tap();
      await panel.getByText(/Totals and export paused/).waitFor({ timeout: 8000 });
      assert.equal(await downloadRegister.count(), 0);
      assert.equal(exports.length, 1);
      // Drop one read before loading the actual PostgreSQL snapshot. A recovered
      // connection must still see the current hold, even with stale UI totals.
      async function interruptedExport() {
        let reads = 0;
        const interrupted = await operatorLab({
          ...store,
          async list(...args) {
            if (++reads === 1) throw Object.assign(new Error('offline'), { code: 'ECONNRESET' });
            return store.list(...args);
          },
        });
        try {
          const actor = await interrupted.issue('finance');
          const result = await interrupted.request(actor.jwt, undefined, endpoint);
          assert.equal(reads, 2);
          return { status: result.status, body: await result.text() };
        } finally {
          interrupted.close();
        }
      }
      assert.deepEqual(await interruptedExport(), {
        status: 409,
        body: JSON.stringify({ error: 'unverified_totals' }),
      });
      const blocked = await api.request(activeJwt, undefined, endpoint);
      assert.equal(blocked.status, 409);
      assert.equal(blocked.headers.has('content-disposition'), false);
      assert.deepEqual(await blocked.json(), { error: 'unverified_totals' });
      await rename('MISSING', 'APPROVE');
      await downloadRegister.waitFor({ timeout: 8000 });
      const headers = {
        'content-type': 'text/csv',
        'content-disposition': 'attachment; filename="synthetic-payments-' + ids[0] + '.csv"',
      };
      const original = registerCSV(register);
      assert.deepEqual(await interruptedExport(), { status: 200, body: original });
      await page.route(
        '**/api/payment-register.csv*',
        (route) => route.fulfill({ headers, body: original.replace('12500', '12501') }),
        { times: 1 },
      );
      await downloadRegister.tap();
      await panel.getByText(/The report changed/).waitFor({ timeout: 8000 });
      assert.equal(exports.length, 1);
      const pendingRegister = Promise.withResolvers();
      await page.route(
        '**/api/payment-register.csv*',
        (route) => {
          pendingRegister.resolve(route);
        },
        { times: 1 },
      );
      await downloadRegister.tap();
      const inFlight = await pendingRegister.promise;
      await panel.locator('summary').tap();
      await downloadRegister.waitFor({ state: 'detached', timeout: 8000 });
      await inFlight.fulfill({ headers, body: original });
      await panel.locator('summary').tap();
      await downloadRegister.waitFor({ timeout: 8000 });
      assert.equal(exports.length, 1);
      const [file] = await Promise.all([
        page.waitForEvent('download', { timeout: 8000 }),
        downloadRegister.tap(),
      ]);
      assert.equal(file.suggestedFilename(), 'synthetic-payments-' + ids[0] + '.csv');
      assert.equal(await readFile(await file.path(), 'utf8'), registerCSV(register));
      for (const key of [
        first.id,
        accepted.bankReference,
        returned.returnReference.toUpperCase(),
      ]) {
        await search.fill(key);
        await panel.getByText('Returned · $125.00').waitFor();
      }
      await panel.getByText(returned.returnReference).waitFor();
      await checkPhonePanel(page, panel, 7);
      await checkResizing(page, panel);
      await page.goto(root + '/operations?tab=Reports');
      await exceptionStage.locator('summary').click({timeout:8000});
      await exceptionStage.getByText('$250.00 outstanding').waitFor({timeout:8000});
      await exceptionStage.getByText('Returned · $125.00').waitFor();
      await exceptionStage.getByText('Unsettled · $125.00').waitFor();
      assert.equal(await exceptionStage.getByRole('link').count(), 2);
      for (const width of [320,1440]) {
        await page.setViewportSize({width,height:880});
        await checkPhonePanel(page,followUp);
        if(process.env.PLAN_SHOTS)
          await followUp.screenshot({path:process.env.PLAN_SHOTS+'stage-'+width+'.png'});
      }
      await exceptionStage.getByRole('link',{name:'Review payment for '+first.id.slice(0,8).toUpperCase()}).click();
      await page.waitForURL('**/operations?tab=Payments&run='+ids[0]+'&claim='+first.id);
      await api.run('finance', { action: 'reserve', id: older.id, version: older.version + 1 });
      await page.setViewportSize({ width: 320, height: 760 });
      await page.goto(root + '/runs?batch=' + ids[2] + '&claim=' + older.id);
      await openActions();
      const unmatchedPost = post();
      await button('Initiate payout').tap({ timeout: 8000 });
      assert.equal((await unmatchedPost).status(), 409);
      const missing = page.getByText('Bank instruction found without local authorization', {
        exact: true,
      });
      await missing.waitFor({ timeout: 8000 });
      await checkPhonePanel(page, missing.locator('..'));
      assert.equal(await button('Initiate payout').count(), 0);
      const afterHold = commands.length;
      await page.goto(root + '/operations?tab=Payments&run=' + ids[0]);
      await page.getByLabel('Import synthetic settlement CSV').setInputFiles({
        name: 'held-reference.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(
          'trace,bankReference,amountCents\n' +
            first.id +
            ',' +
            missingRef.toUpperCase() +
            ',12500',
        ),
      });
      await page.getByText('Authorization on hold', { exact: true }).waitFor({ timeout: 8000 });
      assert.equal(await button('Record settlement').count(), 0);
      await checkPhonePanel(page, button('Inspect bank hold').locator('xpath=../..'));
      await button('Inspect bank hold').tap();
      await lookupPanel
        .getByText('Missing local authorization · $125.00')
        .waitFor({ timeout: 8000 });
      assert.equal(await find.inputValue(), missingRef);
      await find.fill(missingRef.toUpperCase());
      await lookupPanel
        .getByText('Missing local authorization · $125.00')
        .waitFor({ timeout: 8000 });
      await lookupPanel.getByText('No 835 recorded.').waitFor();
      await checkPhonePanel(page, lookupPanel);
      await lookupPanel.getByRole('link', { name: 'Open original claim and history' }).tap();
      await page.waitForURL('**/runs?batch=' + ids[2] + '&claim=' + older.id);
      await openActions();
      await missing.waitFor({ timeout: 8000 });
      await page.goto(root + '/operations?tab=Reports');
      await holds.getByText('Missing local authorization · 1').tap({ timeout: 8000 });
      await holds.getByText(/Verify amount/).waitFor();
      await holds
        .getByText(/Reserved on pending or rejected instructions · .125.00/)
        .waitFor({ timeout: 8000 });
      await page.getByText(/Payment totals and the daily CSV are paused/).waitFor();
      assert.equal(await daily.count(), 0);
      assert.equal(await page.getByRole('heading', { name: 'Payment position' }).count(), 0);
      assert.equal(await followUp.count(), 0);
      await checkPhonePanel(page, holds);
      await holds.getByRole('link', { name: 'Review claim' }).tap();
      await page.waitForURL('**/runs?batch=' + ids[2] + '&claim=' + older.id);
      await openActions();
      await missing.waitFor({ timeout: 8000 });
      activeJwt = (await api.issue('observer')).jwt;
      await page.goto(root + '/operations?tab=Reports');
      await page.getByText(/Payment totals and the daily CSV are paused/).waitFor();
      assert.equal(await holds.count(), 0);
      assert.equal(await daily.count(), 0);
      const audience = page.getByRole('region', { name: 'Audience preview' });
      await audience.getByText('Download employer sample CSV').waitFor({ timeout: 8000 });
      assert.ok(!(await audience.innerText()).includes(missingRef));
      assert.equal(exports.length, 2);
      const auditPath = 'payment-audit.csv?batch=' + ids[0] + '&claim=' + first.id;
      for (const [jwt, path, status] of [
        [finance.jwt, auditPath, 403],
        [activeJwt, auditPath + '&claim=' + second.id, 400],
        [activeJwt, auditPath.replace(first.id, second.id), 404],
      ]) {
        const response = await api.request(jwt, undefined, path);
        assert.equal(response.status, status);
        assert.equal(response.headers.has('content-disposition'), false);
      }
      await page.goto(root + '/runs?batch=' + ids[0] + '&claim=' + first.id);
      await button('Audit trail').tap();
      const auditSection = page.getByRole('region', { name: 'Payment audit export' });
      await auditSection.waitFor({ timeout: 8000 });
      await trail.evaluate(async (el) => {
        await Promise.all(el.getAnimations().map((a) => a.finished));
      });
      await checkPhonePanel(page, auditSection);
      const paymentDownload = button('Export payment audit');
      await page.route(
        '**/api/payment-audit.csv*',
        async (route) => {
          await rename('RESERVE', 'MISSING');
          await route.fallback();
        },
        { times: 1 },
      );
      await paymentDownload.tap({ timeout: 8000 });
      await auditSection.getByText(/Export requires/).waitFor({ timeout: 8000 });
      assert.equal((await api.request(activeJwt, undefined, auditPath)).status, 409);
      assert.equal(exports.length, 2);
      await rename('MISSING', 'RESERVE');
      await paymentDownload.waitFor({ timeout: 8000 });
      const [auditFile] = await Promise.all([
        page.waitForEvent('download', { timeout: 8000 }),
        paymentDownload.tap(),
      ]);
      const auditText = await readFile(await auditFile.path(), 'utf8');
      for (const action of ['APPROVE', 'RESERVE', 'SETTLE', 'REMITTANCE_SENT', 'PAYMENT_RETURNED'])
        assert.equal(auditText.split('"' + action + '"').length, 2);
      assert.ok(auditText.includes(returned.returnReference));
      assert.ok(auditText.includes(accepted.bankReference));
      assert.ok(
        !auditText.includes(first.personId) &&
          !auditText.includes(second.id) &&
          !auditText.includes(finance.employeeId),
      );

      for (const [query, status] of [
        ['', 409],
        ['?source=local', 409],
        ['?source=s3', 404],
        ['?from=2099-01-01', 404],
        ['?source=local&source=s3', 400],
        ['?from=2026-01-02&to=2026-01-01', 400],
        ['?audience=carrier', 400],
      ]) {
        const res = await api.request(finance.jwt, undefined, 'daily-report.csv' + query);
        assert.equal(res.status, status);
        assert.equal(res.headers.has('content-disposition'), false);
        await res.body.cancel();
      }
      const expired = await api.issue('finance');
      expired.revoke();
      assert.equal((await api.request(expired.jwt, undefined, 'daily-report.csv')).status, 401);
      assert.equal((await api.request(expired.jwt, undefined, endpoint)).status, 401);
      for (const suffix of ['&batch=' + ids[1], '&claim=' + first.id]) {
        assert.equal((await api.request(finance.jwt, undefined, endpoint + suffix)).status, 400);
      }
      assert.equal(commands.length, afterHold);
      assert.equal(attempts, 2);
      assert.equal(bank.submissions(), 1);
      console.log(
        'Mobile rejected and pending claims, lookup-only recovery, early settlement block, bank confirmation and return passed.',
      );
    } finally {
      await browser.close();
      await web?.close();
      api.close();
      await store.close();
      bank.close();
    }
  }),
);
