import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { generateKeyPair, SignJWT } from 'jose';
import { scopedEmployeeAccess } from '@rez-claims/api';
import {
  managedRuntime,
  createReceiptStore,
  createScheduleStore,
  createLocalClaims,
} from '@rez-claims/db';
import { compareAmendment, verifiedSettlement } from '../packages/db/dist/managedEvidence.js';
import { managedTick } from '@rez-claims/worker';
import { browserSandbox } from './lab-db.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { inspectTestSubmissions } from '@rez-claims/x12';
import { submissionTasks } from '@rez-claims/contracts';
import { replacementGate } from '@rez-claims/domain';
import { file, policy, schedule, library } from './schedule-task-fixtures.mjs';
import { generatedPair } from '@rez-claims/x12/examples';
const hash = (b) => createHash('sha256').update(b).digest('hex');
const { publicKey, privateKey } = await generateKeyPair('ES256');
const sessions = [],
  grants = [];
async function issue(role, group = policy.group, claims = {}) {
  const tokenId = randomUUID(),
    sub = randomUUID();
  const row = {
    expectedRole: role,
    grantId: randomUUID(),
    tokenId,
    sub,
    employeeId: randomUUID(),
    workspaceKey: randomUUID(),
  };
  grants.push({
    grantId: row.grantId,
    sub,
    employeeId: row.employeeId,
    organization: policy.organization,
    group,
    role,
  });
  sessions.push(row);
  const jwt = await new SignJWT({ kind: 'employee', ...claims })
    .setProtectedHeader({ alg: 'ES256', typ: 'at+jwt' })
    .setIssuer('https://synthetic.invalid')
    .setAudience('rez-claims-demo')
    .setSubject(sub)
    .setJti(tokenId)
    .setIssuedAt()
    .setExpirationTime('4m')
    .sign(privateKey);
  return 'Bearer ' + jwt;
}
const envelope = generatedPair('837P').remit.split('~').slice(0, 3);
const document = [
  ...envelope,
  'BPR*I*0*C*NON',
  'TRN*1*CORR',
  'N1*PE*SAMPLE PROVIDER*XX*SYN-PROVIDER',
  'CLP*SYN-P*22*-100.00*-75.00*0**SYN-ORIGINAL',
  'SE*6*0001',
  'GE*1*1',
  'IEA*1*000000103',
  '',
].join('~');
const prior = {
  submittedReference: 'SYN-P',
  provider: 'SYN-PROVIDER',
  billed: 10000,
  original: 'SYN-P',
  payerControl: 'SYN-ORIGINAL',
  form: '837P',
  trace: 'TRACE',
  expected: 7500,
  paid: 7500,
  payment: 7500,
  bank: { trace: 'TRACE', amount: 7500, state: 'SETTLED' },
  acknowledged: true,
  issues: [],
  correction: {
    reference: 'SYN-P',
    payee: 'SYN-PROVIDER',
    trace: 'CORR',
    billed: 10000,
    approvedDigest: hash(document),
    document,
  },
};
for (const change of [
  { provider: 'OTHER' },
  { billed: 1 },
  { submittedReference: 'OTHER' },
  { correction: { ...prior.correction, approvedDigest: '0'.repeat(64) } },
]) {
  const result = verifiedSettlement(
    { frequency: '8', prior: ['SYN-ORIGINAL'] },
    { ...prior, ...change },
    'REVIEW_REVERSAL_AND_835',
  );
  assert.equal(result.authorized, false);
}
await browserSandbox(async ({ url, db, root }) => {
  const receipts = createReceiptStore(url),
    schedules = createScheduleStore(url),
    local = createLocalClaims(url);
  const files = new Map(),
    readVerifiedArchive = async (sha) => files.get(sha);
  const settings = {
    guidance: {
      version: 'guided-claims-v1',
      provider: 'Test adapter',
      signed: { kind: 'HUMAN_REVIEW', action: 'Compare the cited amendment in a linked recheck' },
      missing: { kind: 'INSUFFICIENT', action: 'Obtain a signed entry from the schedule owner' },
    },
    profiles: [
      {
        ...policy,
        replacementComparison: true,
        assistance: true,
        mappings: [policy.mappings[0]],
        outpatient: false,
      },
      { ...policy, professional: false, outpatient: false, revision: 2 },
    ],
    receipts: [],
  };
  let runtime;
  try {
    for (const name of ['multiple', 'P-void', 'P-replace']) {
      const bytes =
          name === 'P-replace'
            ? Buffer.from(file(name).toString().replace('SYN-ORIGINAL', 'SYN-UNPAID'))
            : file(name),
        sha256 = hash(bytes);
      files.set(sha256, bytes);
      await receipts.record({
        sourceHash: sha256,
        sha256,
        size: bytes.length,
        archiveRef: sha256 + '.bin',
      });
      const id = (await receipts.list())[0].id;
      settings.receipts.push({
        id,
        ordinal: 1,
        sha256,
        ...(name === 'multiple'
          ? {
              amendment: {
                document: 'TEST-A',
                digest: 'a'.repeat(64),
                service: '71046',
                modifier: null,
                setting: 'PROFESSIONAL',
                location: '11',
                from: '2026-01-01',
                through: '2026-12-31',
              },
            }
          : name === 'P-replace'
            ? {
                unpaidOriginal: {
                  original: 'SYN-OLD',
                  payerControl: 'SYN-UNPAID',
                  form: '837P',
                  billed: 9000,
                  payment: 'NONE',
                  remit: 'NONE',
                },
              }
            : { prior }),
      });
    }
    const item = inspectTestSubmissions(file('P-replace'))[0];
    const plan = submissionTasks(item, library);
    assert.equal(replacementGate(item, plan, policy, schedule).reason, 'PROCESSING_DISABLED');
    assert.equal(
      replacementGate(item, plan, settings.profiles[0], {
        ...schedule,
        entries: [schedule.entries[1]],
      }).reason,
      'RATE_MISSING',
    );
    assert.equal(replacementGate(item, plan, settings.profiles[0], schedule).paymentAllowed, false);
    const amend = settings.receipts[0].amendment;
    const check = compareAmendment(
      {
        form: '837P',
        lines: [
          {
            number: '1',
            dates: ['20270101'],
            code: amend.service,
            pos: '12',
            modifiers: ['25'],
          },
        ],
      },
      '1',
      policy,
      amend,
    );
    assert.deepEqual(check.differences, ['location', 'modifiers', 'effective dates']);
    assert.equal(check.matches, false);
    const conflict = structuredClone(settings);
    conflict.receipts[2].unpaidOriginal.payerControl = prior.payerControl;
    assert.throws(() => managedRuntime(url, conflict, readVerifiedArchive));
    const sid = await schedules.importProposal({
      ...schedule,
      status: 'PROPOSED',
      signedBy: null,
      entries: [schedule.entries[0]],
    });
    await db.query("UPDATE fee_schedules SET status='SIGNED',signed_by='SYN-TEST' WHERE id=$1", [
      sid,
    ]);
    runtime = managedRuntime(url, settings, readVerifiedArchive);
    const verifier = () =>
      scopedEmployeeAccess(
        publicKey,
        () => sessions,
        policy,
        () => grants,
        runtime.sessions,
      );
    const verify = verifier();
    for (const claims of [{ kind: 'partner' }, { role: 'admin' }, { groups: ['lab-pricing'] }]) {
      assert.equal(await verify(await issue('pricing', policy.group, claims)), null);
    }
    assert.equal(await verify(await issue('pricing', 'OTHER')), null);
    const revoked = await issue('admin');
    assert.ok(await verify(revoked));
    const grant = grants.pop();
    assert.equal(await verify(revoked), null);
    grants.push({ ...grant, role: 'finance' });
    assert.equal(await verify(revoked), null);
    grants.pop();
    grants.push(grant, { ...grant, grantId: randomUUID() });
    assert.equal(await verify(revoked), null);
    grants.pop();
    sessions.pop();
    assert.equal(await verify(revoked), null);
    const adminToken = await issue('admin'),
      pricingToken = await issue('pricing'),
      financeToken = await issue('finance');
    const admin = await verify(adminToken),
      pricing = await verify(pricingToken),
      finance = await verify(financeToken);
    const { workspace: w } = runtime;
    const tick = managedTick(runtime, receipts, { readVerifiedArchive });
    await tick();
    const { choices } = await w.inbox(admin);
    const activate = (i) =>
      w.command(admin, {
        action: 'ACTIVATE',
        previous: i,
        fingerprint: choices[i].fingerprint,
        confirmed: true,
      });
    await activate(0);
    await tick();
    await tick();
    const step = (row, step) => ({
      action: 'STEP',
      taskId: row.taskId,
      fingerprint: row.fingerprint,
      step,
      confirmed: true,
    });
    const rows = (await w.inbox(pricing)).rows;
    const pr = rows.find((r) => r.amendment);
    const replacement = rows.find((r) => r.replacement);
    assert.equal(replacement.reason, 'COMPARE_REPLACEMENT');
    assert.equal(replacement.comparable, true);
    assert.equal(replacement.matches[0].allowedCents, 1000);
    assert.equal(replacement.replacement.original, 'SYN-OLD');
    assert.deepEqual(pr.amendment.differences, []);
    assert.equal(pr.amendment.matches, true);
    assert.equal(pr.guidance.action, null);
    await assert.rejects(w.command(pricing, { ...step(pr, 'INSPECT'), confirmed: false }));
    const fin = (await w.inbox(finance)).rows[0];
    assert.equal(fin.settlement.authorized, true);
    await assert.rejects(w.command(pricing, step(pr, 'ACCEPT_GUIDANCE')));
    await assert.rejects(w.command(finance, step(fin, 'REVERSE')));
    await assert.rejects(w.command(pricing, step(fin, 'MATCH_SETTLEMENT')));
    let token = pricingToken;
    await withControlBrowser(
      root,
      receipts,
      async (page, origin) => {
        const panel = page.getByRole('region', { name: 'Schedule review' });
        const open = async () => {
          await page.goto(origin + '/');
          if (token === pricingToken) {
            await panel
              .locator('.schedule-row')
              .filter({ hasText: 'Compare the replacement' })
              .click();
            await panel.getByText('Original claim · SYN-OLD').waitFor();
            for (const width of [320, 768, 1440]) {
              await page.setViewportSize({ width, height: 900 });
              assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
              if (process.env.SCOPE_SHOTS)
                await panel.screenshot({
                  path: process.env.SCOPE_SHOTS + 'replacement-' + width + '.png',
                });
            }
            if (process.env.SCOPE_SHOTS)
              await panel.screenshot({ path: process.env.SCOPE_SHOTS + 'replacement.png' });
            await panel.getByLabel('Finding', { exact: true }).selectOption('CONFIRM_COMPARISON');
            await confirm('Record finding');
            await panel.getByText(/Finding recorded/).waitFor();
            assert.equal(
              (await w.inbox(pricing)).rows.find((r) => r.replacement).outcome,
              'CONFIRM_COMPARISON',
            );
            await panel
              .locator('.schedule-row')
              .filter({ hasText: pr.taskId.slice(0, 8) })
              .click();
          } else await panel.locator('.schedule-row').click();
        };
        const confirm = async (label) => {
          const button = panel.getByRole('button', { name: label, exact: true });
          await button.waitFor();
          assert.ok(await button.isDisabled());
          await button.locator('..').getByRole('checkbox').check();
          await button.click();
        };
        await open();
        await panel.getByLabel('Guided review').check();
        await confirm('Confirm evidence review');
        await panel.getByText('Suggested next step').waitFor();
        await assert.rejects(
          w.command({ ...pricing, employeeId: randomUUID() }, step(pr, 'ACCEPT_GUIDANCE')),
        );
        await panel.getByRole('button', { name: 'Prepare evidence request' }).click();
        await panel.getByText(/Evidence request prepared/).waitFor();
        assert.equal(
          await panel.getByLabel('Finding', { exact: true }).inputValue(),
          'REQUEST_EVIDENCE',
        );
        assert.equal((await w.inbox(pricing)).rows.find((r) => r.amendment).outcome, null);
        await confirm('Record finding');
        await panel.getByText(/Finding recorded/).waitFor();
        const logout = async () => {
          assert.equal(
            await page.evaluate(
              async () => (await fetch('/api/session/logout', { method: 'POST' })).status,
            ),
            403,
          );
          await page.getByRole('button', { name: 'Employee session' }).click();
          const button = page.getByRole('button', { name: 'Sign out of Claims' });
          await button.waitFor();
          if (process.env.SCOPE_SHOTS)
            await page.screenshot({
              path: process.env.SCOPE_SHOTS + 'session-' + page.viewportSize().width + '.png',
            });
          await button.click();
          await page.getByText(/Signed out of Claims/).waitFor();
          assert.equal(await verifier()(token), null);
        };
        await logout();
        token = financeToken;
        await open();
        await confirm('Confirm settlement');
        await panel.getByText('Record local reversal', { exact: true }).waitFor();
        for (const width of [1440, 768, 320]) {
          await page.setViewportSize({ width, height: 900 });
          assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
          if (process.env.SCOPE_SHOTS)
            await panel.screenshot({ path: process.env.SCOPE_SHOTS + width + '.png' });
        }
        await confirm('Record local reversal');
        await confirm('Stage corrected 835');
        await panel.getByText(/Corrected 835 staged/).waitFor();
        await logout();
        assert.equal(
          (await db.query('SELECT count(*) FROM local_employee_signouts')).rows[0].count,
          '2',
        );
      },
      local,
      'dist',
      {
        access: Object.assign(() => verify(token), { signOut: verify.signOut }),
        schedule: () => w,
      },
    );
    await assert.rejects(w.command(finance, step(fin, 'REVERSE')));
    const events = await db.query('SELECT step,delta_cents,document FROM local_schedule_steps');
    assert.equal(events.rows.filter((e) => e.step === 'REVERSE').length, 1);
    assert.equal(Number(events.rows.find((e) => e.step === 'REVERSE').delta_cents), -7500);
    assert.equal(events.rows.find((e) => e.step === 'STAGE_835').document, document);
    await activate(1);
    await tick();
    assert.equal((await w.inbox(admin)).outstanding, 0);
    assert.equal((await w.inbox(admin)).rows.length, 3);
    await assert.rejects(w.command(finance, step(fin, 'MATCH_SETTLEMENT')));
    console.log(
      'Managed sessions, assignment, rechecks, inspection, settlement, reversal and staged test 835 passed.',
    );
  } finally {
    await Promise.all([runtime?.close(), receipts.close(), schedules.close(), local.close()]);
  }
});
