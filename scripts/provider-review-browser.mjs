import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { browserSandbox } from './lab-db.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { checkPhonePanel } from './phone-layout.mjs';
import {
  managedRuntime,
  createScheduleStore,
  createLocalClaims,
  createReceiptStore,
} from '@rez-claims/db';
import { managedTick } from '@rez-claims/worker';
import { file, policy, schedule } from './schedule-task-fixtures.mjs';

await browserSandbox(async ({ url, root, db }) => {
  const receipts = createReceiptStore(url),
    local = createLocalClaims(url),
    schedules = createScheduleStore(url, 'synthetic-fixtures');
  const person = (role) => ({
    role,
    employeeId: randomUUID(),
    workspaceKey: randomUUID(),
    expiresAt: Date.now() + 240000,
  });
  const admin = person('admin'),
    pricing = person('pricing'),
    benefits = person('benefits');
  const files = new Map(),
    readVerifiedArchive = async (hash) => files.get(hash);
  const assignments = [];
  let runtime;
  try {
    for (const [name, clinician] of [
      ['office', '82*1*EXAMPLE*TEST****XX*0000000014'],
      ['outpatient', '71*1*EXAMPLE*TEST****XX*0000000022'],
    ]) {
      const bytes = Buffer.from(
        file(name)
          .toString()
          .replace('XX*SYN-PROVIDER', 'XX*0000000006')
          .replace('LX*1~', 'NM1*' + clinician + '~LX*1~')
          .replace(/SE\*(\d+)\*/, (_, n) => 'SE*' + (+n + 1) + '*'),
      );
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      files.set(sha256, bytes);
      await receipts.record({
        sourceHash: sha256,
        sha256,
        size: bytes.length,
        archiveRef: sha256 + '.bin',
      });
      assignments.push({ id: (await receipts.list())[0].id, ordinal: 1, sha256 });
    }
    const sid = await schedules.importProposal({ ...schedule, status: 'PROPOSED', signedBy: null });
    await db.query("UPDATE fee_schedules SET status='SIGNED',signed_by='SYN-TEST' WHERE id=$1", [
      sid,
    ]);
    const records = ['billing', 'rendering', 'attending'].map((role, i) => ({
      role,
      npi: ['0000000006', '0000000014', '0000000022'][i],
      start: '2026-12-01',
      end: '2026-12-31',
      participating: true,
    }));
    const profiles = [1, 2].map((revision) => ({
      ...policy,
      revision,
      assistance: revision === 1,
      providerRoster: {
        organization: policy.organization,
        group: policy.group,
        version: 'SYN-R' + revision,
        verifiedThrough: '2026-12-08',
        records: revision === 1 ? records.slice(0, 1) : records,
      },
    }));
    profiles.push({ ...policy, revision: 3 });
    const settings = { profiles, receipts: assignments };
    const mixed = structuredClone(settings);
    mixed.profiles[0].providerRoster.group = 'SYN-OTHER';
    assert.throws(() => managedRuntime(url, mixed, readVerifiedArchive), /INVALID_ROSTER_SCOPE/);
    runtime = managedRuntime(url, settings, readVerifiedArchive);
    const w = runtime.workspace;
    const choices = (await w.inbox(admin)).choices;
    const activate = (i) =>
      w.command(admin, {
        action: 'ACTIVATE',
        previous: i,
        fingerprint: choices[i].fingerprint,
        confirmed: true,
      });
    await activate(0);
    const tick = managedTick(runtime, receipts, { readVerifiedArchive });
    await tick();
    const rows = async (who) => (await w.inbox(who)).rows;
    const original = await rows(benefits);
    assert.equal(original.length, 2);
    assert.equal((await rows(pricing)).length, 0);
    assert.doesNotMatch(JSON.stringify([original, choices]), /00000000|EXAMPLE|records/);
    const claim = original.find((r) => r.form === '837P');
    const confirm = (row) => ({
      action: 'RECORD',
      taskId: row.taskId,
      fingerprint: row.fingerprint,
      confirmed: true,
      outcome: 'CONFIRM_PROVIDER',
    });
    await assert.rejects(w.command(benefits, confirm(claim)), /REVIEW_NOT_ALLOWED/);
    await assert.rejects(w.command(pricing, confirm(claim)), /STALE_REVIEW/);
    await assert.rejects(
      w.command(benefits, { ...confirm(claim), outcome: 'CONFIRM_COMPARISON' }),
      /REVIEW_NOT_ALLOWED/,
    );
    await withControlBrowser(
      root,
      receipts,
      async (page, origin) => {
        const panel = page.getByRole('region', { name: 'Schedule review' });
        const visit = async () => {
          await page.goto(origin + '/operations?tab=Claims');
          await panel.getByRole('button', { name: /837P/ }).click();
        };
        const proof = panel.locator('.schedule-proof');
        async function inspect(stage) {
          await checkPhonePanel(page, panel);
          for (const width of [1440, 768, 320]) {
            await page.setViewportSize({ width, height: 900 });
            if (process.env.PROVIDER_SHOTS)
              await proof.screenshot({
                path: process.env.PROVIDER_SHOTS + stage + '-' + width + '.png',
              });
          }
        }
        await visit();
        await proof.getByText('Request dated participation').waitFor();
        await proof.getByText('NPI ending in 0014').waitFor();
        await proof.getByText('2026-12-01',{exact:true}).waitFor();
        await inspect('missing');
        const request = proof.getByRole('button', { name: 'Record evidence request' });
        assert.ok(await request.isDisabled());
        await proof.getByRole('checkbox').check();
        await request.click();
        await panel.getByText(/Await a revised roster/).waitFor();
        await activate(1);
        await tick();
        await assert.rejects(w.command(benefits, confirm(claim)), /STALE_REVIEW/);
        await visit();
        const send = proof.getByRole('button', { name: 'Confirm and send to Pricing' });
        await send.waitFor();
        await proof.getByRole('checkbox').check();
        await proof.getByRole('button', { name: 'Request clarification' }).click();
        assert.ok(await request.isDisabled());
        await proof.getByRole('button', { name: 'Back to confirmation' }).click();
        assert.ok(await send.isDisabled());
        await inspect('matched');
        await proof.getByRole('checkbox').check();
        await send.click();
        await panel.getByText(/Sent to Pricing/).waitFor();
      },
      local,
      'dist',
      {
        access: async () => benefits,
        schedule: (e) => (e.workspaceKey === benefits.workspaceKey ? w : undefined),
      },
    );
    const [facility] = await rows(benefits);
    assert.equal(facility.form, '837I');
    assert.equal(facility.participation.findings[1].role, 'attending');
    await assert.rejects(w.command(benefits, { ...confirm(facility), confirmed: false }));
    const race = await Promise.allSettled([1, 2].map(() => w.command(benefits, confirm(facility))));
    assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
    await managedTick(runtime, receipts, { readVerifiedArchive })();
    const priced = await rows(pricing);
    assert.equal(priced.length, 2);
    assert.ok(
      priced.every((r) => r.confirmedRoster === 'SYN-R2' && r.comparable && !r.participation),
    );
    assert.equal((await rows(benefits)).length, 0);
    await assert.rejects(w.command(pricing, confirm(priced[0])), /REVIEW_NOT_ALLOWED/);
    await assert.rejects(activate(2), /ROSTER_REQUIRED/);
    const actions = await db.query(
      'SELECT action FROM audit_events WHERE employee_id=$1 ORDER BY at',
      [benefits.employeeId],
    );
    assert.deepEqual(
      actions.rows.map((r) => r.action),
      ['REQUEST_EVIDENCE', 'CONFIRM_PROVIDER', 'CONFIRM_PROVIDER'],
    );
    console.log(
      'Verified dated PB and HB roles, request, recheck, concurrent sign-off, audit and separate Pricing tasks.',
    );
  } finally {
    await Promise.all([runtime?.close(), schedules.close(), local.close(), receipts.close()]);
  }
});
