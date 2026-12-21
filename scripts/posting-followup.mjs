import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServiceDesk, postingFollowup, createReceiptStore } from '@rez-claims/db';
import { serviceChoices } from '@rez-claims/contracts';
import { serviceFixture } from './service-clock-drill.mjs';

export async function verifyPostingCase({ url, db, root }, store, snapshot, grant, posting) {
  const { primary, policy } = serviceFixture();
  const employee = { ...primary.employee, employeeId: grant.employee, role: 'finance' };
  const access = { employee, employer: policy.employer, team: 'Finance' };
  policy.owners['Payment discrepancy'] = { primary: 'Finance', backup: 'Operations' };
  const original = { ...posting, lines: [{ ...posting.lines[0], posted: 12499 }] };
  let latest;
  let sourceEmployer = access.employer;
  const read = async () => ({
    run: await snapshot(),
    employer: sourceEmployer,
    grant: { ...grant, reviewedAt: new Date().toISOString() },
    original,
    latest,
  });
  const desk = createServiceDesk(url, async () => access);
  try {
    const monitor = postingFollowup(desk, access, policy, read);
    assert.throws(() => postingFollowup(desk, primary, policy, read), /SERVICE_DENIED/);
    sourceEmployer = 'SYN-OTHER';
    await assert.rejects(monitor(), /SERVICE_DENIED/);
    sourceEmployer = access.employer;
    const [row] = await monitor();
    assert.equal(row.posting.posted, 12499);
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
            await checkPhonePanel(page, panel);
            for (const width of [1440, 768, 320]) {
              await page.setViewportSize({ width, height: 900 });
              if (process.env.POSTING_SHOTS)
                await panel.screenshot({ path: process.env.POSTING_SHOTS + width + '.png' });
            }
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
    await assert.rejects(monitor.prepareAudit(true), /CLOSED_POSTING_REQUIRED/);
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
    latest = { ...correction, lines: posting.lines };
    await assert.rejects(monitor(), /REUSED_POSTING_EVENT/);
    latest = correction;
    const [updated] = await monitor();
    assert.equal(updated.key, row.key);
    assert.equal(updated.resolved, true);
    await assert.rejects(act('resume', 2), /SERVICE_CHANGED/);
    await act('resume', 2, updated.posting.digest);
    await act('close', 3, updated.posting.digest);
    assert.equal((await monitor())[0].clock.status, 'Closed');
    await assert.rejects(monitor.prepareAudit(false), /SERVICE_DENIED/);
    const audit = await monitor.prepareAudit(true);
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
          "SELECT employee_id FROM audit_events WHERE entity_id=$1 AND action='PREPARE_POSTING_AUDIT'",
          [audit.request],
        )
      ).rows[0].employee_id,
      grant.employee,
    );
    latest = { ...correction, source: randomUUID() };
    await assert.rejects(monitor(), /RECOVERY_DISPUTED/);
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
