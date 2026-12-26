import { setTimeout as delay } from 'node:timers/promises';
import { spawnSync } from 'node:child_process';
import { feedbackSheet, reviewFeedback } from './remittance-feedback.mjs';
import { worksheet, compareRemittance } from './compare-remittance.mjs';
import { inspectFixture837, inspectEnvelope } from '@rez-claims/x12';
import { manualRemittance } from '@rez-claims/domain/review-readiness';
import { renderReview } from './remittance-review.mjs';
import { verifyPacket } from './verify-remittance.mjs';
import { paymentRegister, registerCSV } from '@rez-claims/contracts';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createLocalClaims, createReceiptStore, fixture } from '@rez-claims/db';
import { assertBalanced } from '@rez-claims/domain';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { browserSandbox as sandbox } from './lab-db.mjs';

// Independent expectations for the built-in samples, never a contract rate source.
const examples = [
  {
    scenario: 'professional',
    type: '837P',
    code: 'VISIT',
    billed: 30000,
    adjusted: 17500,
    paid: 12500,
  },
  { scenario: 'facility', type: '837I', code: 'SITE', billed: 60000, adjusted: 20000, paid: 40000 },
];
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const packet = [];
const artifacts = new Map();
for (const trigger of ['INITIATION', 'SETTLEMENT']) {
  await sandbox(async ({ url, root, db }) => {
    const receipts = createReceiptStore(url);
    const store = createLocalClaims(url);
    const worker = await localRuns(url, root);
    try {
      const id = randomUUID();
      await store.command({ action: 'start', id, trigger }, 'admin');
      for (let i = 0; i < 4 && (await store.pending()).length; i++) await worker.tick();
      const batch = async () => (await store.list(undefined, id))[0];
      assert.ok((await batch()).ready);
      const rows = [];
      for (const expected of examples) {
        const { scenario, type, code, billed, adjusted, paid } = expected;
        const get = async () => (await batch()).claims.find((c) => c.scenario === scenario);
        const initial = await get();
        const claim = initial.submission;
        assert.equal(claim.type, type);
        assert.equal(claim.billedCents, billed);
        assert.equal(claim.lines.length, 1);
        assert.equal(claim.lines[0].code, code);
        const source = fixture(id, scenario);
        const envelope = Buffer.from(JSON.parse(source).envelope);
        const parsed = inspectFixture837(envelope);
        const { segments, groups, transactions } = inspectEnvelope(envelope, {
          usage: 'T',
          versions: ['FIXTURE'],
        });
        const { interchange, group, transaction } = claim.source;
        assert.deepEqual(
          { interchange, group, transaction },
          {
            interchange: parsed.source.interchange,
            group: parsed.source.group,
            transaction: parsed.source.transaction,
          },
        );
        assert.equal(parsed.claimReference, claim.claimReference);
        assert.equal(parsed.billedCents, billed);
        assert.deepEqual(
          parsed.lines.map((l) => l.lineNo),
          claim.lines.map((l) => l.lineNo),
        );
        const controls = {
          interchange,
          group,
          transaction,
          groups,
          transactions,
          segments: Number(segments.find((s) => s[0] === 'SE')[1]),
          claims: segments.filter((s) => s[0] === 'CLM').length,
          lines: parsed.lines.length,
        };
        const hash = digest(source);
        assert.equal(hash, claim.source.sha256);
        assert.deepEqual(await readFile(join(root, 'rehearsal', 'archive', hash + '.bin')), source);
        const move = async (action, extra = {}) => {
          const c = await get();
          const role =
            action === 'approve' ? 'reviewer' : action === 'acknowledge' ? 'admin' : 'finance';
          await store.command({ action, id: c.id, version: c.version, ...extra }, role);
        };
        const remits = async () => (await get()).documents.filter((d) => d.kind === '835');
        const settle = () => move('settle', { bankReference: randomUUID(), confirmedCents: paid });
        // Keep the payment amount balanced while changing the charge in both
        // database copies. Only the independently verified receipt stays intact.
        const original = (await db.query(
          'SELECT canonical,review FROM local_claims WHERE id=$1', [initial.id],
        )).rows[0];
        const alteredSource = structuredClone(original);
        alteredSource.canonical.billedCents += 100;
        alteredSource.canonical.lines[0].billedCents += 100;
        alteredSource.review.lines[0].billed += 100;
        alteredSource.review.lines[0].adjustment += 100;
        const saveSource = ({ canonical, review }) => db.query(
          'UPDATE local_claims SET canonical=$2,review=$3 WHERE id=$1', [initial.id, canonical, review],
        );
        const rejectChangedSource = async (attempt, source = alteredSource) => {
          const before = await get();
          await saveSource(source);
          try {
            const held = await store.worklist({ kind: 'SUBMISSION_MISMATCH' });
            const item = held.items.find(row => row.claim === initial.id);
            assert.ok(item);
            for (const action of [
              'REVIEW', 'HELD', 'RESERVE', 'INITIATE', 'CONFIRM_SETTLEMENT',
              'RESPONSE_PENDING', 'CONFIRM_835_REPLY', 'RECONCILE',
            ]) assert.ok(!item.flags.includes(action), action);
            await assert.rejects(attempt(), /SUBMISSION_MISMATCH/);
          } finally {
            await saveSource(original);
          }
          assert.deepEqual(await get(), before);
        };
        const other = (await batch()).claims.find(
          (c) => c.personId && c.personId !== initial.personId,
        );
        const setPatient = (person) =>
          db.query('UPDATE local_claims SET person_id=$1 WHERE id=$2', [person, initial.id]);
        const mismatches = () => store.worklist({ kind: 'PATIENT_LINK_MISMATCH' });
        const alerts = async (team) =>
          (await store.alerts({ team, batch: id })).rows.filter(
            (a) => a.kind === 'Patient link mismatch',
          );
        assert.equal((await mismatches()).total, 0);
        assert.equal((await receipts.detail(initial.receipt)).claimsPatientId, initial.personId);
        for (const person of [null, other.personId]) {
          await setPatient(person);
          const affected = await get();
          assert.equal(affected.personId, null);
          assert.ok(affected.referenceIssues.includes('PATIENT_LINK_MISMATCH'));
          assert.equal((await receipts.detail(initial.receipt)).claimsPatientId, null);
          const row = (await store.overview(true)).rows.find((r) => r.id === initial.id);
          assert.ok(row.referenceIssues.includes('PATIENT_LINK_MISMATCH'));
          assert.ok(!row.coverageLabel);
          const work = await mismatches();
          assert.equal(work.total, 1);
          assert.equal(work.items[0].claim, initial.id);
          const warnings = await alerts('Operations');
          assert.deepEqual(
            warnings.map((a) => a.claim),
            [initial.id],
          );
          assert.doesNotMatch(
            JSON.stringify(warnings),
            /memberId|personId|payerId|sha256|canonical/,
          );
          assert.deepEqual(await alerts('Finance'), []);
          await assert.rejects(move('approve'), /INVALID_REMITTANCE_IDENTITY/);
          assert.equal((await get()).version, initial.version);
        }
        await setPatient(initial.personId);
        assert.equal((await mismatches()).total, 0);
        assert.deepEqual(await alerts('Operations'), []);
        const registry = () =>
          store.registryPage({ mode: 'claim', claim: initial.id, historyPage: 0 });
        const setPayer = (payer) =>
          db.query(
            "UPDATE local_claims SET canonical=jsonb_set(canonical,'{payerId}',to_jsonb($1::text)) WHERE id=$2",
            [payer, initial.id],
          );
        await setPayer('SYN-X');
        assert.equal((await mismatches()).total, 1);
        await assert.rejects(registry(), /PATIENT_LINK_MISMATCH/);
        await assert.rejects(store.patients(initial.id), /PATIENT_LINK_MISMATCH/);
        await assert.rejects(move('approve'), /INVALID_REMITTANCE_IDENTITY/);
        await setPayer(JSON.parse(source).companion.payerId);
        assert.equal((await registry()).profile.id, initial.personId);
        await rejectChangedSource(() => move('approve'));
        const shifted = structuredClone(original);
        shifted.canonical.lines[0].sourceSegment++;
        await rejectChangedSource(() => move('approve'), shifted);
        await move('approve');
        await setPatient(other.personId);
        assert.ok(!(await mismatches()).items[0].flags.includes('RESERVE'));
        await assert.rejects(store.registeredReport(id), /PATIENT_LINK_MISMATCH/);
        await assert.rejects(store.registeredComparison(id, id), /PATIENT_LINK_MISMATCH/);
        await assert.rejects(move('reserve'), /INVALID_REMITTANCE_IDENTITY/);
        await setPatient(initial.personId);
        assert.ok(await store.registeredReport(id));
        await rejectChangedSource(() => move('reserve'));
        await move('reserve');
        assert.equal((await remits()).length, 0);
        await rejectChangedSource(() => move('initiate'));
        await move('initiate');
        if (trigger === 'SETTLEMENT') {
          await worker.tick();
          assert.equal((await remits()).length, 0);
          await rejectChangedSource(settle);
          await settle();
        }
        const [intent] = await remits();
        const file = join(root, 'rehearsal', 'outbound', intent.id + '.json');
        const [pending] = (await store.unsent()).filter((d) => d.id === intent.id);
        assert.ok(pending);
        await rejectChangedSource(() => store.verifyOutbound(pending));
        await setPatient(other.personId);
        await assert.rejects(store.verifyOutbound(pending), /INVALID_REMITTANCE_IDENTITY/);
        assert.equal((await remits())[0].summary, null);
        await setPatient(initial.personId);
        const history = (await get()).events;
        const actor = (action) => history.find((e) => e.action === action).actor_id;
        const changeActor = (id) =>
          db.query("UPDATE local_events SET actor_id=$1 WHERE claim_id=$2 AND action='RESERVE'", [
            id,
            initial.id,
          ]);
        await changeActor(actor('APPROVE'));
        await assert.rejects(store.verifyOutbound(pending), /INVALID_REMITTANCE/);
        await changeActor(actor('RESERVE'));
        for (const changed of [
          { amount: paid + 1 },
          { trace: randomUUID() },
          { documentId: randomUUID() },
          { lines: [] },
          { claim: 'SYN-WRONG' },
        ]) {
          await assert.rejects(
            store.verifyOutbound({ ...pending, payload: { ...pending.payload, ...changed } }),
            /INVALID_REMITTANCE/,
          );
        }
        const replace = (payload) =>
          db.query('UPDATE local_documents SET payload=$1::jsonb WHERE id=$2', [
            JSON.stringify(payload),
            intent.id,
          ]);
        const altered = structuredClone(pending.payload);
        altered.lines[0].paid++;
        altered.lines[0].adjustment--;
        await store.verifyOutbound(pending);
        const expectedDigest = digest(JSON.stringify(pending.payload));
        // Hold the batch until the confirmation has read the old document.
        // Synchronize on the lock wait instead of assuming a runner speed.
        await db.query('BEGIN');
        let confirmation;
        try {
          await db.query('SELECT id FROM local_batches WHERE id=$1 FOR UPDATE', [id]);
          confirmation = assert.rejects(
            store.sent(intent.id, expectedDigest),
            /PUBLICATION_DIGEST_MISMATCH/,
          );
          const deadline = Date.now() + 3000;
          while (true) {
            const waiters = await db.query(`
              SELECT 1 FROM pg_stat_activity WHERE datname=current_database()
              AND pg_backend_pid()=ANY(pg_blocking_pids(pid))`);
            if (waiters.rowCount) break;
            assert.ok(Date.now() < deadline, 'Expected confirmation to wait for the batch lock');
            await delay(20);
          }
          await replace(altered);
          await db.query('COMMIT');
        } catch (error) {
          await db.query('ROLLBACK');
          await confirmation?.catch(() => {});
          throw error;
        }
        await confirmation;
        // The worker still has a balanced copy, but the queued document changed.
        await assert.rejects(store.verifyOutbound(pending), /INVALID_REMITTANCE/);
        await worker.tick();
        assert.ok((await remits())[0].failed);
        await assert.rejects(readFile(file), { code: 'ENOENT' });
        await replace(pending.payload);
        await store.verifyOutbound(pending);
        const setApproval = (amount) =>
          db.query("UPDATE local_events SET amount=$2 WHERE claim_id=$1 AND action='APPROVE'", [
            initial.id, amount,
          ]);
        const publicationCount = async () => (await db.query(
          "SELECT id FROM audit_events WHERE entity='local_document' AND entity_id=$1 AND action='LOCAL_PUBLICATION'",
          [intent.id],
        )).rowCount;
        // Approval can disappear between the initial check and transport confirmation.
        await setApproval(null);
        await assert.rejects(store.sent(intent.id, expectedDigest), /INVALID_REMITTANCE/);
        await worker.tick();
        const [held] = await remits();
        assert.equal(held.id, intent.id);
        assert.ok(held.failed && !held.sent);
        assert.equal((await get()).remit, 'READY');
        assert.equal(await publicationCount(), 0);
        await assert.rejects(readFile(file), { code: 'ENOENT' });
        await setApproval(paid);
        await worker.tick();
        await worker.tick();
        const docs = await remits();
        assert.equal(docs.length, 1);
        const [doc] = docs;
        assert.ok(doc.sent && !doc.failed);
        assert.equal(doc.id, intent.id);
        assert.equal(doc.sha256, expectedDigest);
        await store.sent(intent.id, expectedDigest);
        assert.equal(await publicationCount(), 1);
        assert.equal((await get()).events.filter((e) => e.action === 'REMITTANCE_SENT').length, 1);
        const bytes = await readFile(file);
        assert.equal(digest(bytes), doc.sha256);
        const body = JSON.parse(bytes);
        assert.equal(body.claim, claim.claimReference);
        assert.equal(body.trace, initial.id);
        assert.equal(body.documentId, doc.id);
        assert.equal(body.amount, paid);
        assert.equal(body.lines.length, 1);
        const line = body.lines[0];
        assert.deepEqual(
          [line.code, line.units, line.billed, line.adjustment, line.paid],
          [code, '1', billed, adjusted, paid],
        );
        if (trigger === 'INITIATION') {
          await rejectChangedSource(settle);
          await settle();
        }
        const verifyQueue = async (flagged) => {
          const page = await store.worklist({ kind: 'REMITTANCE_MISMATCH' });
          assert.equal(page.total, flagged ? 1 : 0);
          const alerts = await store.alerts({ batch: id });
          assert.equal(
            alerts.rows.some((a) => a.claim === initial.id && a.kind === 'Remittance mismatch'),
            flagged,
          );
          assert.equal(
            !!(await store.overview()).rows.find((c) => c.id === initial.id).responseIssue,
            flagged,
          );
          if (flagged) {
            assert.equal(page.items[0].claim, initial.id);
            assert.ok(
              !page.items[0].flags.some((f) => ['RECONCILE', 'RESPONSE_PENDING'].includes(f)),
            );
            assert.doesNotMatch(JSON.stringify(page), /payload|receipt|sha256|trace|amount/);
          }
        };
        await verifyQueue(false);
        const reply = { documentId: doc.id, response: '999_ACCEPTED' };
        await setPatient(other.personId);
        await verifyQueue(true);
        await assert.rejects(move('acknowledge', reply), /INVALID_REMITTANCE_IDENTITY/);
        await setPatient(initial.personId);
        await verifyQueue(false);
        const setPublication = (actor) =>
          db.query(
            "UPDATE audit_events SET actor=$1 WHERE entity='local_document' AND entity_id=$2 AND action='LOCAL_PUBLICATION'",
            [actor, doc.id],
          );
        assert.equal((await setPublication('unexpected')).rowCount, 1);
        assert.equal((await get()).responseIssue, true);
        await verifyQueue(true);
        await assert.rejects(move('acknowledge', reply), /RESPONSE_EVIDENCE_MISMATCH/);
        await setPublication('worker');
        await rejectChangedSource(() => move('acknowledge', reply));
        await move('acknowledge', reply);
        const recorded = await get();
        const responded = (await remits())[0].respondedAt;
        assert.ok(responded);
        const setActor = (actor) =>
          db.query("UPDATE local_events SET actor=$1 WHERE claim_id=$2 AND action='999_ACCEPTED'", [
            actor,
            initial.id,
          ]);
        const setTime = (at) =>
          db.query('UPDATE local_documents SET responded_at=$1 WHERE id=$2', [at, doc.id]);
        for (const [change, wrong, correct] of [
          [setActor, 'unexpected', 'synthetic gateway'],
          [setTime, '2000-01-01T00:00:00Z', responded],
          [setPublication, 'unexpected', 'worker'],
        ]) {
          assert.equal((await change(wrong)).rowCount, 1);
          assert.equal((await get()).responseIssue, true);
          await verifyQueue(true);
          await assert.rejects(move('acknowledge', reply), /RESPONSE_EVIDENCE_MISMATCH/);
          await assert.rejects(move('reconcile'), /RESPONSE_EVIDENCE_MISMATCH/);
          await change(correct);
          assert.deepEqual(await get(), recorded);
          await verifyQueue(false);
        }
        await replace(altered);
        await assert.rejects(move('reconcile'), /INVALID_REMITTANCE/);
        await replace(pending.payload);
        await rejectChangedSource(() => move('reconcile'));
        await move('reconcile');
        const done = await get();
        assert.equal(done.payment, 'RECONCILED');
        assert.equal(done.responseIssue, undefined);
        assert.equal(done.remit, 'ACKNOWLEDGED');
        assert.equal((await remits())[0].response, '999_ACCEPTED');
        const settlement = done.events.find((e) => e.action === 'SETTLE');
        assert.equal(settlement.amount, paid);
        const entry = (report) => report.rows.find((row) => row.trace === done.id);
        const clean = paymentRegister(await batch());
        assert.equal(entry(clean).verification, 'Verified');
        await setActor('unexpected');
        const disputed = paymentRegister(await batch());
        assert.equal(entry(disputed).payment, 'RECONCILED');
        assert.equal(entry(disputed).verification, 'Needs verification');
        assert.equal(disputed.paid, clean.paid);
        assert.equal(disputed.unmatched, paid);
        assert.match(registerCSV(disputed), /Check 835 response.*Needs verification/);
        await setActor('synthetic gateway');
        assert.deepEqual(paymentRegister(await batch()), clean);
        const prefix = trigger.toLowerCase() + '-' + type;
        artifacts.set(prefix + '-input.json', source);
        artifacts.set(prefix + '-835.json', bytes);
        const intake = {};
        const acknowledgments = done.documents.filter((d) => d.kind !== '835');
        assert.equal(acknowledgments.length, 2);
        for (const kind of ['999', '277CA']) {
          const response = acknowledgments.find((d) => d.kind === kind);
          assert.ok(response?.sent && !response.failed && response.sentAt);
          const original = await readFile(
            join(root, 'rehearsal', 'outbound', response.id + '.json'),
          );
          assert.equal(digest(original), response.sha256);
          assert.deepEqual(JSON.parse(original), response.acknowledgment);
          intake[kind] = { documentId: response.id, sha256: response.sha256 };
          artifacts.set(prefix + '-' + kind + '.json', original);
        }
        // Preserve the recorded revision order, including the actual release point.
        const timeline = done.events
          .filter((e) =>
            [
              'APPROVE',
              'RESERVE',
              'INITIATE',
              'SETTLE',
              'REMITTANCE_SENT',
              '999_ACCEPTED',
              'RECONCILE',
            ].includes(e.action),
          )
          .map(({ action, actor, revision, at, amount, actor_id, bank_reference }) => ({
            action,
            actor,
            revision,
            at,
            amount,
            actorId: actor_id,
            bankReference: bank_reference,
          }));
        rows.push({
          timeline,
          sentAt: doc.sentAt,
          respondedAt: done.documents.find((d) => d.id === doc.id).respondedAt,
          intake,
          ...expected,
          controls,
          claim: body.claim,
          trace: body.trace,
          receipt: done.receipt,
          sourceSha256: hash,
          documentId: doc.id,
          outputSha256: doc.sha256,
          bankReference: settlement.bank_reference,
          response: (await remits())[0].response,
          payment: done.payment,
        });
      }
      assertBalanced({
        amount: 52500,
        claims: rows.map((r) => ({
          id: r.claim,
          billed: r.billed,
          paid: r.paid,
          lines: [{ billed: r.billed, paid: r.paid, adjustments: [r.adjusted] }],
        })),
      });
      assert.equal(
        (await batch()).claims.flatMap((c) => c.documents).filter((d) => d.kind === '835').length,
        2,
      );
      const report = manualRemittance(await batch());
      assert.equal(report.partnerAcceptance, 'Pending');
      for (const item of report.cases) assert.equal(item.status, 'Verified locally', item.next);
      packet.push({ trigger, id, rows });
    } finally {
      await worker.close();
      await receipts.close();
      await store.close();
    }
  });
}
for (const key of ['trace', 'documentId', 'bankReference', 'receipt', 'claim']) {
  assert.equal(new Set(packet.flatMap((run) => run.rows.map((row) => row[key]))).size, 4);
}
await mkdir('.local', { recursive: true, mode: 0o700 });
const path = await mkdtemp('.local/remittance-review-');
const summary = [
  '# Synthetic remittance review',
  '',
  '[Compare the four examples](review.html)',
  '',
  'Local JSON fixtures only. No X12 transmission or bank transfer. Each trigger repeats the same two cases. Compare the runs separately.',
  '',
  '| Release | Input | Service | Billed | Adjustment | Paid | Response | Payment |',
  '| --- | --- | --- | ---: | ---: | ---: | --- | --- |',
];
const money = (c) => '$' + (c / 100).toFixed(2);
for (const { trigger, rows } of packet) {
  for (const r of rows)
    summary.push(
      '| ' +
        [
          trigger,
          r.type,
          r.code,
          money(r.billed),
          money(r.adjusted),
          money(r.paid),
          r.response,
          r.payment,
        ].join(' | ') +
        ' |',
    );
}
summary.push(
  '',
  'Each run balances $900.00 billed against $375.00 adjusted and $525.00 paid. Compare each input claim reference with its output and match the trace, document ID, settlement reference and SHA-256 values in manifest.json.',
  '',
  'Partner acceptance and release timing remain open.',
);
artifacts.set('review.html', await renderReview(packet, artifacts));
artifacts.set(
  'manifest.json',
  JSON.stringify(
    {
      version: 4,
      synthetic: true,
      unit: 'cents',
      reviewSha256: digest(artifacts.get('review.html')),
      runs: packet,
    },
    null,
    2,
  ) + '\n',
);
const manifestDigest = digest(artifacts.get('manifest.json'));
artifacts.set('worksheet.csv', worksheet(manifestDigest));
artifacts.set('feedback.csv', feedbackSheet({ runs: packet }, manifestDigest));
summary.push(
  '',
  'Copy feedback.csv to track Pending, Follow-up or Reviewed for each sample and release setting. Use a ticket key for Follow-up and Reviewed. Leave references blank for Pending. Keep notes outside this packet.',
  '',
  'Run from the repository root with the separately saved digest and your local copies.',
  '',
  '`node scripts/remittance-feedback.mjs PACKET_FOLDER SAVED_DIGEST FEEDBACK_CSV [AMOUNTS_CSV]`',
  '',
  'Copy worksheet.csv and enter independently calculated integer cents for each claim type. Keep the original packet and separately saved manifest digest for verification.',
);
artifacts.set('README.md', summary.join('\n') + '\n');
for (const [file, bytes] of artifacts) {
  await writeFile(join(path, file), bytes, { flag: 'wx', mode: 0o600 });
  assert.equal(digest(await readFile(join(path, file))), digest(bytes));
}
const readSaved = (file) => readFile(join(path, file));
await verifyPacket(readSaved, manifestDigest);
const blank = await readFile(join(path, 'worksheet.csv'), 'utf8');
const compare = (csv) => compareRemittance(readSaved, manifestDigest, csv);
await assert.rejects(compare(blank), /whole cents/);
const filled = blank
  .replace('837P,,,,', '837P,30000,17500,12500,')
  .replace('837I,,,,', '837I,60000,20000,40000,');
const feedback = await readFile(join(path, 'feedback.csv'), 'utf8');
const inspectFeedback = (csv, amounts) => reviewFeedback(readSaved, manifestDigest, csv, amounts);
const outstanding = await inspectFeedback(feedback);
assert.equal(outstanding.pending.length, 20);
assert.equal(outstanding.comparison, null);
const reviewed = feedback.replaceAll(',Pending,,', ',Reviewed,TEST-1,');
const complete = await inspectFeedback(reviewed, filled);
assert.equal(complete.pending.length, 0);
assert.equal(complete.partnerAcceptance, 'Pending');
assert.equal(complete.comparison.length, 4);
const partial = reviewed.replace('837I,SETTLEMENT,Operations,Delivery and pickup,Reviewed',
  '837I,SETTLEMENT,Operations,Delivery and pickup,Follow-up');
const followUp = await inspectFeedback(partial.replaceAll('\n', '\r\n'),
  filled.replace('17500,12500', '17499,12501'));
assert.deepEqual(followUp.pending, [{
  type: '837I', trigger: 'SETTLEMENT', reviewer: 'Operations',
  check: 'Delivery and pickup', status: 'Follow-up',
  row: partial.split('\n').findIndex((line) => line.includes('Follow-up')) + 1,
}]);
assert.deepEqual(followUp.comparison.filter((r) => r.differences.length).map((r) => r.type),
  ['837P', '837P']);
for (const [from, to, reason] of [
  ['Pending', 'Approved', /needs Pending/],
  ['Pending,,', 'Reviewed,,', /ticket key/],
  ['Pending,,', 'Follow-up,=123,', /ticket key/],
  ['837P,INITIATION', '837I,INITIATION', /duplicated/],
  ['FinThrive', 'Unknown', /does not match/],
  [manifestDigest, '0'.repeat(64), /another packet/],
]) await assert.rejects(inspectFeedback(feedback.replace(from, to)), reason);
await assert.rejects(inspectFeedback(feedback.split('\n').slice(0, -2).join('\n')), /all case rows/);
await assert.rejects(reviewFeedback(readSaved, '0'.repeat(64), feedback), /Manifest digest mismatch/);
const inspectSaved = (hash) => spawnSync(process.execPath, [
  'scripts/remittance-feedback.mjs', path, hash, join(path, 'feedback.csv'),
], { encoding: 'utf8' });
const saved = inspectSaved(manifestDigest);
assert.equal(saved.status, 0, saved.stderr);
assert.match(saved.stdout, /20 feedback rows pending/);
assert.match(saved.stdout, /WakeMed · 8 open/);
assert.match(saved.stdout, /Independent amounts worksheet not supplied/);
assert.match(saved.stdout, /Partner acceptance pending/);
assert.equal(inspectSaved('0'.repeat(64)).status, 1);
console.log('Feedback verified for four synthetic cases. All 20 original checks remain pending.');
const matches = await compare(filled.replaceAll('\n', '\r\n'));
assert.equal(matches.length, 4);
assert.ok(matches.every((item) => !item.differences.length));
const delta = await compare(filled.replace('17500,12500', '17499,12501'));
assert.deepEqual(
  delta.filter((item) => item.type === '837P').map((item) => item.differences),
  [
    ['adjusted', 'paid'],
    ['adjusted', 'paid'],
  ],
);
assert.ok(delta.filter((item) => item.type === '837I').every((item) => !item.differences.length));
for (const [from, to, reason] of [
  ['837P', '837I', /one 837P/],
  ['30000', '30001', /balance/],
  ['30000', '300.00', /whole cents/],
  ['12500', '=12500', /whole cents/],
  ['40000', '9007199254740992', /whole cents/],
  [manifestDigest, '0'.repeat(64), /different packet/],
])
  await assert.rejects(compare(filled.replace(from, to)), reason);
await assert.rejects(compareRemittance(readSaved, '0'.repeat(64), filled), /Manifest digest/);
// Recompute the artifact digests to challenge the independent semantic checks.
const challenge = async (mutate, expected) => {
  const changed = new Map(artifacts);
  const manifest = JSON.parse(changed.get('manifest.json'));
  const row = manifest.runs[0].rows[0];
  const replace = (suffix, field, edit) => {
    const file = 'initiation-837P-' + suffix + '.json';
    const data = JSON.parse(changed.get(file));
    edit(data);
    const bytes = JSON.stringify(data);
    changed.set(file, bytes);
    if (field === 'intake') row.intake[suffix].sha256 = digest(bytes);
    else row[field] = digest(bytes);
  };
  mutate(row, replace);
  changed.set('manifest.json', JSON.stringify(manifest));
  await assert.rejects(
    verifyPacket((file) => changed.get(file)),
    expected,
  );
  await assert.rejects(
    verifyPacket((file) => changed.get(file), manifestDigest),
    /Manifest digest mismatch/,
  );
};
for (const edit of [
  (r) => r.timeline.pop(),
  (r) => r.timeline.reverse(),
  (r) => (r.timeline[1].actorId = r.timeline[0].actorId),
  (r) => (r.timeline[1].revision = r.timeline[0].revision),
  (r) => r.timeline[2].amount++,
  (r) => (r.timeline[3].actor = 'unexpected'),
  (r) => (r.timeline.find((e) => e.action === 'SETTLE').bankReference = randomUUID()),
  (r) => (r.timeline[4].at = 'invalid'),
  (r) => (r.timeline[5].at = r.timeline[0].at),
  (r) => (r.sentAt = r.timeline[0].at),
  (r) => (r.respondedAt = r.timeline[0].at),
  (r) => delete r.timeline,
])
  await challenge(edit, /timeline/);
for (const kind of ['999', '277CA']) {
  for (const edit of [
    (d) => (d.receipt = randomUUID()),
    (d) => (d.kind = kind === '999' ? '277CA' : '999'),
    (d) => (d.accepted = false),
    (d) => (d.synthetic = false),
    (d) => d.errors.push('test'),
  ])
    await challenge((_, replace) => replace(kind, 'intake', edit), /intake content mismatch/);
  await challenge((row) => (row.intake[kind].sha256 = '0'.repeat(64)), /intake digest mismatch/);
  await challenge(
    (row) => (row.intake[kind].documentId = row.documentId),
    /reused intake document/,
  );
  await challenge((row) => delete row.intake[kind], /intake pair/);
}
await challenge((row) => delete row.intake, /intake pair/);
for (const [from, to, reason] of [
  ['IEA*1*000000001', 'IEA*1*000000002', /interchange control/],
  ['IEA*1', 'IEA*2', /interchange control/],
  ['*T*:', '*P*:', /interchange control/],
  ['GE*1*9', 'GE*1*8', /group control/],
  ['GE*1*9', 'GE*2*9', /group control/],
  ['SE*4*01', 'SE*4*02', /transaction control/],
  ['SE*4', 'SE*5', /transaction control/],
  ['ST*837', 'ST*835', /transaction control/],
  ['LX*1', 'LX*1~LX*2', /segment count/],
  ['LX*1', 'LX*2', /line segment/],
  ['CLM*SYN-', 'CLM*OTHER-', /submitted service/],
])
  await challenge(
    (_, replace) =>
      replace('input', 'sourceSha256', (d) => (d.envelope = d.envelope.replace(from, to))),
    reason,
  );
await challenge((row) => row.controls.lines++, /manifest control/);
await challenge((row) => delete row.controls, /manifest control/);
await challenge(
  (_, replace) => replace('input', 'sourceSha256', (d) => d.companion.lines[0].sourceSegment++),
  /submitted service/,
);
await challenge(
  (_, replace) => replace('835', 'outputSha256', (d) => d.lines.push(d.lines[0])),
  /remittance identity/,
);
await challenge(
  (_, replace) => replace('835', 'outputSha256', (d) => d.lines[0].rate++),
  /remittance service/,
);
await challenge(
  (_, replace) => replace('835', 'outputSha256', (d) => (d.claim = 'other')),
  /remittance identity/,
);
await challenge((row) => (row.bankReference = row.trace), /reused bankReference/);
await challenge(
  (_, replace) => replace('input', 'sourceSha256', (d) => (d.companion.lines[0].units = '2')),
  /submitted service mismatch/,
);
await challenge(
  (_, replace) => replace('835', 'outputSha256', (d) => d.lines[0].adjustment++),
  /remittance service mismatch/,
);
await challenge(
  (_, replace) => replace('835', 'outputSha256', (d) => (d.trace = randomUUID())),
  /remittance identity/,
);

await assert.rejects(
  verifyPacket(
    (file) => (file === 'review.html' ? 'changed' : artifacts.get(file)),
    manifestDigest,
  ),
  /Review page digest mismatch/,
);
if (process.argv.includes('--browser')) {
  const { reviewInBrowser } = await import('./remittance-review-browser.mjs');
  await reviewInBrowser(path, packet);
}

console.log(
  'Synthetic 837P and 837I remittance review passed for both triggers. Open ' +
    path +
    '/review.html',
);

console.log('Verify later with node scripts/verify-remittance.mjs ' + path + ' ' + manifestDigest);
