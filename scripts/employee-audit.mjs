import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';
import { checkPhonePanel } from './phone-layout.mjs';

await browserSandbox((lab) =>
  stage(lab, 1, async ({ store, ids: [batch], rows: [claim] }) => {
    const api = await operatorLab(store);
    const browser = await chromium.launch();
    try {
      const reviewer = await api.issue('reviewer');
      const finance = await api.issue('finance');
      const observer = await api.issue('observer');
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
      assert.equal((await api.request(finance.jwt, group, 'operations')).status, 200);
      const reserved = await search(finance.employeeId);
      assert.deepEqual(reserved.map((r) => r.action).sort(), ['GROUP_RESERVED', 'RESERVE']);
      assert.ok(reserved.every((r) => r.employee_role === 'finance'));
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
      const page = await browser.newPage({
        viewport: { width: 320, height: 760 },
        hasTouch: true,
        isMobile: true,
      });
      await page.route('**/api/**', async (route) => {
        const url = new URL(route.request().url());
        assert.equal(route.request().method(), 'GET');
        const response = await api.request(
          observer.jwt,
          undefined,
          url.pathname.slice(5) + url.search,
        );
        await route.fulfill({
          status: response.status,
          contentType: 'application/json',
          body: await response.text(),
        });
      });
      await page.goto('http://127.0.0.1:4311/operations?tab=Audit');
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
      console.log(
        'Employee audit verified attribution, role checks, concurrent approval, rollback and mobile search.',
      );
    } finally {
      await browser.close();
      api.close();
    }
  }),
);
