import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';
import { checkPhonePanel } from './phone-layout.mjs';

await browserSandbox((lab) =>
  stage(lab, 2, async ({ store, ids: [batch, mixed], rows: [claim] }) => {
    const api = await operatorLab(store);
    const browser = await chromium.launch();
    let page;
    try {
      const reviewer = await api.issue('reviewer', {}, 'aa000000-0000-4000-8000-000000000001');
      const finance = await api.issue('finance');
      const observer = await api.issue('observer');
      const switched = await api.issue('finance', {}, reviewer.employeeId);
      const sameEmployee = await api.issue('finance', {}, reviewer.employeeId.toUpperCase());
      const denied = async (command, route = 'local-runs') => {
        for (const session of [switched, sameEmployee]) {
          const response = await api.request(session.jwt, command, route);
          assert.equal(response.status, 409);
          assert.equal((await response.json()).reason, 'independent_finance');
        }
      };
      const approve = { action: 'approve', id: claim.id, version: claim.version };
      const search = async (id) => {
        const response = await api.request(observer.jwt, undefined, 'audit?search=' + id);
        assert.equal(response.status, 200);
        return (await response.json()).rows;
      };
      assert.equal((await api.request(reviewer.jwt, undefined, 'audit')).status, 403);
      assert.equal((await api.request(finance.jwt, approve)).status, 403);
      assert.equal(
        (await api.request(reviewer.jwt, { ...approve, employeeId: finance.employeeId })).status,
        400,
      );
      assert.equal((await search(reviewer.employeeId)).length, 0);
      const verifyInterrupted = async (role, command, route) => {
        const snapshot = async () => (await store.list(undefined, batch))[0];
        const before = await snapshot();
        const interrupted = await api.revokeDuringSubmission(role, command, route);
        assert.deepEqual(await snapshot(), before);
        assert.deepEqual(await search(interrupted), []);
      };
      await verifyInterrupted('reviewer', approve);
      const concurrent = await Promise.all([1, 2].map(() => api.request(reviewer.jwt, approve)));
      assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
      const approvals = await search(reviewer.employeeId);
      assert.equal(approvals.length, 1);
      assert.equal(approvals[0].employee_role, 'reviewer');
      assert.equal(approvals[0].entity_id, claim.id);
      assert.equal(approvals[0].action, 'APPROVE');
      const group = {
        action: 'group',
        batch,
        total: 12500,
        items: [{ id: claim.id, version: claim.version + 1 }],
      };
      assert.equal(
        (await api.request(finance.jwt, { ...group, total: 12501 }, 'operations')).status,
        409,
      );
      assert.equal((await search(finance.employeeId)).length, 0);
      const reserve = { action: 'reserve', id: claim.id, version: claim.version + 1 };
      const renameApproval = (from, to) =>
        lab.db.query('UPDATE audit_events SET action=$3 WHERE entity_id=$1 AND action=$2', [
          claim.id,
          from,
          to,
        ]);
      await renameApproval('APPROVE', 'MISSING');
      await assert.rejects(store.command(reserve, 'finance'), /BANK_EVIDENCE_MISMATCH/);
      await renameApproval('MISSING', 'APPROVE');
      await denied(reserve);
      await denied(group, 'operations');
      await verifyInterrupted('finance', group, 'operations');
      await assert.rejects(store.command(reserve, 'finance'), /EMPLOYEE_EVIDENCE_REQUIRED/);
      assert.deepEqual(await search(reviewer.employeeId), approvals);
      assert.equal((await api.request(finance.jwt, group, 'operations')).status, 200);
      await denied({ action: 'initiate', id: claim.id, version: claim.version + 2 });
      const reserved = await search(finance.employeeId);
      assert.deepEqual(reserved.map((r) => r.action).sort(), ['GROUP_RESERVED', 'RESERVE']);
      assert.ok(reserved.every((r) => r.employee_role === 'finance'));
      const initiate = { action: 'initiate', id: claim.id, version: claim.version + 2 };
      await verifyInterrupted('finance', initiate);
      console.log('Revocation prevented approval, grouped reservation and payment initiation without changing the ledger or recording a completed action.');
      const groupId = reserved.find((e) => e.action === 'GROUP_RESERVED').entity_id;
      const changeAudit = (entity, action, employee) =>
        lab.db.query(
          'UPDATE audit_events SET employee_id=$3,employee_role=$4 WHERE entity_id=$1 AND action=$2',
          [
            entity,
            action,
            employee,
            employee ? (action === 'APPROVE' ? 'reviewer' : 'finance') : null,
          ],
        );
      for (const [entity, action, wrong, original] of [
        [claim.id, 'APPROVE', finance.employeeId, reviewer.employeeId],
        [claim.id, 'RESERVE', null, finance.employeeId],
        [groupId, 'GROUP_RESERVED', observer.employeeId, finance.employeeId],
      ]) {
        await changeAudit(entity, action, wrong);
        assert.equal((await api.request(finance.jwt, initiate)).status, 409);
        assert.ok((await store.overview()).rows.find((r) => r.id === claim.id).reservationIssue);
        await assert.rejects(store.registeredReport(batch), /INVALID_GROUP_TRACE/);
        await changeAudit(entity, action, original);
        assert.equal((await store.list(undefined, batch))[0].reservationGroups[0].verified, true);
      }
      const history = await search(claim.id);
      assert.ok(
        history.some(
          (r) => r.actor === 'worker' && r.employee_id === null && r.employee_role === null,
        ),
      );
      assert.equal(history.filter((r) => r.employee_id).length, 2);
      assert.equal(
        (await api.request(reviewer.jwt, undefined, 'local-runs?batch=' + batch)).status,
        200,
      );
      const overview = await (await api.request(reviewer.jwt, undefined, 'operations')).text();
      assert.ok(!overview.includes(reviewer.employeeId) && !overview.includes(finance.employeeId));
      page = await browser.newPage({
        viewport: { width: 320, height: 760 },
        hasTouch: true,
        isMobile: true,
      });
      let session = observer;
      await page.route('**/api/**', async (route) => {
        const url = new URL(route.request().url());
        let command;
        if (route.request().method() !== 'GET') {
          assert.equal(session, switched);
          assert.equal(url.pathname, '/api/operations');
          command = route.request().postDataJSON();
          assert.equal(command.action, 'group');
          assert.equal(command.batch, mixed);
        }
        const response = await api.request(
          session.jwt,
          command,
          url.pathname.slice(5) + url.search,
        );
        await route.fulfill({
          status: response.status,
          contentType: 'application/json',
          body: await response.text(),
        });
      });
      await page.goto('http://127.0.0.1:' + Number(process.env.CLAIMS_DRILL_PORT ?? 4311) + '/operations?tab=Audit');
      await page.getByLabel('Search audit history').fill(finance.employeeId);
      await page.getByRole('button', { name: 'Search events' }).tap();
      const panel = page
        .locator('section')
        .filter({ has: page.getByRole('heading', { name: 'Audit history' }) });
      await panel
        .getByText('Employee · ' + finance.employeeId, { exact: true })
        .nth(1)
        .waitFor();
      await panel
        .getByText('Employee · ' + reviewer.employeeId, { exact: true })
        .waitFor({ state: 'detached' });
      await panel.locator('summary').first().tap();
      await checkPhonePanel(page, panel);
      const readMixed = async () => (await store.list(undefined, mixed))[0];
      const run = await readMixed();
      const other = await api.issue('reviewer');
      const items = [];
      let total = 0;
      for (const [scenario, person] of [
        ['professional', other],
        ['facility', reviewer],
      ]) {
        const c = run.claims.find((candidate) => candidate.scenario === scenario);
        assert.equal(
          (await api.request(person.jwt, { action: 'approve', id: c.id, version: c.version }))
            .status,
          200,
        );
        items.push({ id: c.id, version: c.version + 1 });
        total += c.review.total;
      }
      const request = { action: 'group', batch: mixed, items, total };
      const before = await readMixed();
      const beforeEvents = await search(reviewer.employeeId);
      // The second item is the conflict. The first reservation must roll back with it.
      await denied(request, 'operations');
      assert.deepEqual(await readMixed(), before);
      assert.deepEqual(await search(reviewer.employeeId), beforeEvents);
      session = switched;
      await page.goto('http://127.0.0.1:' + Number(process.env.CLAIMS_DRILL_PORT ?? 4311) + '/operations?tab=Payments&run=' + mixed);
      page.once('dialog', (d) => d.accept());
      await page.getByRole('button', { name: 'Approve and reserve batch' }).tap();
      const warning = page.locator('.command-alert');
      await warning.getByText(/A different Finance employee/).waitFor();
      await checkPhonePanel(page, warning);
      assert.deepEqual(await readMixed(), before);
      assert.equal((await api.request(finance.jwt, request, 'operations')).status, 200);
      const after = await readMixed();
      assert.equal(after.claims.filter((c) => c.payment === 'RESERVED').length, 2);
      assert.equal(after.reservationGroups.length, 1);
      assert.ok(after.reservationGroups[0].verified);
      console.log(
        'Signed self-approval denied across sessions. Mixed batch rolled back, then independent Finance reserved both claims.',
      );

      console.log(
        'Employee audit verified attribution, role checks, concurrent approval, rollback and mobile search.',
      );
    } finally {
      try {
        await page?.unrouteAll({ behavior: 'wait' });
      } finally {
        await browser.close();
        api.close();
      }
    }
  }),
);
