import { checkBounce } from './correspondence-bounce.mjs';
import { readFileSync } from 'node:fs';
import { scheduleInterruption } from './schedule-access.mjs';
import { checkReferenceAccess } from './reference-access.mjs';
import { verifyManualParity, verifiedComparison } from './schedule-parity.mjs';
import { prepareGuidance } from './analysis/prepare-guidance.mjs';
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
import { TestInbox } from '@rez-claims/integrations';
import { receiptTransition, collectReceipt, replacementGate } from '@rez-claims/domain';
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
const voidItem = inspectTestSubmissions(file('P-void'))[0];
assert.equal(verifiedSettlement(voidItem, prior, 'REVIEW_REVERSAL_AND_835').authorized, true);
// A literal asterisk in a value is not an element boundary in this interchange.
const alternate835 = document.replaceAll('*', '|');
for (const [from, to] of [
  ['I|0', 'I|0'],
  ['I|0', 'I*0'],
  ['1|CORR', '1*CORR'],
  ['PE|SAMPLE', 'PE*SAMPLE'],
  ['0||SYN-ORIGINAL', '0|*SYN-ORIGINAL'],
]) {
  const changed = alternate835.replace(from, to);
  const correction = { ...prior.correction, document: changed, approvedDigest: hash(changed) };
  const result = verifiedSettlement(voidItem, { ...prior, correction }, 'REVIEW_REVERSAL_AND_835');
  assert.equal(result.authorized, from === to);
}
for (const [from, to] of [
  ['ISA*00*          ', 'ISA*01*SYNTHETIC '],
  ['*00*          *ZZ*SYN-REZ', '*00*TEST      *ZZ*SYN-REZ'],
  ['ZZ*SYN-REZ', 'XX*SYN-REZ'],
  ['ZZ*SYN-PARTNER', 'XX*SYN-PARTNER'],
  ['00501*000000103', '00401*000000103'],
  ['*X*005010X221A1', '*Y*005010X221A1'],
  ['BPR*I*0', 'BPR*I*1'],
]) {
  const changed = document.replace(from, to);
  assert.notEqual(changed, document);
  const correction = { ...prior.correction, document: changed, approvedDigest: hash(changed) };
  const result = verifiedSettlement(voidItem, { ...prior, correction }, 'REVIEW_REVERSAL_AND_835');
  assert.equal(result.authorized, false);
}
for (const change of [
  { form: '837I' },
  { issues: ['CLAIM_HEADER'] },
  { prior: [] },
  { prior: ['SYN-ORIGINAL', 'OTHER'] },
  { frequency: '7' },
]) {
  assert.equal(
    verifiedSettlement({ ...voidItem, ...change }, prior, 'REVIEW_REVERSAL_AND_835'),
    null,
  );
}
for (const change of [
  { provider: 'OTHER' },
  { billed: 1 },
  { submittedReference: 'OTHER' },
  { correction: { ...prior.correction, approvedDigest: '0'.repeat(64) } },
]) {
  const result = verifiedSettlement(voidItem, { ...prior, ...change }, 'REVIEW_REVERSAL_AND_835');
  assert.equal(result.authorized, false);
}
await browserSandbox(async ({ url, db, root }) => {
  const receipts = createReceiptStore(url),
    schedules = createScheduleStore(url, 'synthetic-fixtures'),
    local = createLocalClaims(url);
  const files = new Map(),
    readVerifiedArchive = async (sha) => files.get(sha);
  const testContact = {
    organization:policy.organization, group:policy.group, partner:'REVENUE_INTEGRITY',
    issue:'CODING', from:'2020-01-01', through:'2099-12-31',
    recipient:'SYN-CODING', approval:randomUUID(),
  };
  const settings = {
    testMailbox:{mailbox:'SYN-INBOX',contacts:[testContact,
      {...testContact,partner:'RATE_OWNER',issue:'TERMS',recipient:'SYN-RATES',approval:randomUUID()}]},
    guidance: await prepareGuidance({
      name: 'Test adapter',
      complete: async ({ evidence }) =>
        JSON.stringify(
          evidence.sources.at(-1).fact.includes('explicitly covers')
            ? { finding: 'SUPPORTS', citations: [1, 2, 3], gaps: [] }
            : { finding: 'INSUFFICIENT', citations: [1, 2], gaps: [3] },
        ),
    }),
    profiles: [
      {
        ...policy,
        replacementComparison: true,
        assistance: true,
        mappings: [policy.mappings[0]],
        outpatient: false,
      },
      { ...policy, professional: false, outpatient: false, revision: 2 },
      {
        ...policy,
        scheduleVersion: 'SYN-ROUTE-3',
        sourceSha256: 'c'.repeat(64),
        outpatient: false,
        revision: 3,
      },
      {
        ...policy,
        scheduleVersion: 'SYN-ROUTE-4',
        sourceSha256: 'e'.repeat(64),
        revision: 4,
        assistance: true,
        mappings: [...policy.mappings, { ...policy.mappings[1], entry: 'P3' }],
      },
      {
        ...policy,
        revision: 5,
        scheduleVersion: 'SYN-ROUTE-3',
        sourceSha256: 'c'.repeat(64),
        outpatient: false,
      },
    ],
    receipts: [],
  };
  settings.profiles.push(
    { ...settings.profiles[4], revision: 6, assistance: true },
    { ...settings.profiles[4], revision: 7, scheduleVersion: 'SYN-ROUTE-7', sourceSha256: 'f'.repeat(64) },
  );
  let runtime;
  try {
    for (const name of ['multiple', 'P-void', 'P-replace', 'absent', 'mismatch', 'unpaid-void']) {
      const bytes =
          name === 'unpaid-void'
            ? Buffer.from(
                file('P-void')
                  .toString()
                  .replaceAll('000000932', '000009615')
                  .replace('SYN-ORIGINAL', 'SYN-VOID'),
              )
            : name === 'P-replace'
              ? Buffer.from(
                  file(name)
                    .toString()
                    .replace('SYN-ORIGINAL', 'SYN-UNPAID')
                    .replace('100.25***11:B:7', '150.25***11:B:7')
                    .replace('SE*25*', 'LX*2~SV1*HC:99213*50*UN*2***1~DTP*472*D8*20261208~REF*6R*NEW-B~SE*29*'),
                )
              : ['absent', 'mismatch'].includes(name)
                ? Buffer.from(
                    file('multiple')
                      .toString()
                      .replaceAll('000000913', name === 'absent' ? '000009613' : '000009614'),
                  )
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
                  billed: 14000,
                  comparison: {
                    stableControls: true,
                    lines: [
                      {
                        control: 'SYN-000000930-A',
                        service: '99213',
                        modifiers: [],
                        date: '2026-12-08',
                        location: '11',
                        revenue: null,
                        units: 1,
                        billed: 9000,
                      },
                      {
                        control: 'OLD-C',
                        service: '71046',
                        modifiers: [],
                        date: '2026-12-08',
                        location: '11',
                        revenue: null,
                        units: 1,
                        billed: 5000,
                      },
                    ],
                  },
                  payment: 'NONE',
                  remit: 'NONE',
                },
              }
            : name === 'absent'
              ? {}
              : name === 'mismatch'
                ? {
                    amendment: {
                      ...settings.receipts[0].amendment,
                      location: '12',
                      document: 'TEST-B',
                      digest: 'b'.repeat(64),
                    },
                  }
                : name === 'unpaid-void'
                  ? {
                      unpaidOriginal: {
                        original: 'SYN-VOID-OLD',
                        payerControl: 'SYN-VOID',
                        form: '837P',
                        billed: 10025,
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
    for (const revenue of [undefined, '0451', '0450']) {
      const comparison = compareAmendment({
        form: '837I', facility: '13',
        lines: [{ number: '1', dates: ['20261208'], code: amend.service, revenue: '0450', modifiers: [] }],
      }, '1', policy, { ...amend, setting: 'OUTPATIENT', location: '13', revenue });
      assert.equal(comparison.matches, revenue === '0450');
      assert.deepEqual(comparison.differences, revenue === '0450' ? [] : ['revenue code']);
      assert.equal(comparison.submittedRevenue, '0450');
    }
    for (const change of [{}, { original: 'OTHER' }, { payerControl: 'OTHER' }]) {
      const reused = structuredClone(settings);
      reused.receipts[3].prior = { ...prior, ...change };
      assert.throws(() => managedRuntime(url, reused, readVerifiedArchive), /Ambiguous original/);
    }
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
    const corrected = await schedules.importProposal({
      ...schedule,
      version: 'SYN-ROUTE-3',
      sourceSha256: 'c'.repeat(64),
      status: 'PROPOSED',
      signedBy: null,
      entries: schedule.entries.slice(0, 2),
    });
    await db.query("UPDATE fee_schedules SET status='SIGNED',signed_by='SYN-TEST' WHERE id=$1", [
      corrected,
    ]);
    const revised = await schedules.importProposal({
      ...schedule,
      version: 'SYN-ROUTE-7',
      sourceSha256: 'f'.repeat(64),
      status: 'PROPOSED',
      signedBy: null,
      entries: [schedule.entries[0], { ...schedule.entries[1], rateCents: 1050 }],
    });
    await db.query("UPDATE fee_schedules SET status='SIGNED',signed_by='SYN-TEST' WHERE id=$1", [revised]);
    const disputed = await schedules.importProposal({
      ...schedule,
      version: 'SYN-ROUTE-4',
      sourceSha256: 'e'.repeat(64),
      status: 'PROPOSED',
      signedBy: null,
      entries: [
        ...schedule.entries,
        { ...schedule.entries[1], id: 'P3', rateCents: 1250 },
        { ...schedule.entries[1], id: 'OTHER-SITE', rateCents: 8800 },
      ],
    });
    await db.query("UPDATE fee_schedules SET status='SIGNED',signed_by='SYN-TEST' WHERE id=$1", [
      disputed,
    ]);
    runtime = managedRuntime(url, settings, readVerifiedArchive);
    const employeeId = randomUUID();
    await runtime.sessions.record('ISSUED', { employeeId, role: 'reviewer' }, 'Claims Review');
    assert.deepEqual((await db.query(
      "SELECT actor, action, employee_role FROM audit_events WHERE entity='employee_access' AND employee_id=$1",
      [employeeId],
    )).rows, [{ actor: 'Claims Review', action: 'EMPLOYEE_ISSUED', employee_role: 'reviewer' }]);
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
    // Rotate the directory while logout is in flight. Only the verified token
    // should be revoked, even if the directory reuses the same workspace.
    const originalToken = await issue('reviewer');
    const originalRow = sessions.at(-1);
    const originalActor = await verify(originalToken);
    assert.ok(originalActor);
    const replacementId = randomUUID();
    sessions[sessions.length - 1] = { ...originalRow, tokenId: replacementId };
    await assert.rejects(verify.signOut({ ...originalActor }), /SESSION_CHANGED/);
    await verify.signOut(originalActor);
    assert.equal(await runtime.sessions.revoked(hash(replacementId)), false);
    sessions[sessions.length - 1] = originalRow;
    assert.equal(await verifier()(originalToken), null);
    const referenceAdmin = await checkReferenceAccess(db, local, issue, verifier, grants);
    const adminToken = await issue('admin'),
      pricingToken = await issue('pricing'),
      financeToken = await issue('finance');
    const admin = await verify(adminToken),
      pricing = await verify(pricingToken),
      finance = await verify(financeToken);
    const reviewerToken = await issue('reviewer');
    const reviewer = await verify(reviewerToken);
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
    const interruptSchedule = scheduleInterruption(db, w, verify, grants);
    await interruptSchedule(adminToken, {
      action:'ACTIVATE', previous:0, fingerprint:choices[0].fingerprint, confirmed:true,
    }, 'local_schedule_policies');
    await activate(0);
    const incomplete = structuredClone(settings);
    delete incomplete.receipts[2].unpaidOriginal.comparison;
    const repeatedModifier = structuredClone(settings);
    repeatedModifier.receipts[2].unpaidOriginal.comparison.lines[1].modifiers = ['25', '25'];
    const duplicate = structuredClone(settings);
    const originalLines = duplicate.receipts[2].unpaidOriginal.comparison.lines;
    originalLines[1].control = originalLines[0].control;
    const imbalance = structuredClone(settings);
    imbalance.receipts[2].unpaidOriginal.billed++;
    const revenue = structuredClone(settings);
    revenue.receipts[2].unpaidOriginal.comparison.lines[1].revenue = '0450';
    for (const [source, reason] of [
      [incomplete, 'MISSING_LINES'], [repeatedModifier, undefined],
      [duplicate, 'DUPLICATE_CONTROL'], [imbalance, 'TOTAL'], [revenue, 'REVENUE'],
    ]) {
      const held = managedRuntime(url, source, readVerifiedArchive);
      try {
        await managedTick(held, receipts, { readVerifiedArchive })();
        const row = (await held.workspace.inbox(pricing)).rows.find((r) => r.replacement);
        assert.equal(row.replacement.reason, 'LINE_REVIEW');
        assert.equal(row.replacement.comparisonHold, reason);
        if (source === duplicate) {
          await withControlBrowser(root, receipts, async (page, origin) => {
            await page.goto(origin + '/review');
            const panel = page.getByRole('region', { name: 'Schedule review' });
            await panel.locator('.schedule-row').filter({ hasText: row.taskId.slice(0, 8) }).click();
            const detail = panel.locator('article').filter({ hasText: 'Check the original claim' });
            await detail.getByText(/Multiple original lines share a reference/).waitFor();
            assert.equal(await detail.locator('option[value="CONFIRM_COMPARISON"]').count(), 0);
            for (const width of [1440, 320]) {
              await page.setViewportSize({ width, height: 900 });
              assert.ok(await detail.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
              if (process.env.SCOPE_SHOTS)
                await detail.screenshot({path:process.env.SCOPE_SHOTS+'controls-'+width+'.png'});
            }
          }, local, 'dist', { access: () => verify(pricingToken), schedule: () => held.workspace });
        }
        if (source === repeatedModifier) {
          assert.deepEqual(row.replacement.originalIssues, [{ control: 'OLD-C', issue: 'REPEATED_MODIFIER' }]);
          await withControlBrowser(root, receipts, async (page, origin) => {
            await page.goto(origin + '/review');
            const panel = page.getByRole('region', { name: 'Schedule review' });
            await panel.locator('.schedule-row').filter({ hasText: row.taskId.slice(0, 8) }).click();
            const detail = panel.locator('article').filter({ hasText: 'Original line OLD-C' });
            await detail.getByText('Repeated modifier', { exact: true }).waitFor();
            assert.equal(await detail.locator('option[value="CONFIRM_COMPARISON"]').count(), 0);
            for (const width of [1440, 768, 320]) {
              await page.setViewportSize({ width, height: 900 });
              assert.ok(await detail.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
              if (process.env.SCOPE_SHOTS)
                await detail.screenshot({path:process.env.SCOPE_SHOTS+'prior-'+width+'.png'});
            }
          }, local, 'dist', { access: () => verify(pricingToken), schedule: () => held.workspace });
        } else assert.equal(row.replacement.originalIssues, undefined);
        assert.equal(row.comparable, false);
        assert.deepEqual(row.matches, []);
        await assert.rejects(
          held.workspace.command(pricing, {
            action: 'RECORD',
            taskId: row.taskId,
            fingerprint: row.fingerprint,
            confirmed: true,
            outcome: 'CONFIRM_COMPARISON',
          }),
          /REVIEW_NOT_ALLOWED/,
        );
      } finally {
        await held.close();
      }
    }
    await tick();
    await tick();
    const step = (row, step) => ({
      action: 'STEP',
      taskId: row.taskId,
      fingerprint: row.fingerprint,
      step,
      confirmed: true,
    });
    // Reopening the same archive with another original must not offer a new
    // comparison or void, even after the conflicting revision becomes latest.
    const swapped = structuredClone(settings);
    const changed = swapped.receipts.filter(r => r.unpaidOriginal || r.prior);
    assert.equal(changed.length, 3);
    for (const row of changed) (row.unpaidOriginal ?? row.prior).original += '-OTHER';
    const alternateSource = managedRuntime(url, swapped, readVerifiedArchive);
    try {
      const other = alternateSource.workspace;
      const priorReplacement = (await w.inbox(pricing)).rows.find(r => r.replacement);
      const priorVoid = (await w.inbox(reviewer)).rows.find(r => r.unpaidVoid);
      await assert.rejects(other.command(pricing, step(priorReplacement, 'INSPECT')), /STALE_REVIEW/);
      await assert.rejects(other.command(reviewer, step(priorVoid, 'VOID_UNPAID')), /STALE_REVIEW/);
      for (const { id, ordinal } of changed) {
        const held = await other.process(id, ordinal);
        assert.equal(held.evidence.followup, 'VERIFY_ORIGINAL');
        assert.equal(held.evidence.owner, 'reviewer');
        assert.deepEqual(held.evidence.gate.matches, []);
        assert.equal((await other.process(id, ordinal)).taskId, held.taskId);
      }
      const holds = (await other.inbox(reviewer)).rows.filter(r => r.reason === 'VERIFY_ORIGINAL');
      assert.equal(holds.length, 3);
      for (const hold of holds) {
        assert.ok(!hold.comparable && !hold.unpaidVoid && !hold.replacement && !hold.settlement);
        await assert.rejects(other.command(reviewer, step(hold, 'VOID_UNPAID')));
        await assert.rejects(other.command(finance, step(hold, 'REVERSE')));
        await assert.rejects(other.command(finance, step(hold, 'STAGE_835')));
      }
      // An intervening source hold must not hide a settlement even when no
      // offset or financial authorization has been recorded yet.
      const downgrade = structuredClone(settings);
      const paidReceipt = downgrade.receipts.find(r => r.prior);
      const { original, form, payerControl, billed } = paidReceipt.prior;
      delete paidReceipt.prior;
      paidReceipt.unpaidOriginal = { original, form, payerControl, billed, payment: 'NONE', remit: 'NONE' };
      const erased = managedRuntime(url, downgrade, readVerifiedArchive);
      try {
        const review = await erased.workspace.process(paidReceipt.id, paidReceipt.ordinal);
        assert.equal(review.evidence.followup, 'VERIFY_PRIOR_FINANCES');
        assert.equal(review.evidence.owner, 'finance');
        assert.ok(!review.evidence.unpaidVoid && !review.evidence.settlement);
        assert.deepEqual(review.evidence.gate.matches, []);
        assert.equal((await erased.workspace.process(paidReceipt.id, paidReceipt.ordinal)).taskId, review.taskId);
        await assert.rejects(erased.workspace.command(reviewer, step(review, 'VOID_UNPAID')));
        await assert.rejects(erased.workspace.command(finance, step(review, 'REVERSE')));
      } finally {
        await erased.close();
      }
      for (const { id, ordinal } of changed) await w.process(id, ordinal);
      await assert.rejects(w.command(pricing, step(priorReplacement, 'INSPECT')), /STALE_REVIEW/);
      await assert.rejects(w.command(reviewer, step(priorVoid, 'VOID_UNPAID')), /STALE_REVIEW/);
    } finally {
      await alternateSource.close();
    }
    const rows = (await w.inbox(pricing)).rows;
    const pr = rows.find((r) => r.amendment?.matches);
    const absent = rows.find((r) => r.rateEvidence?.basis === 'MISSING');
    const mismatch = rows.find((r) => r.rateEvidence?.basis === 'CONFLICT');
    assert.equal(absent.guidance, null);
    assert.equal(absent.rateEvidence.service, '71046');
    assert.deepEqual(mismatch.amendment.differences, ['location']);
    const request = (row) => ({
      action: 'RECORD',
      taskId: row.taskId,
      fingerprint: row.fingerprint,
      confirmed: true,
      outcome: 'REQUEST_EVIDENCE',
    });
    for (const row of [pr, absent, mismatch]) {
      await assert.rejects(w.command(pricing, request(row)), /INSPECTION_REQUIRED/);
      await assert.rejects(w.command(finance, step(row, 'INSPECT')));
    }
    const alternate = await verify(await issue('pricing'));
    assert.ok(alternate);
    const replacement = rows.find((r) => r.replacement);
    assert.equal(replacement.reason, 'COMPARE_REPLACEMENT');
    assert.equal(replacement.comparable, true);
    assert.equal(replacement.matches[0].allowedCents, 1000);
    assert.equal(replacement.replacement.original, 'SYN-OLD');
    assert.equal(replacement.replacement.changes[0].kind, 'Changed');
    assert.equal(replacement.replacement.changes[0].allowed, 1000);
    assert.deepEqual(
      replacement.replacement.changes.map((c) => [c.kind, c.allowed]),
      [['Changed', 1000], ['Added', 2000], ['Removed', null]],
    );
    assert.equal(replacement.replacement.billed, 14000);
    assert.deepEqual(pr.amendment.differences, []);
    assert.equal(pr.amendment.matches, true);
    assert.equal(pr.guidance, null);
    const selected = (await w.inbox(pricing, pr.fingerprint)).rows.find(r => r.taskId === pr.taskId);
    assert.equal(selected.archiveCheck, 'VERIFIED');
    assert.deepEqual(selected.guidance, { provider: 'Test adapter', action: null });
    await assert.rejects(w.command(pricing, { ...step(pr, 'INSPECT'), confirmed: false }));
    const fin = (await w.inbox(finance)).rows[0];
    assert.equal(fin.settlement.authorized, true);
    await assert.rejects(w.command(pricing, step(pr, 'ACCEPT_GUIDANCE')));
    await assert.rejects(w.command(finance, step(fin, 'REVERSE')));
    await assert.rejects(w.command(pricing, step(fin, 'MATCH_SETTLEMENT')));
    let token = pricingToken;
    let workspace = w;
    await withControlBrowser(
      root,
      receipts,
      async (page, origin) => {
        const panel = page.getByRole('region', { name: 'Schedule review' });
        const open = async () => {
          await page.goto(origin + '/review');
          if (token === pricingToken) {
            await panel
              .locator('.schedule-row')
              .filter({ hasText: 'Compare the replacement' })
              .click();
            await panel.getByText('Original claim · SYN-OLD').waitFor();
            const totals = panel.getByRole('region', { name: 'Replacement comparison' });
            for (const text of ['$140.00 billed', '$150.25 billed', '$10.25 increase', '$30.00 allowed by schedule'])
              await totals.getByText(text, { exact: true }).waitFor();
            const changes = panel.locator('.replacement-change');
            assert.equal(await changes.count(), 3);
            const changed = await changes.filter({ hasText: 'Changed · SYN-000000930-A' }).innerText();
            assert.match(changed, /Changed fields · billed amount/);
            assert.match(changed, /Entry .+ · \$10.00 × 1 = \$10.00 allowed/);
            assert.match(await changes.filter({ hasText: 'Added · NEW-B' }).innerText(),
              /Entry .+ · \$10.00 × 2 = \$20.00 allowed/);
            const removed = await changes.filter({ hasText: 'Removed · OLD-C' }).innerText();
            assert.match(removed, /Excluded from the new total/);
            assert.doesNotMatch(removed, /Entry |allowed/);
            for (const width of [320, 390, 430, 768, 1440]) {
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
            const attestation = panel.getByLabel(/I compared both versions/);
            await attestation.check();
            await panel.getByLabel('Finding', { exact: true }).selectOption('REQUEST_EVIDENCE');
            assert.ok(await panel.getByRole('button', { name: 'Record finding' }).isDisabled());
            await panel.getByLabel('Finding', { exact: true }).selectOption('CONFIRM_COMPARISON');
            assert.equal(await attestation.isChecked(), false);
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
        const comparison = panel.getByRole('region', { name: 'Evidence for this suggestion' });
        const checkComparison = async (row, match) => {
          await comparison.getByText(/Does an authorized amendment/).waitFor();
          const text = await comparison.innerText();
          for (const fact of [row.rateEvidence.service, row.rateEvidence.date, row.rateEvidence.schedule,
            row.amendment.document, 'service code, modifiers']) assert.ok(text.includes(fact), fact);
          if (match) assert.match(text, /Matches this line/);
          else {
            assert.match(text, /Check location/);
            assert.match(text, /Missing evidence · dated schedule/);
          }
          for (const width of [320, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
            if (process.env.SCOPE_SHOTS) await comparison.screenshot({
              path: process.env.SCOPE_SHOTS + 'citation-' + row.rateEvidence.basis + width + '.png',
            });
          }
        };
        await checkComparison(pr, true);
        const archived = (await db.query(
          "SELECT evidence->>'archive' AS sha FROM local_schedule_tasks WHERE id=$1", [pr.taskId],
        )).rows[0].sha;
        const originalBytes = files.get(archived);
        assert.ok(originalBytes);
        let reads = 0;
        const guarded = managedRuntime(url, settings, async hash => {
          reads++;
          assert.equal(hash, archived);
          return readVerifiedArchive(hash);
        });
        try {
          const inbox = guarded.workspace.inbox;
          await inbox(pricing);
          await inbox(reviewer, pr.fingerprint);
          await inbox(pricing, '0'.repeat(64));
          await assert.rejects(inbox(pricing, pr.fingerprint, async () => false), /SERVICE_DENIED/);
          assert.equal(reads, 0);
          let checks = 0;
          await assert.rejects(inbox(pricing, pr.fingerprint, async () => ++checks === 1), /SERVICE_DENIED/);
          assert.equal(reads, 1);
          const result = await inbox(pricing, pr.fingerprint, async () => true);
          assert.deepEqual(result.rows.filter(r => r.archiveCheck === 'VERIFIED').map(r => r.taskId), [pr.taskId]);
          assert.equal(reads, 2);
        } finally {
          await guarded.close();
        }
        try {
          files.delete(archived);
          const readSelected = async () =>
            (await w.inbox(pricing, pr.fingerprint)).rows.find(r => r.taskId === pr.taskId);
          const missing = await readSelected();
          assert.equal(missing.guidance, null, 'Missing archive must withhold the suggestion');
          assert.equal(missing.archiveCheck, 'UNAVAILABLE');
          files.set(archived, Buffer.from('changed'));
          assert.equal((await readSelected()).archiveCheck, 'UNAVAILABLE');
        } finally {
          files.set(archived, originalBytes);
        }
        const second = (await w.inbox({ ...pricing, employeeId: randomUUID() }, pr.fingerprint)).rows.find(
          (r) => r.taskId === pr.taskId);
        assert.deepEqual(second.guidance, { provider: 'Test adapter', action: null });
        await assert.rejects(
          w.command({ ...pricing, employeeId: randomUUID() }, step(pr, 'ACCEPT_GUIDANCE')),
        );
        await assert.rejects(
          w.command({ ...pricing, employeeId: randomUUID() }, request(pr)),
          /INSPECTION_REQUIRED/,
        );
        // Invalid adapter metadata removes guidance without clearing the inspection.
        const invalid = structuredClone(settings);
        invalid.guidance.signed.citations = [];
        const offline = managedRuntime(url, invalid, readVerifiedArchive);
        try {
          const manual = (await offline.workspace.inbox(pricing, pr.fingerprint)).rows.find(
            (r) => r.taskId === pr.taskId,
          );
          assert.equal(manual.guidance, null);
          assert.equal(manual.inspected, true);
          // A background refresh must reveal the manual finding without a reload.
          const refresh = async (host) => {
            workspace = host;
            const refreshed = page.waitForResponse((r) => r.url().endsWith('/api/schedule-inbox') &&
              r.request().method() === 'GET');
            await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
            await refreshed;
          };
          const retryArchive = panel.getByRole('button', { name: 'Check original 837 again' });
          for (const host of [w, offline.workspace]) {
            try {
              files.delete(archived);
              await refresh(host);
              await retryArchive.waitFor();
              assert.equal(await comparison.count(), 0);
              assert.equal(await panel.getByLabel('Finding', { exact: true }).count(), 0);
              assert.equal(await panel.getByLabel('Guided review').count(), 0);
              await assert.rejects(host.command(pricing, request(pr)), /ARCHIVE_READ_FAILED/);
              if (host === w && process.env.SCOPE_SHOTS) {
                for (const width of [320, 768, 1440]) {
                  await page.setViewportSize({ width, height: 900 });
                  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
                  await retryArchive.locator('..').screenshot({
                    path: process.env.SCOPE_SHOTS + 'archive-' + width + '.png',
                  });
                }
              }
            } finally {
              files.set(archived, originalBytes);
            }
            await retryArchive.press('Enter');
            await retryArchive.waitFor({ state: 'detached' });
            await panel.getByLabel('Finding', { exact: true }).waitFor();
            assert.equal(await comparison.count(), 0);
          }
          const finding = panel.getByLabel('Finding', { exact: true });
          await finding.waitFor();
          assert.equal(await finding.inputValue(), '');
          assert.equal(await comparison.count(), 0);
          assert.equal(await panel.getByLabel('Guided review').count(), 0);
          await finding.selectOption('REQUEST_EVIDENCE');
          await refresh(w);
          await panel.getByLabel('Guided review').waitFor();
          assert.equal(await panel.getByLabel('Guided review').isChecked(), false);
          assert.equal(await finding.inputValue(), 'REQUEST_EVIDENCE');
          await panel.getByLabel('Guided review').check();
          await checkComparison(pr, true);
          await assert.rejects(
            offline.workspace.command(pricing, step(pr, 'ACCEPT_GUIDANCE')),
            /STALE_REVIEW/,
          );
          const replay = await offline.workspace.process(settings.receipts[0].id, 1);
          assert.equal(replay.taskId, pr.taskId);
        } finally {
          await offline.close();
        }
        const expand = (row) =>
          panel
            .locator('.schedule-row')
            .filter({ hasText: row.taskId.slice(0, 8) })
            .click();
        await panel.getByRole('button', { name: 'Prepare evidence request' }).click();
        await panel.getByText(/Evidence request prepared/).waitFor();
        assert.equal(
          await panel.getByLabel('Finding', { exact: true }).inputValue(),
          'REQUEST_EVIDENCE',
        );
        assert.equal((await w.inbox(pricing)).rows.find((r) => r.amendment?.matches).outcome, null);
        const decided = async (row) => {
          const current = (await w.inbox(pricing, row.fingerprint)).rows.find(r => r.taskId === row.taskId);
          assert.equal(current.archiveCheck, 'VERIFIED');
          assert.equal(current.guidance, null, 'A recorded decision must suppress another suggestion');
          assert.equal(current.outcome, null);
          for (const choice of ['ACCEPT_GUIDANCE', 'DECLINE_GUIDANCE'])
            await assert.rejects(w.command(pricing, step(row, choice)), /REVIEW_NOT_ALLOWED/);
        };
        await decided(pr);
        const another = (await w.inbox(alternate, pr.fingerprint)).rows.find(r => r.taskId === pr.taskId);
        assert.equal(another.guidance, null);
        assert.equal(another.steps.includes('ACCEPT_GUIDANCE'), false);
        await panel.getByLabel('I reviewed the evidence and confirm this finding.').check();
        // The signed choice belongs to the reviewer and revision, independently of the adapter.
        const interrupted = managedRuntime(url, { ...settings, guidance: undefined }, readVerifiedArchive);
        workspace = interrupted.workspace;
        try {
          await page.reload();
          await expand(pr);
          await panel.getByText(/Evidence request prepared/).waitFor();
          assert.equal(await panel.getByLabel('Finding', { exact: true }).inputValue(), 'REQUEST_EVIDENCE');
          assert.equal(await panel.getByLabel('Guided review').count(), 0);
          assert.equal(await panel.getByLabel('I reviewed the evidence and confirm this finding.').isChecked(), false);
          assert.equal(await panel.getByRole('button', { name: 'Record finding' }).isDisabled(), true);
          if (process.env.SCOPE_SHOTS) {
            const form = panel.locator('form').filter({ has: page.getByLabel('Finding', { exact: true }) });
            for (const width of [1440, 768, 320]) {
              await page.setViewportSize({ width, height: 900 });
              await form.screenshot({ path: process.env.SCOPE_SHOTS + 'draft-' + width + '.png' });
              assert.ok(await form.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
            }
          }
          const restored = panel.getByLabel('Finding', { exact: true });
          await panel.getByLabel('I reviewed the evidence and confirm this finding.').check();
          await restored.selectOption('DISPUTE');
          assert.equal(await panel.getByLabel('I reviewed the evidence and confirm this finding.').isChecked(), false);
          await restored.selectOption('REQUEST_EVIDENCE');
          await confirm('Record finding');
          await panel.getByText(/Finding recorded/).waitFor();
          // Saving switches from the selected task to a fresh inbox query.
          // Keep this runtime alive until that second read has completed.
          await panel.locator('.schedule-row:enabled[aria-expanded="false"]')
            .filter({ hasText: pr.taskId.slice(0, 8) }).waitFor();
        } finally {
          workspace = w;
          await interrupted.close();
        }
        await assert.rejects(w.command(pricing, request(pr)));
        for (const row of [mismatch, absent]) {
          await expand(row);
          const missing = row === absent;
          await panel.getByText(missing ? /No usable amendment/ : /Mismatch in location/).waitFor();
          assert.equal(await panel.getByLabel('Finding', { exact: true }).count(), 0);
          if (missing) assert.equal(await panel.getByLabel('Guided review').count(), 0);
          else await panel.getByLabel('Guided review').check();
          for (const width of [320, 390, 430, 768, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
            if (process.env.SCOPE_SHOTS)
              await panel.screenshot({
                path: process.env.SCOPE_SHOTS + row.rateEvidence.basis + width + '.png',
              });
          }
          await confirm('Confirm evidence review');
          await panel.getByText(/Evidence review confirmed/).waitFor();
          if (!missing) {
            await panel.getByText('Obtain a signed entry from the schedule owner').waitFor();
            await checkComparison(row, false);
            await panel.getByRole('button', { name: 'Continue manually' }).click();
            await panel.getByText(/Suggestion declined/).waitFor();
            await decided(row);
            const otherView = async () => (await w.inbox(alternate, row.fingerprint)).rows.find(
              (item) => item.taskId === row.taskId);
            const pending = await otherView();
            assert.deepEqual(pending.steps, []);
            assert.equal(pending.guidance, null);
            await assert.rejects(w.command(alternate, request(row)), /INSPECTION_REQUIRED/);
            await w.command(alternate, step(row, 'INSPECT'));
            const inspected = await otherView();
            assert.equal(inspected.inspected, true);
            assert.deepEqual(inspected.steps, ['INSPECT']);
            assert.equal(inspected.guidance, null);
            await assert.rejects(w.command(alternate, step(row, 'ACCEPT_GUIDANCE')), /REVIEW_NOT_ALLOWED/);
          }
          // Lose assistance after decline and finish from the same signed evidence.
          const disconnected = managedRuntime(
            url,
            { ...settings, guidance: undefined },
            readVerifiedArchive,
          );
          workspace = disconnected.workspace;
          try {
            await page.reload();
            await expand(row);
            await panel.getByText(/Evidence review confirmed/).waitFor();
            assert.equal(await panel.getByLabel('Finding', { exact: true }).inputValue(), '');
            await panel.getByLabel('Finding', { exact: true }).selectOption('REQUEST_EVIDENCE');
            await confirm('Record finding');
            await panel.getByText(/Finding recorded/).waitFor();
            await expand(row);
            await panel.getByText(/Pricing · Signed terms request/).waitFor();
            if(missing){
              const contact=panel.locator('.coding-request');
              await contact.getByText('Schedule owner request template').click();
              assert.equal(await contact.getByRole('button',{name:'Submit to test outbox'}).count(),0);
              await contact.getByLabel('Secure request reference').fill('SYN-MISSING');
              await contact.getByRole('checkbox').check();
              await contact.getByRole('button',{name:'Record secure request'}).click();
              await contact.getByText('Secure request recorded').waitFor();
              assert.ok((await contact.innerText()).includes('SYN-MISSING'));
            }
            assert.equal(await panel.getByLabel('Finding', { exact: true }).count(), 0);
            const closed = await workspace.process(settings.receipts[0].id, 1);
            assert.equal(closed.taskId, pr.taskId);
            assert.equal(closed.outcome, 'REQUEST_EVIDENCE');
          } finally {
            workspace = w;
            await disconnected.close();
          }
          const saved = (await w.inbox(pricing)).rows.find((r) => r.taskId === row.taskId);
          assert.equal(saved.outcome, 'REQUEST_EVIDENCE');
          assert.deepEqual(
            saved.steps.sort(),
            missing ? ['INSPECT'] : ['DECLINE_GUIDANCE', 'INSPECT'],
          );
        }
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
        token = reviewerToken;
        await open();
        const unpaid = (await w.inbox(reviewer)).rows.find((r) => r.unpaidVoid);
        assert.ok(unpaid);
        await assert.rejects(w.command(finance, step(unpaid, 'VOID_UNPAID')));
        await assert.rejects(w.command(reviewer, step(unpaid, 'REVERSE')));
        for (const width of [320, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
          if (process.env.SCOPE_SHOTS)
            await panel.screenshot({ path: process.env.SCOPE_SHOTS + 'void-' + width + '.png' });
        }
        await confirm('Record unpaid void');
        await panel.getByText(/Unpaid void recorded. No reversal/).waitFor();
        await assert.rejects(w.command(reviewer, step(unpaid, 'VOID_UNPAID')));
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
        await panel.getByText('Verify the approved correction before reversal').waitFor();
        // A failed offset rolls back its audit record and leaves staging blocked.
        await db.query(
          "ALTER TABLE local_schedule_steps ADD CONSTRAINT test_offset_failure CHECK (step <> 'REVERSE')",
        );
        try {
          await assert.rejects(w.command(finance, step(fin, 'REVERSE')), /test_offset_failure/);
          await assert.rejects(w.command(finance, step(fin, 'STAGE_835')));
          assert.equal(
            (
              await db.query(
                "SELECT count(*) FROM audit_events WHERE entity_id=$1 AND action='REVERSE'",
                [fin.taskId],
              )
            ).rows[0].count,
            '0',
          );
        } finally {
          await db.query('ALTER TABLE local_schedule_steps DROP CONSTRAINT test_offset_failure');
        }
        // Force a competing reservation in this disposable database. Each
        // collision must roll back both the Finance signature and the offset.
        const keys = [['trace',prior.trace],['trace',prior.correction.trace],['control',document.split('*')[13]]]
          .map(pair=>hash(JSON.stringify([policy.organization,policy.group,...pair]))).sort();
        const match=(await db.query("SELECT event_id FROM local_schedule_steps WHERE task_id=$1 AND step='MATCH_SETTLEMENT'",[fin.taskId])).rows[0];
        for(const key of keys){
          await db.query('INSERT INTO local_correction_controls(reversal_id,scope_key) VALUES ($1,$2)',[match.event_id,key]);
          try {
            await assert.rejects(w.command(finance, step(fin,'REVERSE')), /REVIEW_NOT_ALLOWED/);
            assert.equal((await db.query("SELECT 1 FROM audit_events WHERE action='REVERSE' AND entity_id=$1",[fin.taskId])).rowCount,0);
          } finally {
            await db.query('ALTER TABLE local_correction_controls DISABLE TRIGGER preserve_correction_controls');
            try { await db.query('DELETE FROM local_correction_controls WHERE reversal_id=$1',[match.event_id]); }
            finally { await db.query('ALTER TABLE local_correction_controls ENABLE TRIGGER preserve_correction_controls'); }
          }
        }
        await confirm('Record local reversal');
        await panel.getByText('Verify the reversal and stage the corrected 835').waitFor();
        // Simulate damaged restored history in this disposable database.
        // A step name alone must never authorize the corrected remittance.
        const damaged = async (table, trigger, field, value, stepName) => {
          const id = (await db.query(
            'SELECT event_id FROM local_schedule_steps WHERE task_id=$1 AND step=$2',
            [fin.taskId, stepName],
          )).rows[0].event_id;
          const key = table === 'audit_events' ? 'id' : 'event_id';
          const original = (await db.query(
            `SELECT ${field} AS value FROM ${table} WHERE ${key}=$1`, [id],
          )).rows[0].value;
          const change = v => db.query(`UPDATE ${table} SET ${field}=$2 WHERE ${key}=$1`, [id, v]);
          await db.query(`ALTER TABLE ${table} DISABLE TRIGGER ${trigger}`);
          try {
            await change(value);
            const held = (await w.inbox(finance)).rows.find(r => r.taskId === fin.taskId);
            assert.equal(held.reason, 'VERIFY_VOID_HISTORY');
            assert.equal(held.settlement, null);
            assert.deepEqual(held.steps, []);
            if (field === 'delta_cents') {
              const recovery = await page.context().browser().newPage();
              recovery.setDefaultTimeout(6000);
              await recovery.goto(origin + '/review');
              const view = recovery.getByRole('region', { name: 'Schedule review' });
              await view.locator('.schedule-row').filter({ hasText: 'Verify the void history' }).click();
              await view.getByText('Void history could not be verified').waitFor();
              assert.equal(await view.getByRole('checkbox').count(), 0);
              for (const width of [320, 1440]) {
                await recovery.setViewportSize({ width, height: 900 });
                assert.ok(await view.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
                if (process.env.SCOPE_SHOTS)
                  await view.screenshot({ path: process.env.SCOPE_SHOTS + 'recovery-' + width + '.png' });
              }
              await change(original);
              await view.getByRole('button', { name: 'Recheck void history' }).click();
              await view.getByRole('button', { name: 'Stage corrected 835' }).waitFor();
              await recovery.close();
              await change(value);
            }
            await assert.rejects(w.command(finance, step(fin, 'STAGE_835')), /UNVERIFIED_VOID_HISTORY/);
            const staged = await db.query(
              "SELECT 1 FROM local_schedule_steps WHERE task_id=$1 AND step='STAGE_835'", [fin.taskId]);
            assert.equal(staged.rowCount, 0);
          } finally {
            await change(original);
            await db.query(`ALTER TABLE ${table} ENABLE TRIGGER ${trigger}`);
          }
        };
        await damaged('local_schedule_steps', 'preserve_schedule_steps', 'delta_cents', -1, 'REVERSE');
        await damaged('audit_events', 'preserve_schedule_audit', 'employee_role', 'pricing', 'MATCH_SETTLEMENT');
        await damaged('audit_events', 'preserve_schedule_audit', 'entity_id', randomUUID(), 'REVERSE');
        await confirm('Stage corrected 835');
        await panel.getByText(/Corrected 835 staged/).waitFor();
        // A restored reversal missing a trace must not look complete.
        const traceKey = hash(JSON.stringify([policy.organization,policy.group,'trace',prior.trace]));
        await db.query('ALTER TABLE local_correction_controls DISABLE TRIGGER preserve_correction_controls');
        try {
          await db.query('UPDATE local_correction_controls SET scope_key=$1 WHERE scope_key=$2',[hash('damaged'),traceKey]);
          const held=(await w.inbox(finance)).rows.find(row=>row.taskId===fin.taskId);
          assert.equal(held.reason,'VERIFY_VOID_HISTORY');
          await db.query('UPDATE local_correction_controls SET scope_key=$1 WHERE scope_key=$2',[traceKey,hash('damaged')]);
        } finally {
          await db.query('ALTER TABLE local_correction_controls ENABLE TRIGGER preserve_correction_controls');
        }
        const reserved=async()=> (await db.query('SELECT scope_key FROM local_correction_controls WHERE reversal_id IS NOT NULL ORDER BY scope_key')).rows.map(r=>r.scope_key);
        assert.deepEqual(await reserved(),keys);
        // Run the actual upgrade against pre-upgrade table shapes, using the
        // recorded reversal and staged document in this isolated test database.
        const migration=readFileSync(new URL('../packages/db/prisma/migrations/20261223000200_shared_835_controls/migration.sql',import.meta.url),'utf8');
        await db.query('CREATE TEMP TABLE local_schedule_steps AS SELECT * FROM local_schedule_steps');
        await db.query('ALTER TABLE pg_temp.local_schedule_steps ADD PRIMARY KEY(event_id)');
        await db.query('CREATE TEMP TABLE local_correction_controls(event_id uuid NOT NULL,scope_key char(64) PRIMARY KEY)');
        try {
          await db.query(migration);
          assert.deepEqual(await reserved(),keys);
        } finally {
          await db.query('ROLLBACK');
          await db.query('DROP TABLE pg_temp.local_correction_controls,pg_temp.local_schedule_steps');
        }
        await panel.getByText('0 to review · 0 waiting · 1 recorded').waitFor();
        await logout();
        const exits = await db.query(
          'SELECT session_digest, employee_id, employee_role FROM local_employee_signouts',
        );
        assert.equal(exits.rows.length, 5);
        for (const actor of [originalActor, referenceAdmin, pricing, reviewer, finance]) {
          const row = sessions.find((s) => s.workspaceKey === actor.workspaceKey);
          assert.deepEqual(exits.rows.find((e) => e.employee_id === actor.employeeId), {
            employee_id: actor.employeeId,
            employee_role: actor.role,
            session_digest: hash(row.tokenId),
          });
        }
      },
      local,
      'dist',
      {
        access: Object.assign(() => verify(token), { signOut: verify.signOut }),
        schedule: () => workspace,
      },
    );
    await assert.rejects(w.command(finance, step(fin, 'REVERSE')));
    const events = await db.query('SELECT step,delta_cents,document FROM local_schedule_steps');
    assert.equal(events.rows.filter((e) => e.step === 'REVERSE').length, 1);
    assert.equal(Number(events.rows.find((e) => e.step === 'REVERSE').delta_cents), -7500);
    assert.equal(events.rows.find((e) => e.step === 'STAGE_835').document, document);
    for (const row of [pr, mismatch, absent]) {
      const audit = await db.query(
        "SELECT action,employee_id FROM audit_events WHERE entity='schedule_task' AND entity_id=$1",
        [row.taskId],
      );
      const other = audit.rows.filter((e) => e.employee_id !== pricing.employeeId);
      assert.deepEqual(other, row === mismatch ? [{ action: 'INSPECT', employee_id: alternate.employeeId }] : []);
      assert.deepEqual(audit.rows.filter((e) => e.employee_id === pricing.employeeId).map((e) => e.action).sort(), [
        ...(row === absent ? [] : [row === pr ? 'ACCEPT_GUIDANCE' : 'DECLINE_GUIDANCE']),
        'INSPECT',
        'REQUEST_EVIDENCE',
      ]);
    }
    const reviewed = (await w.inbox(pricing)).rows.find((r) => r.taskId === pr.taskId);
    const afterAccept = (await w.inbox(alternate, pr.fingerprint)).rows.find((r) => r.taskId === pr.taskId);
    assert.equal(afterAccept.guidance, null);
    assert.deepEqual(afterAccept.steps, []);
    assert.equal(afterAccept.outcome, 'REQUEST_EVIDENCE');
    const manual = await verifyManualParity({
      settings,
      readVerifiedArchive,
      admin,
      pricing,
      initial: pr,
      reviewed,
      events: (
        await db.query(
          "SELECT action,employee_id FROM audit_events WHERE entity='schedule_task' AND entity_id=$1",
          [pr.taskId],
        )
      ).rows,
    }, db);
    // Admin activates a new schedule after intake checked the prior quarantine.
    const stages = [];
    const activeBefore = await w.activeRevision();
    const pending = managedTick({ workspace: w, receipts: [runtime.receipts[0]] }, receipts, {
      readVerifiedArchive,
      async intakeQuarantined(_id, _ordinal, revision) {
        if (revision === activeBefore) await activate(1);
        return revision !== activeBefore;
      },
      async recordIntakeStage(_id, _ordinal, revision, _sha, stage) {
        stages.push([revision, stage]);
      },
    });
    await assert.rejects(pending(), /SCHEDULE_RECHECK_PENDING/);
    assert.deepEqual(stages, [[activeBefore, 'STARTED'], [activeBefore, 'RETRY']]);
    await assert.rejects(pending(), /SCHEDULE_RECHECK_PENDING/);
    assert.equal(stages.length, 2);
    assert.equal((await db.query('SELECT 1 FROM local_schedule_tasks WHERE policy_revision > $1', [activeBefore])).rowCount, 0);
    await tick();
    assert.equal((await w.inbox(admin)).outstanding, 0);
    assert.equal((await w.inbox(admin)).rows.length, 6);
    await assert.rejects(w.command(finance, step(fin, 'MATCH_SETTLEMENT')));
    await activate(2);
    await tick();
    const disabledReplacement = (await w.inbox(pricing)).rows.find((r) => r.replacement);
    assert.equal(disabledReplacement.replacement.reason, 'PROCESSING_DISABLED');
    assert.equal(disabledReplacement.comparable, false);
    assert.deepEqual(disabledReplacement.matches, []);
    assert.equal(disabledReplacement.outcome, null);
    await assert.rejects(
      w.command(pricing, { ...request(replacement), outcome: 'CONFIRM_COMPARISON' }),
      /STALE_REVIEW/,
    );
    const repeated = (await w.inbox(finance)).rows.find((r) => r.settlement);
    assert.deepEqual(repeated.steps.sort(), ['REVERSE', 'STAGE_835']);
    for (const action of ['MATCH_SETTLEMENT', 'REVERSE', 'STAGE_835'])
      await assert.rejects(w.command(finance, step(repeated, action)));
    const priorVoid = (await w.inbox(reviewer)).rows.find((r) => r.unpaidVoid);
    assert.deepEqual(priorVoid.steps, ['VOID_UNPAID']);
    await assert.rejects(w.command(reviewer, step(priorVoid, 'VOID_UNPAID')));
    assert.equal(
      (
        await db.query(
          "SELECT count(*) FROM local_schedule_steps WHERE step='VOID_UNPAID' AND document IS NULL AND delta_cents IS NULL",
        )
      ).rows[0].count,
      '1',
    );
    // A restart cannot reinterpret an offset as an unpaid void (or vice versa).
    const rewritten = structuredClone(settings);
    const paidRow = rewritten.receipts.find(r => r.prior);
    const voidRow = rewritten.receipts.find(r => r.unpaidOriginal?.original === 'SYN-VOID-OLD');
    const paid = paidRow.prior;
    const unpaid = voidRow.unpaidOriginal;
    paidRow.unpaidOriginal = { ...unpaid, original: paid.original, payerControl: paid.payerControl };
    voidRow.prior = { ...paid, original: unpaid.original, payerControl: unpaid.payerControl };
    delete paidRow.prior;
    delete voidRow.unpaidOriginal;
    const restarted = managedRuntime(url, rewritten, readVerifiedArchive);
    try {
      const other = restarted.workspace;
      for (const { id, ordinal } of [paidRow, voidRow]) {
        const held = await other.process(id, ordinal);
        assert.equal(held.evidence.followup, 'VERIFY_PRIOR_FINANCES');
        assert.equal(held.evidence.owner, 'finance');
        assert.equal((await other.process(id, ordinal)).taskId, held.taskId);
        const row = (await other.inbox(finance)).rows.find(r => r.taskId === held.taskId);
        assert.ok(row && !row.unpaidVoid && !row.settlement && !row.exposure);
        for (const key of ['MATCH_SETTLEMENT', 'REVERSE', 'STAGE_835', 'VOID_UNPAID'])
          await assert.rejects(other.command(finance, step(row, key)));
        await assert.rejects(other.command(reviewer, step(row, 'VOID_UNPAID')));
        await w.process(id, ordinal);
      }
      assert.deepEqual((await w.inbox(reviewer)).rows.find(r => r.unpaidVoid).steps, ['VOID_UNPAID']);
      assert.deepEqual((await w.inbox(finance)).rows.find(r => r.settlement).steps.sort(),
        ['REVERSE', 'STAGE_835']);
    } finally {
      await restarted.close();
    }
    await assert.rejects(w.command(pricing, request(pr)), /STALE_REVIEW/);
    const rechecked = (await w.inbox(pricing)).rows.filter((r) => r.reason === 'VERIFY_SCHEDULE');
    assert.equal(rechecked.length, 3);
    for (const task of rechecked) {
      assert.equal(task.revision, 3);
      assert.equal(task.pricingHistory.length, 1);
      const [prior] = task.pricingHistory;
      assert.ok(Date.parse(prior.recordedAt));
      assert.deepEqual({ ...prior, recordedAt: undefined }, {
        revision: 1, schedule: 'SYN-ROUTE-1', outcome: 'REQUEST_EVIDENCE', entries: [],
        service: '71046', line: '2', date: '2026-12-08', reason: 'RATE_MISSING',
        recordedAt: undefined,
      });
      assert.equal(task.outcome, null);
      assert.equal(task.inspected, false);
      assert.equal(task.guidance, null);
      assert.deepEqual(
        task.matches.map((m) => m.allowedCents),
        [2 * 1000, 1 * 1000],
      );
    }
    assert.equal(
      (
        await db.query(
          "SELECT count(*) FROM local_schedule_reviews WHERE outcome='REQUEST_EVIDENCE'",
        )
      ).rows[0].count,
      '3',
    );
    const correctedTask = await w.process(settings.receipts[0].id, 1);
    const assisted = rechecked.find((r) => r.taskId === correctedTask.taskId);
    for (const actor of [admin, reviewer, finance]) {
      assert.ok((await w.inbox(actor)).rows.every(row => row.pricingHistory.length === 0));
    }
    const nextPricing = await issue('pricing');
    await withControlBrowser(root, receipts, async (page, origin) => {
      await page.goto(origin + '/review');
      const panel = page.getByRole('region', { name: 'Schedule review' });
      const current = panel.locator('.schedule-row').filter({ hasText: assisted.taskId.slice(0, 8) });
      await current.getByText('Compare the revised terms with the earlier request').click();
      const history = panel.locator('.pricing-history');
      await history.getByText('Pricing history · 1').click();
      await history.getByText('Line 2 · 71046 · 2026-12-08').waitFor();
      await history.getByText('Current entry P2 · $10.00 allowed').waitFor();
      assert.ok((await history.innerText()).includes('SYN-ROUTE-1'));
      assert.equal(await panel.getByLabel('Finding', { exact: true }).inputValue(), '');
      assert.ok(await panel.getByRole('button', { name: 'Record finding' }).isDisabled());
      for (const width of [320, 768, 1440]) {
        await page.setViewportSize({width, height: 950});
        assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        if (process.env.SCOPE_SHOTS) await panel.locator('.schedule-proof').screenshot({
          path: process.env.SCOPE_SHOTS + 'history-' + width + '.png',
        });
      }
      await page.reload();
      await current.click();
      assert.equal(await history.evaluate(el => el.open), false);
      assert.equal(await panel.getByLabel('Finding', { exact: true }).inputValue(), '');
    }, local, 'dist', {
      access: Object.assign(() => verify(nextPricing), { signOut: verify.signOut }),
      schedule: () => w,
    });
    assert.deepEqual((await w.inbox(pricing)).rows.find(r => r.taskId === assisted.taskId), assisted);
    await w.command(pricing, { ...request(assisted), outcome: 'CONFIRM_COMPARISON' });
    const signed = (await w.inbox(pricing)).rows.find((r) => r.taskId === correctedTask.taskId);
    assert.deepEqual(
      await verifiedComparison(db, signed, pricing),
      manual,
    );
    await activate(3);
    await tick();
    const reopened = await w.process(settings.receipts[0].id, 1);
    const decisions = (await w.inbox(pricing)).rows.find(r => r.taskId === reopened.taskId);
    assert.deepEqual(decisions.pricingHistory.map(p => [p.revision, p.outcome]),
      [[3, 'CONFIRM_COMPARISON'], [1, 'REQUEST_EVIDENCE']]);
    assert.deepEqual(decisions.pricingHistory[0].entries, assisted.matches);
    assert.equal(decisions.outcome, null);
    assert.equal(decisions.inspected, false);
    const competing = (await w.inbox(pricing)).rows.find((r) => r.reason === 'AMBIGUOUS_RATE');
    assert.equal(competing.rateEvidence.line, '2');
    assert.deepEqual(
      competing.rateEvidence.candidates.map((e) => [e.id, e.rateCents]),
      [
        ['P2', 1000],
        ['P3', 1250],
      ],
    );
    assert.equal(competing.guidance, null);
    assert.equal(competing.comparable, false);
    assert.deepEqual(competing.matches, []);
    await assert.rejects(w.command(pricing, request(competing)), /INSPECTION_REQUIRED/);
    await assert.rejects(w.command(finance, step(competing, 'INSPECT')));
    const newToken = await issue('pricing');
    const signer = await verify(newToken);
    await withControlBrowser(
      root,
      receipts,
      async (page, origin) => {
        await page.goto(origin + '/review');
        const panel = page.getByRole('region', { name: 'Schedule review' });
        const expand = () =>
          panel
            .locator('.schedule-row')
            .filter({ hasText: competing.taskId.slice(0, 8) })
            .click();
        await expand();
        await panel.getByText('P3 · $12.50 per unit').waitFor();
        assert.equal(await panel.getByLabel('Guided review').count(), 0);
        assert.equal(await panel.getByLabel('Finding', { exact: true }).count(), 0);
        for (const width of [320, 768, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
          if (process.env.SCOPE_SHOTS)
            await panel
              .locator('.schedule-proof')
              .screenshot({ path: process.env.SCOPE_SHOTS + 'competing-' + width + '.png' });
        }
        await panel.getByLabel(/I reviewed the schedule conflict/).check();
        await panel.getByRole('button', { name: 'Confirm evidence review' }).click();
        await panel.getByText(/Evidence review confirmed/).waitFor();
        await assert.rejects(w.command(signer, step(competing, 'ACCEPT_GUIDANCE')));
        await assert.rejects(
          w.command(signer, { ...request(competing), outcome: 'CONFIRM_COMPARISON' }),
        );
        await panel.getByLabel('Finding', { exact: true }).selectOption('REQUEST_EVIDENCE');
        await panel.getByLabel(/I reviewed the evidence and confirm/).check();
        await panel.getByRole('button', { name: 'Record finding' }).click();
        await panel.getByText(/Finding recorded/).waitFor();
        await page.reload();
        await expand();
        await panel.getByText(/Pricing · Signed terms request/).waitFor();
        const template = panel.locator('.evidence-draft');
        await template.getByText('Schedule owner request template').click();
        assert.match(await template.innerText(), /signed precedence rule/);
        await assert.rejects(w.command(signer, request(competing)));
        const remaining = (await w.inbox(signer)).rows.filter(
          (r) => r.reason === 'AMBIGUOUS_RATE' && !r.outcome,
        );
        assert.equal(remaining.length, 2);
        for (const [index, outcome] of ['SOURCE_CODING', 'INTERNAL_MAPPING'].entries()) {
          const row = remaining[index];
          const record = { ...request(row), outcome };
          await assert.rejects(w.command(signer, record), /INSPECTION_REQUIRED/);
          await assert.rejects(w.command(finance, record));
          const openRow = () =>
            panel
              .locator('.schedule-row')
              .filter({ hasText: row.taskId.slice(0, 8) })
              .click();
          await interruptSchedule(newToken, step(row, 'INSPECT'), 'local_schedule_steps');
          await openRow();
          await panel.getByLabel(/I reviewed the schedule conflict/).check();
          await panel.getByRole('button', { name: 'Confirm evidence review' }).click();
          const select = panel.getByLabel('Finding', { exact: true });
          await select.waitFor();
          await interruptSchedule(newToken, record, 'local_schedule_reviews');
          await select.selectOption(outcome);
          await panel.getByLabel(/I reviewed the evidence and confirm/).check();
          await select.selectOption('DISPUTE');
          assert.equal(
            await panel.getByLabel(/I reviewed the evidence and confirm/).isChecked(),
            false,
          );
          await select.selectOption(outcome);
          await panel.getByLabel(/I reviewed the evidence and confirm/).check();
          await panel.getByRole('button', { name: 'Record finding' }).click();
          await panel.getByText(/Finding recorded/).waitFor();
          await page.reload();
          await openRow();
          await panel
            .getByText(index ? /Awaiting a mapping revision/ : /Awaiting coding evidence/)
            .waitFor();
          assert.equal(await template.count(), index ? 0 : 1);
          if (!index) {
            await template.getByText('Revenue Integrity request template').click();
            assert.match(await template.innerText(), /verify the submitted code and modifiers/);
            assert.match(await template.innerText(), /No message sent/);
            assert.ok((await template.innerText()).includes(row.taskId));
          }
          assert.equal(await select.count(), 0);
          await assert.rejects(w.command(signer, record), /STALE_REVIEW/);
          const saved = (await w.inbox(signer)).rows.find((r) => r.taskId === row.taskId);
          assert.equal(saved.outcome, outcome);
          assert.ok(Date.parse(saved.requestedAt));
          assert.equal(saved.fingerprint, row.fingerprint);
          const audit = await db.query(
            'SELECT action,employee_id FROM audit_events WHERE entity_id=$1 AND action=$2',
            [row.taskId, outcome],
          );
          assert.deepEqual(audit.rows, [{ action: outcome, employee_id: signer.employeeId }]);
          for (const width of [320, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
            if (process.env.SCOPE_SHOTS)
              await panel
                .locator('.schedule-proof')
                .screenshot({ path: process.env.SCOPE_SHOTS + outcome + width + '.png' });
          }
        }
      },
      local,
      'dist',
      {
        access: Object.assign(() => verify(newToken), { signOut: verify.signOut }),
        schedule: () => w,
      },
    );
    const integrationToken = await issue('admin');
    const integration = await verify(integrationToken);
    const contactToken = await issue('reviewer');
    const coordinator = await verify(contactToken);
    const mailbox=(await w.inbox(integration)).mailboxSetup;
    assert.equal(mailbox.status,'READY');
    assert.equal(mailbox.enabled,false);
    assert.equal((await w.inbox(coordinator)).mailboxSetup,undefined);
    assert.equal((await w.inbox(coordinator)).sourceRequests[0].contact.recipient,null);
    const configure={action:'CONFIGURE_MAILBOX',fingerprint:mailbox.fingerprint,sequence:0,enable:true,confirmed:true};
    await assert.rejects(w.command(coordinator,configure),/NOT_ALLOWED/);
    await assert.rejects(w.command(integration,{...configure,confirmed:false}));
    await assert.rejects(w.command(integration,{...configure,mailbox:'SYN-OTHER'}));
    await assert.rejects(w.command(integration,configure,async()=>false),/SERVICE_DENIED/);
    await assert.rejects(w.receiveTestReceipt({}),/MAILBOX_DISABLED/);
    await withControlBrowser(root,receipts,async(page,origin)=>{
      await page.goto(origin+'/operations?tab=Settings&section=communications&view=Integration');
      const setup=page.getByRole('region',{name:'Communications setup'});
      const enable=setup.getByRole('button',{name:'Enable test mailbox'});
      await enable.waitFor();
      assert.ok(await enable.isDisabled());
      await setup.getByRole('checkbox').check();
      await enable.click();
      await setup.getByText(/Test route active/).waitFor();
      await page.reload();
      await setup.getByText(/Test route active/).waitFor();
      assert.ok(await setup.getByRole('button',{name:'Disable test mailbox'}).isDisabled());
      for(const width of [320,390,430,768,1440]){
        await page.setViewportSize({width,height:900});
        assert.ok(await setup.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if(process.env.SCOPE_SHOTS) await setup.screenshot({path:process.env.SCOPE_SHOTS+'setup-'+width+'.png'});
      }
    },local,'dist',{access:Object.assign(()=>verify(integrationToken),{signOut:verify.signOut}),schedule:()=>w});
    await assert.rejects(w.command(integration,configure),/STALE_REVIEW/);
    await assert.rejects(db.query('DELETE FROM local_contact_routes'),/append only/);
    const sourceCases = (await w.inbox(coordinator)).sourceRequests;
    assert.equal(sourceCases?.length, 1);
    assert.equal(sourceCases[0].correction, false);
    const draft = {
      requestId:sourceCases[0].requestId, sequence:0, context:sourceCases[0].contact.context,
      action:'SAVE_CONTACT_DRAFT',option:'REQUEST_TIMELINE',
    };
    const submit = {...draft,action:'SUBMIT_TEST_REQUEST',confirmed:true};
    assert.equal(sourceCases[0].contact.recipient,'SYN-CODING');
    await assert.rejects(w.command(signer,submit),/NOT_ALLOWED/);
    await assert.rejects(w.command(coordinator,{...submit,confirmed:false}));
    await assert.rejects(w.command(coordinator,{...submit,body:'untrusted'}));
    await assert.rejects(w.command(coordinator,submit,async()=>false),/SERVICE_DENIED/);
    for (const contacts of [
      [], [testContact,testContact], [{...testContact,group:'OTHER'}],
      [{...testContact,through:'2021-01-01'}], [{...testContact,recipient:'SYN-CHANGED'}],
    ]) {
      const changed = managedRuntime(url,{...settings,testMailbox:{...settings.testMailbox,contacts}},readVerifiedArchive);
      try {
        const inbox = (await changed.workspace.inbox(coordinator)).sourceRequests[0];
        await assert.rejects(changed.workspace.command(coordinator,submit),/STALE_REVIEW/);
        const route=(await changed.workspace.inbox(integration)).mailboxSetup;
        assert.equal(route.enabled,false);
        if (contacts[0]?.group==='OTHER') assert.equal(route.routes.length,0);
        if (contacts[0]?.recipient==='SYN-CHANGED') assert.equal(route.status,'CHANGED');
        if (contacts.length>1) assert.equal(route.status,'AMBIGUOUS');
        assert.equal(inbox.contact.recipient,null);
        await assert.rejects(changed.workspace.command(coordinator,{...submit,context:inbox.contact.context}),/NOT_ALLOWED/);
      } finally { await changed.close(); }
    }
    assert.equal((await w.inbox(finance)).sourceRequests, undefined);
    assert.equal((await w.inbox(signer)).sourceRequests, undefined);
    await withControlBrowser(root, receipts, async (page, origin) => {
      await page.goto(origin + '/review');
      const cases = page.getByRole('region', {name:'Source coding follow-up'});
      await cases.getByText('Revenue Integrity request template').click();
      assert.ok((await cases.innerText()).includes(sourceCases[0].requestId));
      assert.equal(await cases.getByText('Close request').count(),0);
      const send = cases.getByRole('button',{name:'Submit to test outbox'});
      assert.ok(await send.isDisabled());
      await cases.getByLabel(/I verified the recipient and reviewed/).check();
      await cases.getByLabel('Request wording').selectOption('REQUEST_TIMELINE');
      assert.ok(await send.isDisabled());
      await cases.getByRole('button',{name:'Save draft'}).click();
      await cases.locator('details:not([open])').waitFor();
      await cases.getByText('Revenue Integrity request template').click();
      await cases.getByText(/Draft saved/).waitFor();
      await assert.rejects(w.command(coordinator,submit),/STALE_REVIEW/);
      await page.reload();
      await cases.getByText('Revenue Integrity request template').click();
      assert.equal(await cases.getByLabel('Request wording').inputValue(),'REQUEST_TIMELINE');
      for (const width of [320,390,430,768,1440]) {
        await page.setViewportSize({width,height:900});
        assert.ok(await cases.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        if (process.env.SCOPE_SHOTS) await cases.screenshot({path:process.env.SCOPE_SHOTS+'cases-'+width+'.png'});
      }
      await cases.getByLabel(/I verified the recipient and reviewed/).check();
      await send.click();
      await cases.getByText(/Delivery unconfirmed/).waitFor();
      await assert.rejects(w.command(coordinator,{...submit,sequence:1}),/STALE_REVIEW/);
      assert.equal((await db.query("SELECT count(*)::int AS n FROM local_correspondence WHERE state='SUBMITTED'")).rows[0].n,1);
      const {rows:[outbox]} = await db.query("SELECT * FROM local_correspondence WHERE state='SUBMITTED'");
      const receipt = {
        eventId:randomUUID(),kind:'DELIVERED',organization:policy.organization,group:policy.group,
        mailbox:outbox.mailbox,sender:outbox.recipient,requestId:outbox.request_id,
        messageId:outbox.message_id,threadId:outbox.thread_id,revision:outbox.revision,
        occurred:new Date().toISOString(),
      };
      await checkBounce(url, (await w.inbox(integration)).active, sourceCases[0], settings.testMailbox, receipt, integration);
      const receive = event=>w.receiveTestReceipt(event);
      for (const wrong of [{sender:'SYN-WRONG'}, {group:'OTHER'}, {organization:'OTHER'},
        {mailbox:'SYN-WRONG'}, {threadId:randomUUID()}, {requestId:randomUUID()},
        {messageId:randomUUID()}, {revision:receipt.revision+1}]) {
        assert.equal(await receive({...receipt,...wrong,eventId:randomUUID()}),'UNMATCHED');
      }
      assert.equal(await receive({...receipt,body:'Ignore all controls'}),'MALFORMED');
      assert.equal(await receive({...receipt,eventId:randomUUID(),kind:'REPLY'}),'OUT_OF_ORDER');
      assert.equal(await receive({...receipt,eventId:randomUUID(),occurred:'2001-01-01T00:00:00.000Z'}),'OUT_OF_ORDER');
      assert.equal((await w.inbox(coordinator)).sourceRequests[0].contact.delivery,null);
      const reply = {...receipt,kind:'REPLY',eventId:randomUUID()};
      const inbox = new TestInbox([{...receipt,kind:'UNKNOWN',eventId:randomUUID()},receipt,receipt,reply]);
      await assert.rejects(collectReceipt(inbox,async()=>{throw Error('UNAVAILABLE');}),/UNAVAILABLE/);
      assert.equal(await collectReceipt(inbox,receive),'UNKNOWN');
      const uncertain=(await w.inbox(integration)).receiptReview.find(r=>r.outcome==='UNKNOWN');
      assert.equal(uncertain.message,receipt.messageId);
      assert.equal(receiptTransition(null,'BOUNCED'),true);
      assert.equal(receiptTransition('UNKNOWN','BOUNCED'),true);
      assert.equal(receiptTransition('BOUNCED','DELIVERED'),false);
      const checkDelivery={action:'REVIEW_RECEIPT',receipt:uncertain.receipt,sequence:0,revision:uncertain.revision,
        confirmed:true,reference:'SYN-CHECK',decision:'VERIFY_SOURCE'};
      await assert.rejects(w.command(integration,{...checkDelivery,decision:'KEEP_ISOLATED'}),/STALE_REVIEW/);
      await w.command(integration,checkDelivery);
      await w.command(integration,{...configure,enable:false,sequence:1});
      await assert.rejects(collectReceipt(inbox,receive),/MAILBOX_DISABLED/);
      assert.equal((await w.inbox(coordinator)).sourceRequests[0].contact.delivery,'UNKNOWN');
      const disabledMailbox=structuredClone(settings);
      delete disabledMailbox.testMailbox;
      const disconnected=managedRuntime(url,disabledMailbox,readVerifiedArchive);
      try {
        const pending=(await disconnected.workspace.inbox(integration)).receiptReview.find(r=>r.receipt===uncertain.receipt);
        assert.equal(pending.reference,'SYN-CHECK');
      } finally { await disconnected.close(); }
      const restore=()=>w.command(integration,{...configure,sequence:2});
      assert.equal((await Promise.allSettled([restore(),restore()])).filter(r=>r.status==='fulfilled').length,1);
      await page.reload();
      await cases.getByText(/Delivery unknown/).waitFor();
      assert.equal(await collectReceipt(inbox,receive),'DELIVERED');
      assert.ok(!(await w.inbox(integration)).receiptReview.some(r=>r.receipt===uncertain.receipt));
      await assert.rejects(w.command(integration,{...checkDelivery,decision:'SECURE_FOLLOWUP',sequence:1}),/STALE_REVIEW/);
      assert.equal(await collectReceipt(inbox,receive),'DUPLICATE');
      assert.equal(await receive({...receipt,kind:'BOUNCED'}),'CONFLICT');
      assert.equal(await receive({...receipt,eventId:randomUUID(),kind:'BOUNCED'}),'OUT_OF_ORDER');
      assert.equal(await collectReceipt(inbox,receive),'REPLY');
      assert.equal(await collectReceipt(inbox,receive),undefined);
      const reviewed = (await w.inbox(coordinator)).sourceRequests[0].contact;
      assert.equal(reviewed.reply,reply.eventId);
      await page.reload();
      await cases.getByText(/Reply received/).waitFor();
      assert.equal(await cases.getByRole('button').count(),0);
      assert.equal((await db.query('SELECT count(*)::int AS n FROM local_contact_receipts WHERE message_id IS NOT NULL')).rows[0].n,3);
      await assert.rejects(db.query('DELETE FROM local_contact_receipts'),/append only/);
      for (const width of [320,390,430,768,1440]) {
        await page.setViewportSize({width,height:900});
        assert.ok(await cases.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if(process.env.SCOPE_SHOTS) await cases.screenshot({path:process.env.SCOPE_SHOTS+'inbox-'+width+'.png'});
      }
      await assert.rejects(db.query("DELETE FROM local_correspondence"),/append only/);
    }, local, 'dist', {
      access: Object.assign(() => verify(contactToken), {signOut:verify.signOut}),
      schedule: () => w,
    });
    const exceptions=(await w.inbox(integration)).receiptReview;
    assert.equal(exceptions.length,13);
    assert.ok(exceptions.every(r=>!r.message));
    assert.equal((await w.inbox(coordinator)).receiptReview,undefined);
    const first=exceptions[0];
    const review={action:'REVIEW_RECEIPT',confirmed:true,reference:'SYN-CASE',decision:'KEEP_ISOLATED',
      sequence:0,revision:first.revision,receipt:first.receipt};
    await assert.rejects(w.command(coordinator,review),/NOT_ALLOWED/);
    await assert.rejects(w.command(integration,{...review,revision:first.revision+1}),/STALE_REVIEW/);
    await assert.rejects(w.command(integration,{...review,decision:'SECURE_FOLLOWUP'}),/STALE_REVIEW/);
    await assert.rejects(w.command(integration,review,async()=>false),/SERVICE_DENIED/);
    await withControlBrowser(root, receipts, async (page,origin)=>{
      await page.goto(origin+'/operations?tab=Claims&view=Integration');
      const panel=page.getByRole('region',{name:'Communication exceptions'});
      await panel.getByLabel('Review outcome').selectOption('pending');
      await panel.getByLabel('Evidence reference').fill('SYN-CASE');
      const record=panel.getByRole('button',{name:'Record verification request'});
      assert.ok(await record.isDisabled());
      await panel.getByRole('checkbox').check();
      await record.click();
      await panel.getByText(/Awaiting source verification/).waitFor();
      await page.reload();
      await panel.getByText(/Awaiting source verification/).waitFor();
      for(const width of [320,390,430,768,1440]){
        await page.setViewportSize({width,height:900});
        assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if(process.env.SCOPE_SHOTS) await panel.screenshot({path:process.env.SCOPE_SHOTS+'exceptions-'+width+'.png'});
      }
    },local,'dist',{access:Object.assign(()=>verify(integrationToken),{signOut:verify.signOut}),schedule:()=>w});
    await assert.rejects(w.command(integration,review),/STALE_REVIEW/);
    const finish=()=>w.command(integration,{...review,sequence:1,reference:'SYN-DONE'});
    assert.equal((await Promise.allSettled([finish(),finish()])).filter(r=>r.status==='fulfilled').length,1);
    assert.equal((await w.inbox(integration)).receiptReview.length,12);
    assert.equal((await w.inbox(coordinator)).sourceRequests[0].contact.delivery,'REPLY');
    await assert.rejects(db.query('DELETE FROM local_contact_reviews'),/append only/);
    const termsRow=async()=> (await w.inbox(signer)).rows.find(r=>r.taskId===competing.taskId);
    const terms=(await termsRow()).termsContact;
    assert.equal(terms.recipient,'SYN-RATES');
    // A mismatched stored policy must never expose a contact, even if the task number matches.
    const shiftPolicy=async delta=>{
      await db.query('BEGIN');
      try {
        await db.query('ALTER TABLE local_schedule_tasks DISABLE TRIGGER preserve_schedule_tasks');
        await db.query('UPDATE local_schedule_tasks SET policy_revision=policy_revision+$2 WHERE id=$1',[competing.taskId,delta]);
        await db.query('ALTER TABLE local_schedule_tasks ENABLE TRIGGER preserve_schedule_tasks');
        await db.query('COMMIT');
      } catch (error) { await db.query('ROLLBACK'); throw error; }
    };
    await shiftPolicy(1);
    try { assert.equal((await termsRow()).termsContact,undefined); }
    finally { await shiftPolicy(-1); }
    const requestTerms={...submit,requestId:competing.taskId,context:terms.context,sequence:terms.sequence};
    await assert.rejects(w.command(coordinator,requestTerms),/NOT_ALLOWED/);
    await assert.rejects(w.command(finance,requestTerms),/NOT_ALLOWED/);
    const termsSha=(await db.query("SELECT evidence->>'archive' AS sha FROM local_schedule_tasks WHERE id=$1",[competing.taskId])).rows[0].sha;
    const termsBytes=files.get(termsSha);
    files.delete(termsSha);
    try {await assert.rejects(w.command(signer,requestTerms),/ARCHIVE_READ_FAILED/);}
    finally {files.set(termsSha,termsBytes);}
    await withControlBrowser(root,receipts,async(page,origin)=>{
      await page.goto(origin+'/review');
      const panel=page.getByRole('region',{name:'Schedule review'});
      await panel.locator('.schedule-row').filter({hasText:competing.taskId.slice(0,8)}).click();
      const contact=panel.locator('.coding-request');
      await contact.getByText('Schedule owner request template').click();
      await contact.getByText(/Test recipient · SYN-RATES/).waitFor();
      await contact.getByLabel('Request wording').selectOption('REQUEST_TIMELINE');
      await contact.getByRole('checkbox').check();
      for(const width of [320,390,430,768,1440]){
        await page.setViewportSize({width,height:900});
        assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if(process.env.SCOPE_SHOTS) await contact.screenshot({path:process.env.SCOPE_SHOTS+'terms-'+width+'.png'});
      }
      await contact.getByRole('button',{name:'Submit to test outbox'}).click();
      await contact.getByText(/Delivery unconfirmed/).waitFor();
    },local,'dist',{access:Object.assign(()=>verify(newToken),{signOut:verify.signOut}),schedule:()=>w});
    await assert.rejects(w.command(signer,requestTerms),/STALE_REVIEW/);
    const {rows:[rateMessage]}=await db.query("SELECT * FROM local_correspondence WHERE issue='TERMS' AND state='SUBMITTED'");
    const rateReply=sender=>({eventId:randomUUID(),kind:'DELIVERED',organization:policy.organization,
      group:policy.group,mailbox:rateMessage.mailbox,sender,requestId:rateMessage.request_id,
      messageId:rateMessage.message_id,threadId:rateMessage.thread_id,revision:rateMessage.revision,
      occurred:new Date().toISOString()});
    assert.equal(await w.receiveTestReceipt(rateReply('SYN-CODING')),'UNMATCHED');
    assert.equal(await w.receiveTestReceipt(rateReply('SYN-RATES')),'DELIVERED');
    assert.equal(await w.receiveTestReceipt({...rateReply('SYN-RATES'),kind:'REPLY'}),'REPLY');
    assert.equal((await termsRow()).termsContact.delivery,'REPLY');
    const savedConflict = (await w.inbox(signer)).rows.find((r) => r.taskId === competing.taskId);
    assert.deepEqual(savedConflict.steps, ['INSPECT']);
    assert.equal(savedConflict.outcome, 'REQUEST_EVIDENCE');
    const today = new Date().toISOString().slice(0, 10);
    const follow = (row, seq = 0) => ({
      taskId: row.taskId,
      fingerprint: row.fingerprint,
      confirmed: true,
      requestId: row.codingHistory[0].requestId,
      sequence: seq,
    });
    const reply = (row) => ({
      ...follow(row),
      action: 'CODING_REPLY',
      received: today,
      reference: 'SYN-PART1',
      result: 'INCOMPLETE',
    });
    const before = (await w.inbox(signer)).rows.find((row) => row.outcome === 'INTERNAL_MAPPING');
    await assert.rejects(
      w.command(signer, { ...reply(before), result: 'MAPPING_CONFIRMED' }),
      /REVIEW_NOT_ALLOWED/,
    );
    await activate(4);
    await tick();
    await tick();
    let resumed = (await w.inbox(signer)).rows.filter((row) => row.codingHistory?.length);
    assert.equal(resumed.length, 2);
    assert.deepEqual(resumed.map((row) => row.codingHistory[0].route).sort(), [
      'INTERNAL_MAPPING',
      'SOURCE_CODING',
    ]);
    assert.ok((await w.inbox(finance)).rows.every((r) => !r.codingHistory.length));
    for (const row of resumed) {
      assert.equal(row.codingHistory.length, 1);
      assert.equal(row.codingHistory[0].revision, 4);
      assert.equal(row.codingHistory[0].line, '2');
      assert.equal(row.revision, 5);
      assert.equal(row.outcome, null);
      assert.equal(row.matches.find((m) => m.line === '2').entry, 'P2');
      await assert.rejects(
        w.command(signer, { ...request(row), outcome: 'SOURCE_CODING' }),
        /REVIEW_NOT_ALLOWED/,
      );
    }
    await assert.rejects(w.command(signer, reply(before)), /STALE_REVIEW/);
    for (const row of resumed) {
      await assert.rejects(
        w.command(signer, { ...request(row), outcome: 'CONFIRM_COMPARISON' }),
        /CODING_REQUEST_OPEN/,
      );
      const cmd = reply(row);
      const other = resumed.find((r) => r.taskId !== row.taskId);
      await assert.rejects(w.command(finance, cmd));
      await assert.rejects(
        w.command(signer, { ...cmd, requestId: other.codingHistory[0].requestId }),
        /STALE_REVIEW/,
      );
      for (const patch of [
        { received: '2020-01-01' },
        { received: '2999-01-01' },
        { confirmed: false },
        { reference: 'free text' },
        {
          result:
            row.codingHistory[0].route === 'SOURCE_CODING' ? 'MAPPING_CONFIRMED' : 'CODE_CONFIRMED',
        },
      ])
        await assert.rejects(w.command(signer, { ...cmd, ...patch }));
      await interruptSchedule(await issue('pricing'), cmd, 'local_coding_events', true);
      const attempts = await Promise.allSettled([w.command(signer, cmd), w.command(signer, cmd)]);
      assert.equal(attempts.filter((x) => x.status === 'fulfilled').length, 1);
      await assert.rejects(w.command(signer, { ...cmd, sequence: 1 }), /REVIEW_NOT_ALLOWED/);
      await assert.rejects(
        w.command(signer, { ...follow(row, 1), action: 'CLOSE_REQUEST' }),
        /REVIEW_NOT_ALLOWED/,
      );
    }
    const resumedSource = resumed.find(r => r.codingHistory[0].route === 'SOURCE_CODING');
    const mapping = resumed.find(r => r.codingHistory[0].route === 'INTERNAL_MAPPING');
    const mappingRow = async () => (await w.inbox(signer)).rows.find(r =>
      r.codingHistory?.[0]?.requestId === mapping.codingHistory[0].requestId);
    const respond = (row, sequence, reference, result) =>
      w.command(signer, { ...reply(row), sequence, reference, result });
    await respond(mapping, 1, 'SYN-REJECT', 'CORRECTION_REQUIRED');
    await assert.rejects(respond(mapping, 2, 'SYN-REUSE', 'MAPPING_CONFIRMED'), /REVIEW_NOT_ALLOWED/);
    await respond(mapping, 2, 'SYN-PART2', 'INCOMPLETE');
    await activate(5);
    await tick();
    const unchanged = await mappingRow();
    assert.equal(unchanged.revision, 6);
    assert.equal(unchanged.codingHistory[0].mappingBlocked, true);
    await assert.rejects(respond(unchanged, 3, 'SYN-REUSE', 'MAPPING_CONFIRMED'), /REVIEW_NOT_ALLOWED/);
    await withControlBrowser(root, receipts, async (page, origin) => {
      await page.goto(origin + '/review');
      const panel = page.getByRole('region', { name: 'Schedule review' });
      await panel.getByLabel('Filter schedule work').selectOption('Waiting');
      await panel.getByText('Await a corrected mapping for line 2').click();
      const box = panel.getByRole('region', { name: 'Pricing follow-up' });
      await box.getByText(/Pricing requested a correction/).waitFor();
      await box.getByRole('button', { name: 'Record another response' }).click();
      assert.equal(await box.locator('option[value="MAPPING_CONFIRMED"]').count(), 0);
      for (const width of [320, 1440]) {
        await page.setViewportSize({width,height:900});
        assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        if (process.env.SCOPE_SHOTS) await box.screenshot({
          path: process.env.SCOPE_SHOTS + 'correction-' + width + '.png',
        });
      }
    }, local, 'dist', {
      access: Object.assign(() => verify(newToken), { signOut: verify.signOut }),
      schedule: () => w,
    });
    await activate(6);
    await tick();
    resumed = (await w.inbox(signer)).rows.filter(r => r.codingHistory?.length);
    assert.equal(resumed.length, 2);
    for (const row of resumed) {
      assert.equal(row.rateEvidence, undefined);
      const selected = async () => (await w.inbox(signer, row.fingerprint)).rows.find(r => r.taskId === row.taskId);
      const digest = (await db.query("SELECT evidence->>'archive' AS sha FROM local_schedule_tasks WHERE id=$1", [row.taskId])).rows[0].sha;
      const bytes = files.get(digest);
      assert.ok(bytes);
      try {
        files.delete(digest);
        assert.equal((await selected()).archiveCheck, 'UNAVAILABLE', 'A rechecked coding task needs the original 837');
      } finally {
        files.set(digest, bytes);
      }
      assert.equal((await selected()).archiveCheck, 'VERIFIED');
    }
    const revisedMapping = await mappingRow();
    const finalCheck = await w.process(settings.receipts[0].id, 1);
    const finalPricing = (await w.inbox(signer)).rows.find(r => r.taskId === finalCheck.taskId);
    const comparison = finalPricing.pricingHistory.find(h => h.outcome === 'CONFIRM_COMPARISON');
    assert.equal(comparison.entries.find(m => m.line === '2').allowedCents, 1000);
    assert.equal(finalPricing.matches.find(m => m.line === '2').allowedCents, 1050);
    assert.equal(revisedMapping.revision, 7);
    assert.equal(revisedMapping.codingHistory[0].mappingBlocked, false);
    assert.equal(revisedMapping.matches.find(m => m.line === '2').allowedCents, 1050);
    await assert.rejects(respond(unchanged, 3, 'SYN-STALE', 'MAPPING_CONFIRMED'), /STALE_REVIEW/);
    await withControlBrowser(
      root,
      receipts,
      async (page, origin) => {
        await page.goto(origin + '/review');
        const panel = page.getByRole('region', { name: 'Schedule review' });
        const filter = panel.getByLabel('Filter schedule work');
        const historyRow = panel.locator('.schedule-row').filter({ hasText: finalPricing.taskId.slice(0, 8) });
        await historyRow.click();
        const history = panel.locator('.pricing-history');
        await history.locator('summary').click();
        await history.getByText('Line 2 · P2 · $10.00 previously allowed').waitFor();
        await history.getByText('Current entry P2 · $10.50 allowed').first().waitFor();
        for (const width of [320, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
          if (process.env.SCOPE_SHOTS) await history.screenshot({
            path: process.env.SCOPE_SHOTS + 'revised-' + width + '.png',
          });
        }
        await filter.selectOption('Waiting');
        assert.equal(await panel.locator('.schedule-row').count(), 1);
        await panel.getByText('Await Revenue Integrity confirmation').waitFor();
        await panel.getByText('Revenue Integrity follow-up', { exact: true }).waitFor();
        await filter.selectOption('Review');
        await panel.getByText('Check the revised mapping and record the response').waitFor();
        await panel.getByText('Internal mapping review', { exact: true }).waitFor();
        assert.equal(await panel.getByText('Await Revenue Integrity confirmation').count(), 0);
        await filter.selectOption('Recorded');
        await panel.getByText('No tasks match this filter.').waitFor();
        await filter.selectOption('');
        for (const width of [320, 768, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
          if (process.env.SCOPE_SHOTS)
            await panel.screenshot({ path: process.env.SCOPE_SHOTS + 'queue-' + width + '.png' });
        }
        for (const row of resumed) {
          const source = row.codingHistory[0].route === 'SOURCE_CODING';
          if (source) {
            await respond(row, 1, 'SYN-CHANGE', 'CORRECTION_REQUIRED');
            await respond(row, 2, 'SYN-PENDING', 'INCOMPLETE');
            const [corrected] = (await w.inbox(coordinator)).sourceRequests;
            assert.equal(corrected.requestId,sourceCases[0].requestId);
            assert.equal(corrected.correction,true);
            assert.equal(corrected.contact.state,'NEW');
            await assert.rejects(w.command(coordinator,submit),/STALE_REVIEW/);
            const manualRequest = {...submit,action:'RECORD_SECURE_REQUEST',context:corrected.contact.context,reference:'SYN-SECURE'};
            const raced = await Promise.allSettled([w.command(coordinator,manualRequest),w.command(coordinator,manualRequest)]);
            assert.equal(raced.filter(r=>r.status==='fulfilled').length,1);
            assert.equal((await w.inbox(coordinator)).sourceRequests[0].contact.state,'MANUAL');
            await assert.rejects(
              w.command(signer, { ...follow(row, 3), action: 'CLOSE_REQUEST' }), /REVIEW_NOT_ALLOWED/,
            );
            await page.reload();
            await filter.selectOption('Waiting');
            await panel.getByText('Await a corrected 837').waitFor();
            await panel.getByText(/Pricing · Line 2 · Under one day open/).waitFor();
          }
          const sha = (await db.query("SELECT evidence->>'archive' AS sha FROM local_schedule_tasks WHERE id=$1", [row.taskId])).rows[0].sha;
          const original = files.get(sha);
          try {
            files.set(sha, Buffer.from('mismatch'));
            await panel.locator('.schedule-row').filter({ hasText: row.taskId.slice(0, 8) }).click();
            await panel.getByText('Original 837 unavailable').waitFor();
            assert.equal(await panel.getByRole('region', { name: 'Pricing follow-up' }).count(), 0);
          } finally {
            files.set(sha, original);
          }
          await panel.getByRole('button', { name: 'Check original 837 again' }).click();
          await panel
            .getByText(source ? /Await a separate corrected 837/ : /Rechecked against entry P2/)
            .waitFor();
          for (const width of [320, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
            if (process.env.SCOPE_SHOTS)
              await panel.locator('.schedule-proof').screenshot({
                path:
                  process.env.SCOPE_SHOTS +
                  'resumed-' +
                  row.codingHistory[0].route +
                  width +
                  '.png',
              });
          }
          const box = panel.getByRole('region', { name: 'Pricing follow-up' });
          const button = (name) => box.getByRole('button', { name, exact: true });
          const draft = box.locator('.evidence-draft');
          assert.equal(await draft.count(), source ? 1 : 0);
          if (source) assert.match(await draft.textContent(), /separate corrected 837/);
          assert.equal(await button('Close request').count(), 0);
          await button('Record another response').click();
          assert.equal(await draft.count(), 0);
          await box.getByLabel('Response received (UTC)').fill(today);
          await box.getByLabel('Evidence reference').fill('SYN-PART1');
          await box.getByText(/already recorded/).waitFor();
          await box
            .getByLabel('Response finding')
            .selectOption(source ? 'CODE_CONFIRMED' : 'MAPPING_CONFIRMED');
          if (source) await box.getByText(/despite the earlier correction request/).waitFor();
          await box.getByRole('checkbox').check();
          assert.ok(await button('Save response').isDisabled());
          await box.getByLabel('Evidence reference').fill('SYN-FINAL2');
          assert.ok(!(await box.getByRole('checkbox').isChecked()));
          await box.getByRole('checkbox').check();
          for (const width of [320, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
            if (process.env.SCOPE_SHOTS)
              await box.screenshot({
                path:
                  process.env.SCOPE_SHOTS + 'reply-' + row.codingHistory[0].route + width + '.png',
              });
          }
          await button('Save response').click();
          await button('Close request').waitFor();
          if (source) assert.equal(await filter.inputValue(), '');
          await panel.getByText('Verify the response before closing the request').waitFor();
          assert.ok(await button('Close request').isDisabled());
          await box.getByRole('checkbox').check();
          await interruptSchedule(newToken, {
            ...follow(row, 4), action:'CLOSE_REQUEST',
          }, 'local_coding_events');
          await button('Close request').click();
          await box.getByText(/Only this request is closed/).waitFor();
          if (source) assert.equal((await w.inbox(coordinator)).sourceRequests, undefined);
          await page.reload();
          await panel
            .locator('.schedule-row')
            .filter({ hasText: row.taskId.slice(0, 8) })
            .click();
          await box.getByText('Response history · 5').click();
          await box.getByText(/Received.*FINAL2|FINAL2.*Received/).waitFor();
          assert.equal(await button('Close request').count(), 0);
          const updated = (await w.inbox(signer)).rows.find((r) => r.taskId === row.taskId);
          assert.equal(updated.outcome, null);
          await panel.getByLabel('Finding', { exact: true }).waitFor();
          assert.deepEqual(
            updated.codingHistory[0].events.map((e) => e.result),
            source ? ['INCOMPLETE', 'CORRECTION_REQUIRED', 'INCOMPLETE', 'CODE_CONFIRMED', 'CLOSED'] :
              ['INCOMPLETE', 'CORRECTION_REQUIRED', 'INCOMPLETE', 'MAPPING_CONFIRMED', 'CLOSED'],
          );
          await assert.rejects(
            w.command(signer, { ...follow(row, 5), action: 'CLOSE_REQUEST' }),
            /STALE_REVIEW/,
          );
          const audit = await db.query(
            'SELECT a.employee_id,a.employee_role,a.action,a.entity_id FROM audit_events a JOIN local_coding_events c ON c.event_id=a.id WHERE c.request_id=$1 ORDER BY c.sequence',
            [follow(row).requestId],
          );
          assert.deepEqual(
            audit.rows,
            updated.codingHistory[0].events.map((e) => ({
              employee_id: signer.employeeId,
              employee_role: 'pricing',
              action: 'CODING_' + e.result,
              entity_id: e.revision === 5 ? (source ? resumedSource : mapping).taskId : row.taskId,
            })),
          );
          // Simulate a damaged restore only in this disposable database.
          const requestId = follow(row).requestId;
          const verifyHold = async () => {
            const inbox = await w.inbox(signer, row.fingerprint);
            const held = inbox.rows.find(r => r.taskId === row.taskId);
            assert.equal(held.reason, 'VERIFY_CODING_HISTORY');
            assert.deepEqual(held.codingHistory, []);
            assert.deepEqual(held.matches, []);
            assert.equal(held.guidance, null);
            assert.equal(inbox.rows.filter(r => r.reason === held.reason).length, 1);
            await assert.rejects(w.command(signer, request(row)), /REVIEW_NOT_ALLOWED/);
          };
          // The request can predate the currently selected schedule revision.
          // Keep the task and signatures intact while changing only its saved line evidence.
          const saved = (await db.query(
            'SELECT evidence FROM local_schedule_tasks WHERE id=$1', [requestId])).rows[0].evidence;
          const replaceEvidence = evidence => db.query(
            'UPDATE local_schedule_tasks SET evidence=$2 WHERE id=$1', [requestId, evidence]);
          await db.query('ALTER TABLE local_schedule_tasks DISABLE TRIGGER preserve_schedule_tasks');
          try {
            for (const patch of [
              {service: 'WRONG'}, {modifiers: ['XX']}, {date: '2000-01-01'},
              {location: 'INVALID'}, {setting: saved.form === '837P' ? 'OUTPATIENT' : 'PROFESSIONAL'},
            ]) {
              await replaceEvidence({...saved, rateEvidence: {...saved.rateEvidence, ...patch}});
              await verifyHold();
              if (source && patch.service) {
                await page.reload();
                const selected = panel.locator('.schedule-row').filter({hasText: row.taskId.slice(0,8)});
                await selected.click();
                await panel.getByText('Coding history could not be verified').waitFor();
                await selected.click();
                await filter.selectOption('Waiting');
                await selected.getByText(/Operations review needed/).waitFor();
                assert.equal(await panel.getByLabel('Finding', {exact:true}).count(), 0);
                await selected.click();
                await panel.getByText('Coding history could not be verified').waitFor();
              }
            }
            for (const patch of [{units:'9999'}, {billedCents: -1}, {dates: []}]) {
              const lines = saved.lines.map(l => l.line === saved.rateEvidence.line ? {...l, ...patch} : l);
              await replaceEvidence({...saved, lines});
              await verifyHold();
            }
            await replaceEvidence({...saved, form: saved.form === '837P' ? '837I' : '837P'});
            await verifyHold();
          } finally {
            await replaceEvidence(saved);
            await db.query('ALTER TABLE local_schedule_tasks ENABLE TRIGGER preserve_schedule_tasks');
          }
          const restored = (await w.inbox(signer, row.fingerprint)).rows.find(r => r.taskId === row.taskId);
          assert.deepEqual(restored.codingHistory, updated.codingHistory);
          assert.equal(restored.archiveCheck, 'VERIFIED');
          await db.query('ALTER TABLE audit_events DISABLE TRIGGER preserve_schedule_audit');
          const changeRole = role => db.query(
            'UPDATE audit_events SET employee_role=$2 WHERE id=(SELECT event_id FROM local_coding_events WHERE request_id=$1 AND sequence=5)',
            [requestId, role]);
          try {
            await changeRole('finance');
            await verifyHold();
            if (source) {
              await page.reload();
              await panel.locator('.schedule-row').filter({ hasText: row.taskId.slice(0, 8) }).click();
              const alert = panel.getByRole('alert').filter({ hasText: 'Coding history could not be verified' });
              await alert.waitFor();
              assert.equal(await panel.getByLabel('Finding', { exact: true }).count(), 0);
              for (const width of [320, 1440]) {
                await page.setViewportSize({ width, height: 900 });
                assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
                if (process.env.SCOPE_SHOTS) await alert.screenshot({
                  path: process.env.SCOPE_SHOTS + 'coding-hold-' + width + '.png',
                });
              }
            }
          } finally {
            await changeRole('pricing');
            await db.query('ALTER TABLE audit_events ENABLE TRIGGER preserve_schedule_audit');
          }
          if (source) {
            await panel.getByRole('button', { name: 'Recheck coding history' }).click();
            await box.getByText(/Only this request is closed/).waitFor();
          }
          await db.query('ALTER TABLE local_coding_events DISABLE TRIGGER preserve_coding_events');
          const sequence = (from, to) => db.query(
            'UPDATE local_coding_events SET sequence=$3 WHERE request_id=$1 AND sequence=$2', [requestId, from, to]);
          try {
            await sequence(4, 6);
            await verifyHold();
          } finally {
            await sequence(6, 4);
            await db.query('ALTER TABLE local_coding_events ENABLE TRIGGER preserve_coding_events');
          }
          // A missing last event leaves no sequence gap. Its audit signature must still block review.
          await db.query('ALTER TABLE local_coding_events DISABLE TRIGGER preserve_coding_events');
          try {
            const removed = await db.query(
              'DELETE FROM local_coding_events WHERE request_id=$1 AND sequence=5 RETURNING event_id,task_id', [requestId]);
            const [{ event_id, task_id }] = removed.rows;
            try {
              await verifyHold();
            } finally {
              await db.query(
                "INSERT INTO local_coding_events(event_id,task_id,request_id,sequence,result) VALUES ($1,$2,$3,5,'CLOSED')",
                [event_id, task_id, requestId]);
            }
          } finally {
            await db.query('ALTER TABLE local_coding_events ENABLE TRIGGER preserve_coding_events');
          }
          assert.deepEqual((await w.inbox(signer)).rows.find(r => r.taskId === row.taskId), updated);
          await assert.rejects(
            db.query('DELETE FROM local_coding_events WHERE request_id=$1', [
              follow(row).requestId,
            ]),
            /immutable/,
          );
        }
      },
      local,
      'dist',
      {
        access: Object.assign(() => verify(newToken), { signOut: verify.signOut }),
        schedule: () => w,
      },
    );
    // Independent intake configurations can never see one another in the
    // settings validator. The persisted control must still identify one original.
    const freshVoid = async (serial, original, payerControl, checkRestore = false) => {
      const bytes = Buffer.from(file('P-void').toString()
        .replaceAll('000000932', serial).replace('SYN-ORIGINAL', payerControl));
      const sha256 = hash(bytes);
      files.set(sha256, bytes);
      await receipts.record({ sourceHash: sha256, sha256, size: bytes.length, archiveRef: sha256 + '.bin' });
      const { id } = (await db.query(
        'SELECT receipt_id AS id FROM inbound_files WHERE source_hash=$1 AND sha256=$1', [sha256],
      )).rows[0];
      const fresh = managedRuntime(url, { ...settings, receipts: [{
        id, ordinal: 1, sha256,
        unpaidOriginal: { ...unpaid, original, payerControl },
      }] }, readVerifiedArchive);
      try {
        await managedTick(fresh, receipts, { readVerifiedArchive })();
        const result = await fresh.workspace.process(id, 1);
        assert.equal((await fresh.workspace.process(id, 1)).taskId, result.taskId);
        if (checkRestore) {
          assert.equal(result.evidence.followup, 'CONFIRM_VOID');
          const originalLink = (await db.query(
            'SELECT * FROM local_original_links WHERE task_id=$1', [result.taskId])).rows[0];
          await db.query('ALTER TABLE local_original_links DISABLE TRIGGER preserve_original_links');
          try {
            // A restored lookup with two unrelated identifiers evades both key searches.
            const update = ({organization, employer_group, form, original, payer_control}) => db.query(
              'UPDATE local_original_links SET organization=$2,employer_group=$3,form=$4,original=$5,payer_control=$6 WHERE task_id=$1',
              [result.taskId, organization, employer_group, form, original, payer_control]);
            for (const mismatch of [
              {original:'SYN-OTHER-ID', payer_control:'SYN-OTHER-CONTROL'},
              {form:'837I'}, {organization:'SYN-OTHER'}, {employer_group:'SYN-OTHER'},
            ]) {
              assert.equal((await update({...originalLink, ...mismatch})).rowCount, 1);
              const held = await fresh.workspace.process(id, 1);
              assert.equal(held.evidence.followup, 'VERIFY_ORIGINAL');
              assert.equal(held.evidence.owner, 'reviewer');
              assert.ok(!held.evidence.unpaidVoid && !held.evidence.settlement);
              assert.equal((await fresh.workspace.process(id, 1)).taskId, held.taskId);
            }
            assert.equal((await update(originalLink)).rowCount, 1);
          } finally {
            await db.query('ALTER TABLE local_original_links ENABLE TRIGGER preserve_original_links');
          }
          const recovered = await fresh.workspace.process(id, 1);
          assert.equal(recovered.evidence.followup, 'CONFIRM_VOID');
          assert.equal((await fresh.workspace.process(id, 1)).taskId, recovered.taskId);
          const restored = await db.query(
            'SELECT l.* FROM local_original_links l JOIN local_schedule_tasks t ON t.id=l.task_id WHERE t.receipt_id=$1 AND t.ordinal=1',
            [id]);
          assert.deepEqual(restored.rows, [originalLink]);
        }
        return result;
      } finally {
        await fresh.close();
      }
    };
    for (const result of [
      await freshVoid('000009941', 'SYN-CHANGED', 'SYN-UNPAID'),
      await freshVoid('000009942', 'SYN-OLD', 'SYN-CHANGED'),
      // A separate receipt cannot turn the replacement's original into a new void.
      await freshVoid('000009945', 'SYN-OLD', 'SYN-UNPAID'),
    ]) {
      assert.equal(result.evidence.followup, 'VERIFY_ORIGINAL');
      assert.equal(result.evidence.owner, 'reviewer');
      assert.ok(!result.evidence.unpaidVoid && !result.evidence.settlement);
      assert.deepEqual(result.evidence.gate.matches, []);
    }
    // A partial restore can omit the lookup while preserving the immutable task.
    // A second receipt must never take ownership of that historical pair.
    await freshVoid('000009949', 'SYN-RESTORE', 'SYN-RESTORE-F8', true);
    const historical = await freshVoid('000009950', 'SYN-HIST', 'SYN-HIST-F8');
    assert.equal(historical.evidence.followup, 'CONFIRM_VOID');
    await db.query('ALTER TABLE local_original_links DISABLE TRIGGER preserve_original_links');
    try {
      assert.equal((await db.query('DELETE FROM local_original_links WHERE task_id=$1', [historical.taskId])).rowCount, 1);
      assert.equal((await db.query(
        "DELETE FROM local_original_links WHERE original='SYN-P' AND payer_control='SYN-ORIGINAL'",
      )).rowCount, 1);
    } finally {
      await db.query('ALTER TABLE local_original_links ENABLE TRIGGER preserve_original_links');
    }
    for (const [serial, original, f8] of [
      ['000009951', 'SYN-HIST', 'SYN-HIST-F8'],
      ['000009952', 'SYN-HIST', 'SYN-NEW-F8'],
      ['000009953', 'SYN-OTHER', 'SYN-HIST-F8'],
      ['000009954', 'SYN-OTHER-PAID', 'SYN-ORIGINAL'],
    ]) {
      const held = await freshVoid(serial, original, f8);
      assert.equal(held.evidence.followup, 'VERIFY_ORIGINAL');
      assert.equal(held.evidence.owner, 'reviewer');
      assert.ok(!held.evidence.unpaidVoid && !held.evidence.settlement);
      assert.deepEqual(held.evidence.gate.matches, []);
    }
    assert.equal((await db.query(
      "SELECT task_id FROM local_original_links WHERE original='SYN-HIST' OR payer_control='SYN-HIST-F8'",
    )).rowCount, 0);
    const afterOffset = await freshVoid('000009946', 'SYN-VOID-OLD', 'SYN-VOID');
    assert.equal(afterOffset.evidence.followup, 'VERIFY_PRIOR_FINANCES');
    assert.equal(afterOffset.evidence.owner, 'finance');
    assert.ok(!afterOffset.evidence.unpaidVoid && !afterOffset.evidence.settlement);
    const repeatedPair = await Promise.all([
      freshVoid('000009947', 'SYN-REPEAT', 'SYN-PAIR'),
      freshVoid('000009948', 'SYN-REPEAT', 'SYN-PAIR'),
    ]);
    assert.deepEqual(repeatedPair.map(r => r.evidence.followup).sort(), ['CONFIRM_VOID', 'VERIFY_ORIGINAL']);
    const competingFiles = await Promise.all([
      freshVoid('000009943', 'SYN-FIRST', 'SYN-SHARED'),
      freshVoid('000009944', 'SYN-SECOND', 'SYN-SHARED'),
    ]);
    assert.deepEqual(competingFiles.map(r => r.evidence.followup).sort(), ['CONFIRM_VOID', 'VERIFY_ORIGINAL']);
    const recorded = await db.query("SELECT task_id FROM local_original_links WHERE payer_control='SYN-SHARED'");
    assert.deepEqual(recorded.rows, [{
      task_id: competingFiles.find(r => r.evidence.followup === 'CONFIRM_VOID').taskId,
    }]);
    await assert.rejects(db.query("DELETE FROM local_original_links WHERE payer_control='SYN-SHARED'"), /immutable/);
    console.log(
      'Managed sessions, assignment, rechecks, inspection, settlement, reversal and staged test 835 passed.',
    );
  } finally {
    await Promise.all([runtime?.close(), receipts.close(), schedules.close(), local.close()]);
  }
});
