import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServiceDesk, postingFollowup, createReceiptStore } from '@rez-claims/db';
import { commandWorkspace, serviceChoices, ServiceBoard } from '@rez-claims/contracts';
import { serviceFixture } from './service-clock-drill.mjs';

export async function verifyPostingCase({ url, db, root }, store, snapshot, grant, posting) {
  const { primary, policy } = serviceFixture();
  const employee = { ...primary.employee, employeeId: grant.employee, role: 'finance' };
  const access = { employee, employer: policy.employer, team: 'Finance' };
  policy.owners['Payment discrepancy'] = { primary: 'Finance', backup: 'Operations' };
  const original = { ...posting, lines: [{ ...posting.lines[0], posted: 12499 }] };
  let latest, prior, intermediate;
  while (Date.now() <= Date.parse(posting.observedAt))
    await new Promise((resolve) => setTimeout(resolve, 1));
  const reversal = {
    ...posting,
    source: randomUUID(),
    observedAt: new Date().toISOString(),
    lines: [
      {
        ...posting.lines[0],
        event: randomUUID(),
        posted: 0,
        workqueue: randomUUID(),
        reversalOf: posting.lines[0].event,
      },
    ],
  };
  let firstReport = original;
  let sourceEmployer = access.employer;
  const read = async () => ({
    run: await snapshot(),
    employer: sourceEmployer,
    grant: { ...grant, reviewedAt: new Date().toISOString() },
    original: firstReport,
    prior,
    intermediate,
    latest,
  });
  let authorized = access;
  const desk = createServiceDesk(url, async () => authorized);
  try {
    const monitor = postingFollowup(desk, access, policy, read);
    assert.throws(() => postingFollowup(desk, primary, policy, read), /SERVICE_DENIED/);
    sourceEmployer = 'SYN-OTHER';
    await assert.rejects(monitor(), /SERVICE_DENIED/);
    sourceEmployer = access.employer;
    const rejectedImport = { ...posting, lines: [], cashRelease: undefined,
      epicImport: { ...posting.epicImport, status: 'REJECTED' } };
    for (const report of [rejectedImport, { ...posting, cashRelease: undefined }]) {
      firstReport = report;
      const [waiting] = await monitor();
      assert.equal(waiting.resolved, false);
      assert.equal(waiting.posting.posted, null);
      assert.equal(ServiceBoard.safeParse([{ ...waiting, resolved: true }]).success, false);
    }
    firstReport = rejectedImport;
    latest = { ...posting, source: randomUUID(), observedAt: reversal.observedAt };
    await assert.rejects(monitor(), /REUSED_POSTING_EVENT/);
    latest.epicImport = { ...posting.epicImport, reference: randomUUID() };
    // A corrected case without any staff actions leaves the open queue.
    assert.deepEqual(await monitor(), []);
    latest = undefined;
    firstReport = reversal;
    const [held] = await monitor();
    assert.equal(held.posting.reversals[0].originalCents, null);
    assert.equal(held.posting.posted, null);
    assert.equal(held.posting.services[0].posted, 0);
    assert.equal(ServiceBoard.safeParse([{ ...held, posting: { ...held.posting, posted: 0 } }]).success, false);
    const queued = { ...posting, lines: [{ ...posting.lines[0], workqueue: randomUUID() }] };
    prior = queued;
    const [disputed] = await monitor();
    assert.equal(disputed.posting.reversals[0].originalCents, null);
    assert.equal(disputed.posting.posted, null);
    prior = posting;
    assert.equal((await monitor())[0].posting.reversals[0].originalCents, 12500);
    firstReport = { ...reversal, observedAt: posting.observedAt.replace('Z', '0Z') };
    await assert.rejects(monitor(), /INVALID_ORIGINAL_POSTING/);
    firstReport = { ...reversal, observedAt: posting.observedAt.replace('Z', '1Z') };
    assert.equal((await monitor())[0].posting.reversals[0].originalCents, 12500);
    firstReport = { ...reversal, lines: [{ ...reversal.lines[0], event: posting.source.toUpperCase() }] };
    await assert.rejects(monitor(), /REUSED_POSTING_EVENT/);
    firstReport = { ...reversal, lines: [{ ...reversal.lines[0], reversalOf: posting.source }] };
    await assert.rejects(monitor(), /REUSED_POSTING_EVENT/);
    prior = undefined;
    firstReport = { ...posting, lines: [{ ...posting.lines[0], line: 2 }] };
    const [missing] = await monitor();
    assert.equal(missing.posting.posted, null);
    assert.equal(missing.posting.services[0].posted, null);
    assert.equal(missing.posting.services[0].postedAdjustment, null);
    assert.equal(missing.posting.unlinked, 1);
    const adjustmentOnly = { ...posting, lines: [{ ...posting.lines[0], adjustment: 17501 }] };
    firstReport = adjustmentOnly;
    const [variance] = await monitor();
    assert.equal(variance.posting.posted, variance.posting.remitted);
    assert.equal(variance.posting.services[0].postedAdjustment, 17501);
    assert.equal(variance.resolved, false);
    firstReport = original;
    const [row] = await monitor();
    assert.equal(row.posting.posted, 12499);
    assert.deepEqual(row.posting.balances, {
      billed: 30000, allowed: 12500, adjusted: 17500, paid: 12500, returned: 0, outstanding: 0,
    });
    // Do not let a changed projection silently turn a discrepancy into
    // a verified posting or move detailed evidence out of Finance.
    for (const patch of [
      { team: 'Operations' }, { resolved: true }, { posting: undefined },
      { posting: { ...row.posting, posted: 12500 } },
      { posting: { ...row.posting, remitted: 12499 } },
      { posting: { ...row.posting, lines: [] } },
      { posting: { ...row.posting, balances: { ...row.posting.balances, outstanding: 1 } } },
      { posting: { ...row.posting, balances: { ...row.posting.balances, billed: 30001 } } },
      { posting: { ...row.posting, services: [...row.posting.services, ...row.posting.services] } },
      { posting: { ...row.posting, services: [{...row.posting.services[0], postedAdjustment: null}] } },
    ]) assert.equal(ServiceBoard.safeParse([{...row, ...patch}]).success, false);
    assert.equal(ServiceBoard.safeParse([{...missing, posting:{...missing.posting, posted:0}}]).success, false);
    assert.equal(ServiceBoard.safeParse([{...variance, resolved:true}]).success, false);
    assert.ok(!JSON.stringify(row).includes(posting.bankReference));
    assert.ok(!JSON.stringify(row).includes(posting.lines[0].event));
    assert.deepEqual(row.posting.lines, [1]);
    assert.deepEqual(serviceChoices(row), ['acknowledge']);
    assert.ok(!JSON.stringify(row).includes(posting.claimReference));
    const act = (step, base, digest = row.posting.digest) =>
      monitor({
        step,
        base,
        employer: access.employer,
        key: row.key,
        revision: row.revision,
        confirmed: true,
        evidence: 'SYN-POST-' + base,
        postingDigest: digest,
      });
    if (process.argv.includes('--posting-browser')) {
      const { withControlBrowser } = await import('./control-browser.mjs');
      const { checkPhonePanel } = await import('./phone-layout.mjs');
      const receipts = createReceiptStore(url);
      try {
        await withControlBrowser(
          root,
          receipts,
          async (page, origin) => {
            await page.goto(origin + '/operations');
            const panel = page.getByRole('region', { name: 'Service follow-up' });
            await panel.getByText('Posted · $124.99').waitFor();
            await panel.getByText('$0.01 below remittance').waitFor();
            assert.equal(await panel.getByRole('combobox').count(), 0);
            await panel.getByText('835 amount · $125.00').waitFor();
            const expand = panel.getByText('Compare payment and service lines');
            await expand.click();
            await panel.getByText('Payment differs by $0.01.').waitFor();
            await panel.getByText('Bank outstanding').waitFor();
            const variance = name => panel.getByText(name,{exact:true}).locator('xpath=following-sibling::dd[1]').textContent();
            assert.equal(await variance('Payments below allowance'), '$0.01');
            assert.equal(await variance('Payments above allowance'), '$0.00');
            firstReport = { ...posting, lines: [{ ...posting.lines[0], line: 2 }] };
            await page.reload();
            await expand.click();
            await panel.getByText(/Match the missing or unlinked services/).waitFor();
            await panel.getByText('Match all service lines before comparing totals.').waitFor();
            assert.equal(await panel.getByText('Payments below allowance').count(), 0);
            firstReport = original;
            await page.reload();
            await expand.click();
            await checkPhonePanel(page, panel);
            for (const width of [1440, 768, 320]) {
              await page.setViewportSize({ width, height: 900 });
              if (process.env.POSTING_SHOTS)
                await panel.screenshot({ path: process.env.POSTING_SHOTS + width + '.png' });
            }
            for (const [report, message] of [
              [rejectedImport, /Epic rejected the PB import/],
              [{ ...posting, cashRelease: undefined }, /Request Cash Management release evidence/],
            ]) {
              firstReport = report;
              await page.reload();
              await panel.getByText(message).waitFor();
              for (const width of [320, 1440]) {
                await page.setViewportSize({ width, height: 900 });
                await checkPhonePanel(page, panel);
                if (process.env.POSTING_SHOTS)
                  await panel.screenshot({ path: process.env.POSTING_SHOTS + report.epicImport.status + width + '.png' });
              }
            }
            firstReport = adjustmentOnly;
            await page.reload();
            await expand.click();
            await panel.getByText(/Posted adjustments differ from the 835/).waitFor();
            await panel.getByText('Adjustment differs from the 835.').waitFor();
            for (const width of [320, 1440]) {
              await page.setViewportSize({ width, height: 900 });
              await checkPhonePanel(page, panel);
              if (process.env.POSTING_SHOTS)
                await panel.screenshot({path:process.env.POSTING_SHOTS+'adjustment-'+width+'.png'});
            }
            assert.equal(await variance('Adjustments above 835'), '$0.01');
            assert.equal(await variance('Payments below allowance'), '$0.00');
            assert.equal(await panel.getByText(/Payment differs by/).count(), 0);
            firstReport = reversal;
            for (const [state, report] of [['missing', undefined], ['disputed', queued], ['verified', posting]]) {
              prior = report;
              await page.reload();
              await panel
                .getByText(
                  state === 'verified'
                    ? /Original posting verified for .125.00/
                    : /Request the original posting report.*no open workqueue dispute/,
                )
                .waitFor();
              await expand.click();
              await panel.getByText(/Posting reversed. Verify/).waitFor();
              await panel.getByText('Reported payment').waitFor();
              await panel.getByText(/Verify each service against the corrected posting report/).waitFor();
              assert.equal(await panel.getByText(/verified recovery/i).count(), 0);
              assert.equal(await panel.getByText(/below remittance|Payments below allowance|Payment differs by/).count(), 0);
              for (const width of [1440, 768, 320]) {
                await page.setViewportSize({ width, height: 900 });
                assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
                if (process.env.POSTING_SHOTS)
                  await panel.screenshot({
                    path: process.env.POSTING_SHOTS + state + '-' + width + '.png',
                  });
              }
            }
            firstReport = original;
            prior = undefined;
            await page.reload();
            await panel.getByText('Posted · $124.99').waitFor();
            await panel.getByLabel('Evidence reference').fill('SYN-POST-0');
            const button = panel.getByRole('button', { name: 'Acknowledge' });
            assert.ok(await button.isDisabled());
            await panel.getByRole('checkbox').check();
            await button.click();
            await panel.getByRole('button', { name: 'Wait for reply' }).waitFor();
          },
          store,
          'dist',
          { access: async () => employee, monitor: () => monitor },
        );
      } finally {
        await receipts.close();
      }
    } else await act('acknowledge', 0);
    await assert.rejects(act('close', 1), /SERVICE_CHANGED/);
    const scope = {
      action: 'EXPORT_AUDIT',
      confirmed: true,
      employer: row.employer,
      key: row.key,
      revision: row.revision,
      count: 1,
      digest: row.posting.digest,
      source837: row.posting.source837,
      source835: posting.digest,
    };
    await assert.rejects(monitor.prepareAudit(scope, employee), /CLOSED_POSTING_REQUIRED/);
    await act('wait', 1);
    latest = posting;
    await assert.rejects(monitor(), /FRESH_POSTING_REQUIRED/);
    latest = {
      ...posting,
      source: randomUUID(),
      observedAt: new Date().toISOString(),
      lines: [{ ...posting.lines[0], event: randomUUID() }],
    };
    const correction = latest;
    latest = { ...correction, source: original.lines[0].event.toUpperCase() };
    await assert.rejects(monitor(), /REUSED_POSTING_EVENT/);
    latest = { ...correction, lines: posting.lines };
    await assert.rejects(monitor(), /REUSED_POSTING_EVENT/);
    latest = correction;
    firstReport = reversal;
    assert.equal((await monitor())[0].resolved, false);
    prior = queued;
    assert.equal((await monitor())[0].resolved, false);
    prior = posting;
    assert.deepEqual(await monitor(), []); // Already matched before a case was opened.
    prior = undefined;
    firstReport = original;
    intermediate = [reversal];
    latest = { ...correction, lines: [{ ...correction.lines[0], event: reversal.source }] };
    await assert.rejects(monitor(), /REUSED_POSTING_EVENT/);
    latest = { ...correction, lines: original.lines };
    await assert.rejects(monitor(), /REUSED_POSTING_EVENT/);
    latest = { ...correction, source: reversal.lines[0].workqueue };
    await assert.rejects(monitor(), /REUSED_POSTING_EVENT/);
    latest = { ...correction, lines: [{ ...correction.lines[0], event: reversal.lines[0].workqueue }] };
    await assert.rejects(monitor(), /REUSED_POSTING_EVENT/);
    latest = correction;
    const [updated] = await monitor();
    assert.deepEqual(updated.posting.reversals, [{ line: 1, originalCents: 12499 }]);
    assert.equal(updated.key, row.key);
    assert.equal(updated.resolved, true);
    await assert.rejects(act('resume', 2), /SERVICE_CHANGED/);
    await act('resume', 2, updated.posting.digest);
    intermediate = undefined;
    await assert.rejects(monitor(), /POSTING_HISTORY_CHANGED/);
    intermediate = [reversal];
    await act('close', 3, updated.posting.digest);
    const [closedCase] = await monitor();
    assert.equal(closedCase.clock.status, 'Closed');
    for (const patch of [{ postingDigest: undefined }, { alertDigest: 'a'.repeat(64) }]) {
      const ambiguous = structuredClone(closedCase);
      Object.assign(ambiguous.history[0], patch);
      assert.equal(ServiceBoard.safeParse([ambiguous]).success, false);
    }
    const backup = structuredClone(held);
    [backup.initialOwners.primary, backup.initialOwners.backup] = ['Operations', 'Finance'];
    [backup.clock.primary, backup.clock.backup] = ['Operations', 'Finance'];
    if (backup.clock.notify) backup.clock.notify = backup.clock.status === 'Overdue' ? 'Finance' : 'Operations';
    assert.equal(ServiceBoard.safeParse([backup]).success, false);
    const changed = structuredClone(closedCase);
    changed.posting.digest = 'f'.repeat(64);
    assert.equal(ServiceBoard.safeParse([changed]).success, false, 'different posting at closure');
    assert.equal(closedCase.history.at(-1).postingDigest, updated.posting.digest);
    const request = { ...scope, count: 4, digest: updated.posting.digest };
    await assert.rejects(monitor.prepareAudit({ ...request, confirmed: false }, employee));
    await assert.rejects(
      monitor.prepareAudit(request, { ...employee, employeeId: randomUUID() }),
      /SERVICE_DENIED/,
    );
    for (const patch of [
      { employer: 'SYN-OTHER' },
      { key: 'SYN-OTHER' },
      { revision: 2 },
      { count: 2 },
      { source837: 'a'.repeat(64) },
      { source835: 'b'.repeat(64) },
      { digest: scope.digest },
    ])
      await assert.rejects(
        monitor.prepareAudit({ ...request, ...patch }, employee),
        /SERVICE_CHANGED/,
      );
    let exportReads = 0;
    const guarded = postingFollowup(desk, access, policy, async () => {
      exportReads++;
      return read();
    });
    authorized = null;
    await assert.rejects(guarded.prepareAudit(request, employee), /SERVICE_DENIED/);
    authorized = access;
    await assert.rejects(
      guarded.prepareAudit({ ...request, employer: 'SYN-OTHER' }, employee),
      /SERVICE_CHANGED/,
    );
    assert.equal(exportReads, 0);
    const changedSource = postingFollowup(desk, access, policy, async () => {
      const result = await read();
      result.run.claims.find((c) => c.id === grant.claim).submission.source.sha256 = 'e'.repeat(64);
      return result;
    });
    await assert.rejects(
      changedSource.prepareAudit({ ...request, source837: 'e'.repeat(64) }, employee),
      /SERVICE_CHANGED/,
    );
    const exports = async () => (await db.query(
      "SELECT id FROM audit_events WHERE entity='posting_export' AND employee_id=$1 ORDER BY id",
      [employee.employeeId],
    )).rows;
    const before = await exports();
    await assert.rejects(monitor.prepareAudit(request, employee, async () => false), /SERVICE_DENIED/);
    assert.deepEqual(await exports(), before);
    const audit = await monitor.prepareAudit(request, employee);
    assert.ok(audit.csv.includes(scope.source837 + ',' + posting.digest + ',1'));
    if (process.argv.includes('--posting-browser')) {
      const { withControlBrowser } = await import('./control-browser.mjs');
      const receipts = createReceiptStore(url);
      let viewer = employee;
      try {
        await withControlBrowser(
          root,
          receipts,
          async (page, origin) => {
            await page.goto(origin + '/operations');
            const panel = page.getByRole('region', { name: 'Service follow-up' });
            const button = panel.getByRole('button', { name: 'Download posting audit' });
            await button.waitFor();
            for (const width of [1440, 768, 320]) {
              await page.setViewportSize({ width, height: 900 });
              assert.ok(await button.isDisabled());
              await panel.getByRole('checkbox').check();
              assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
              if (process.env.POSTING_SHOTS)
                await panel.screenshot({
                  path: process.env.POSTING_SHOTS + 'audit-' + width + '.png',
                });
              const checkbox = await panel.getByRole('checkbox').boundingBox();
              const label = await panel.getByText(/I reviewed the closed case/).boundingBox();
              assert.ok(
                checkbox.x + checkbox.width <= label.x &&
                  checkbox.y < label.y + label.height &&
                  checkbox.y + checkbox.height > label.y,
              );
              const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
              assert.equal(download.suggestedFilename(), 'posting-audit-' + row.key + '.csv');
              const file = await readFile(await download.path(), 'utf8');
              assert.equal(
                file.replaceAll(file.split('\r\n')[1].split(',')[0], audit.request),
                audit.csv,
              );
              await panel.getByText('Audit prepared. Download started.').waitFor();
            }
            const post = async (data) =>
              page.request.post(origin + '/api/posting-audit.csv', {
                data,
                headers: {
                  'x-synthetic-run': '1',
                  'x-claims-workspace': commandWorkspace(
                    viewer?.role ?? 'finance',
                    employee.workspaceKey,
                  ),
                },
              });
            assert.equal((await post({ ...request, confirmed: false })).status(), 400);
            assert.equal((await post({ ...request, count: 2 })).status(), 412);
            const board = async () =>
              page.request.get(origin + '/api/service-monitor', {
                headers: {
                  'x-claims-workspace': commandWorkspace(viewer.role, employee.workspaceKey),
                },
              });
            viewer = { ...employee, role: 'pricing' };
            assert.equal((await board()).status(), 403);
            assert.equal((await post(request)).status(), 403);
            viewer = { ...employee, employeeId: randomUUID() };
            assert.equal((await board()).status(), 403);
            assert.equal((await post(request)).status(), 403);
            viewer = employee;
            // Revoke after the server prepares the CSV but before the browser releases it.
            let downloaded = false;
            page.on('download', () => {
              downloaded = true;
            });
            await page.route('**/api/posting-audit.csv', async (route) => {
              const response = await route.fetch();
              assert.equal(response.status(), 200);
              viewer = null;
              await route.fulfill({ response });
            });
            await panel.getByRole('checkbox').check();
            await Promise.all([
              page.waitForResponse((r) => r.url().endsWith('/api/session') && r.status() === 401),
              button.click(),
            ]);
            await panel.waitFor({ state: 'hidden' });
            assert.equal(downloaded, false);
            assert.equal((await post(request)).status(), 401);
          },
          store,
          'dist',
          { access: async () => viewer, monitor: () => monitor },
        );
      } finally {
        await receipts.close();
      }
    }
    assert.equal(audit.csv.trim().split('\r\n').length, 5);
    for (const value of [
      posting.claimReference,
      posting.bankReference,
      posting.trace,
      posting.document,
    ])
      assert.ok(!audit.csv.includes(value));
    for (const value of [
      grant.employee,
      row.posting.digest,
      updated.posting.digest,
      ',close,true,',
      ',Closed',
    ])
      assert.ok(audit.csv.includes(value));
    assert.equal(
      (
        await db.query(
          `SELECT a.employee_id FROM audit_events a JOIN local_service_log s ON s.id=a.entity_id
            WHERE a.id=$1 AND a.action='PREPARE_POSTING_AUDIT' AND s.case_key=$2 AND s.sequence=4`,
          [audit.request, row.key],
        )
      ).rows[0].employee_id,
      grant.employee,
    );
    latest = { ...correction, source: randomUUID() };
    await assert.rejects(monitor(), /RECOVERY_DISPUTED/);
    intermediate = undefined;
    latest = undefined;
    await assert.rejects(monitor(), /RECOVERY_DISPUTED/);
    const records = await db.query(
      `SELECT entry, employee_id, action FROM local_service_log s
        JOIN audit_events a ON a.entity_id = s.id
        WHERE s.case_key=$1 AND a.entity='service_case' ORDER BY sequence`,
      [row.key],
    );
    for (const record of records.rows) {
      assert.equal(record.employee_id, grant.employee);
      assert.equal(record.entry.event.confirmed, true);
      assert.equal(record.action, 'SERVICE_' + record.entry.event.step);
    }
    assert.deepEqual(
      records.rows.map((r) => r.entry.event.postingDigest),
      [row.posting.digest, row.posting.digest, updated.posting.digest, updated.posting.digest],
    );
    console.log(
      'Posting variance routed to Finance. Stale closure blocked and both report revisions audited.',
    );
  } finally {
    await desk.close();
  }
}
