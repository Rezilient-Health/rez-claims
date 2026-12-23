import { stageSignouts, verifySignouts } from './signout-backup.mjs';
import { stageQueue, queueDigest, verifyQueue } from './queue-backup.mjs';
import { checkEnrollment, enrollmentDigest } from './enrollment-drill.mjs';
import { pilotSnapshot, pilotDigest, beforePublication } from './pilot-backup.mjs';
import { serviceDigest as clockDigest, prepareServiceRecovery } from './service-clock-backup.mjs';
import { serviceDigest, stageServiceReview } from './service-backup.mjs';
import { stageComparison, stageReassessment, comparisonDigest } from './comparison-backup.mjs';
import { stageDispatch, dispatchDigest } from './dispatch-backup.mjs';
import {
  stageReview,
  reviewLinksDigest,
  reviewDigest,
  stageFollowUp,
  followUpDigest,
  verifyFollowUp,
} from './review-backup.mjs';
import { stageFamily, familyDigest } from './registry-backup.mjs';
import { RecoveryStatus, recoveryActions, scenarios } from '@rez-claims/contracts';
import { rename } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile, lstat, cp, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { paymentRegister, registerCSV } from '@rez-claims/contracts';
import { createLocalClaims } from '@rez-claims/db';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { stage } from './contention.mjs';
import { archiveDatabase, sandbox, stageTransfer } from './recovery-lab.mjs';
import { employerDigest, verifyEmployerDigest } from './employer-backup.mjs';

const digest = (data) => createHash('sha256').update(data).digest('hex');
const storage = '.local/recovery';
const evidence = '.local/recovery-manifests';
const exclusive = { flag: 'wx', mode: 0o600, flush: true };
async function directory(path) {
  if (!(await lstat(path)).isDirectory()) throw Error('Invalid directory');
}
async function inventory(root) {
  await directory(root);
  const files = [];
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    if (!entry.isFile()) throw Error('Unexpected archive entry');
    const path = join(entry.parentPath, entry.name);
    const data = await readFile(path);
    files.push([relative(root, path), data.length, digest(data)]);
  }
  return files.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

// This handoff is a single synthetic run. Check every source, including
// unpaid claims that do not contribute to the payment register digest.
function verifySubmissions(run) {
  assert.ok(run.ready && !run.replayIssue);
  assert.deepEqual(run.claims.map(c => c.scenario).sort(), [...scenarios].sort());
  for (const claim of run.claims) {
    assert.ok(!claim.submissionIssue && !claim.referenceIssues?.includes('SUBMISSION_MISMATCH'));
    assert.ok(!claim.referenceIssues?.includes('PATIENT_LINK_MISMATCH'));
  }
}

async function settlementEvidence(store, batch) {
  const [run] = await store.list(undefined, batch);
  verifySubmissions(run);
  const record = run.claims.find((c) => c.scenario === 'professional');
  assert.equal(record.payment, 'SETTLED');
  assert.equal(record.remit, 'READY');
  const outstanding = await store.unsent();
  assert.equal(outstanding.length, 1);
  const [doc] = outstanding;
  assert.equal(doc.kind, '835');
  assert.equal(doc.claim_id, record.id);
  const register = paymentRegister(run);
  assert.equal(register.paid, 12500);
  return {
    register: digest(registerCSV(register, 'recovery-v1')),
    document: doc.id,
    content: digest(JSON.stringify(doc.payload)),
  };
}

async function resumeRemittance(target, store, manifest) {
  const { batch, settlement } = manifest;
  assert.deepEqual(await settlementEvidence(store, batch), settlement);
  const file = join('rehearsal', 'outbound', settlement.document + '.json');
  assert.ok(!manifest.files.some(([name]) => name === file));
  // Resume only inside the temporary copy. Reopening the worker must verify
  // the new file and skip publication on the second pass.
  let firstPublication;
  for (let pass = 0; pass < 2; pass++) {
    const worker = await localRuns(target.url, target.root);
    try {
      await worker.tick();
    } finally {
      await worker.close();
    }
    const [run] = await store.list(undefined, batch);
    const claim = run.claims.find((c) => c.scenario === 'professional');
    assert.equal(claim.payment, 'SETTLED');
    assert.equal(claim.remit, 'SENT');
    assert.equal(paymentRegister(run).paid, 12500);
    assert.equal((await store.registeredReport(batch)).ledgerNet, 12500);
    assert.equal((await store.unsent()).length, 0);
    for (const action of ['RESERVE', 'INITIATE', 'SETTLE', 'REMITTANCE_SENT'])
      assert.equal(claim.events.filter((e) => e.action === action).length, 1);
    const docs = claim.documents.filter((d) => d.kind === '835');
    assert.equal(docs.length, 1);
    assert.equal(docs[0].id, settlement.document);
    assert.equal(docs[0].sha256, settlement.content);
    assert.ok(docs[0].sent && !docs[0].failed && !claim.responseIssue && !claim.bankIssue);
    const audit = await target.db.query(
      "SELECT actor FROM audit_events WHERE entity='local_document' AND entity_id=$1 AND action='LOCAL_PUBLICATION'",
      [settlement.document],
    );
    assert.deepEqual(audit.rows, [{ actor: 'worker' }]);
    if (manifest.version >= 15) await verifySignouts(target, manifest.signouts);
    if (manifest.version >= 14) await verifyQueue(target, manifest.queue);
    if (manifest.version >= 13) {
      const snapshot = await pilotSnapshot(target.db);
      assert.equal(beforePublication(snapshot, settlement), manifest.pilot);
      if (pass === 0) firstPublication = pilotDigest(snapshot);
      else assert.equal(pilotDigest(snapshot), firstPublication);
    }
    const files = await inventory(target.root);
    assert.deepEqual(
      files.filter(([name]) => name !== file),
      manifest.files,
    );
    assert.equal(files.find(([name]) => name === file)?.[2], settlement.content);
    await verifyEmployerDigest(target.db, manifest.members);
    if (manifest.version >= 10) assert.equal(await clockDigest(target.db), manifest.clocks);
    if (manifest.version >= 11) assert.equal(await enrollmentDigest(target.db), manifest.enrollments);
    if (manifest.version >= 12) assert.equal(await reviewLinksDigest(target.db), manifest.reviewLinks);
    if (manifest.version >= 9) assert.equal(await serviceDigest(target.db, store, batch), manifest.services);
    if (manifest.version >= 7)
      assert.equal(await comparisonDigest(target.db, store, manifest.batch, manifest.version), manifest.comparison);
    if (manifest.version >= 6) await verifyFollowUp(target.db, store, manifest);
    if (manifest.version >= 5)
      assert.equal(await dispatchDigest(target.db, store, batch), manifest.dispatch);
    if (manifest.version >= 4)
      assert.equal(await reviewDigest(target.db, store, batch), manifest.review);
    if (manifest.version >= 3) assert.equal(await familyDigest(target, store), manifest.family);
  }
}

async function prepare() {
  const id = randomUUID();
  for (const path of ['.local', storage, evidence]) {
    await mkdir(path, { recursive: true, mode: 0o700 });
    await directory(path);
  }
  const folder = join(storage, id);
  await mkdir(folder, { mode: 0o700 });
  try {
    const manifest = await sandbox(async (source) => {
      const { batch, settlement, review, dispatch, followUp, comparison } = await stage(
        source,
        1,
        async ({ store, rows, ids }) => {
          await stageTransfer(store, rows[0].personId);
          await stageComparison(store, ids[0]);
          const { id, version } = rows[0];
          await store.command({ id, version, action: 'approve' }, 'reviewer');
          await store.command({ id, version: version + 1, action: 'reserve' }, 'finance');
          await store.command({ id, version: version + 2, action: 'initiate' }, 'finance');
          await store.command(
            {
              id,
              version: version + 3,
              action: 'settle',
              confirmedCents: 12500,
              bankReference: randomUUID(),
            },
            'finance',
          );
          await stageServiceReview(source.db, store, ids[0]);
          await stageReassessment(store, ids[0]);
          await stageReview(store, ids[0]);
          await stageFollowUp(store, ids[0]);
          await stageDispatch(source, store, ids[0]);
          const dispatch = await dispatchDigest(source.db, store, ids[0]);
          const review = await reviewDigest(source.db, store, ids[0]);
          return {
            batch: ids[0],
            comparison: await comparisonDigest(source.db, store, ids[0]),
            followUp: await followUpDigest(source.db, store, ids[0]),
            dispatch,
            review,
            settlement: await settlementEvidence(store, ids[0]),
          };
        },
      );
      await stageFamily(source);
      const registry = createLocalClaims(source.url);
      let family, services;
      try {
        services = await serviceDigest(source.db, registry, batch);
        family = await familyDigest(source, registry);
      } finally {
        await registry.close();
      }
      await checkEnrollment(source);
      const enrollments = await enrollmentDigest(source.db);
      await prepareServiceRecovery(source);
      const clocks = await clockDigest(source.db);
      const members = await employerDigest(source.db);
      const files = await inventory(source.root);
      assert.equal(files.filter(([path]) => path.includes('/archive/')).length, 17);
      const signouts = await stageSignouts(source);
      await stageQueue(source);
      const queue = await queueDigest(source.db);
      const pilot = pilotDigest(await pilotSnapshot(source.db));
      const dump = archiveDatabase('pg_dump', source.name, ['-Fc', '--no-owner', '--no-acl']);
      await writeFile(join(folder, 'claims.dump'), dump, exclusive);
      const exchange = join(folder, 'exchange');
      await cp(source.root, exchange, { recursive: true });
      assert.deepEqual(await inventory(exchange), files);
      return {
        version: 15,
        signouts,
        queue,
        pilot,
        reviewLinks: await reviewLinksDigest(source.db),
        enrollments,
        clocks,
        services,
        comparison,
        followUp,
        dispatch,
        review,
        family,
        id,
        batch,
        members,
        files,
        dump: digest(dump),
        settlement,
      };
    });
    const bytes = JSON.stringify(manifest) + '\n';
    const fingerprint = digest(bytes);
    // Publish the separate manifest only after the source database has closed.
    await writeFile(join(evidence, fingerprint + '.json'), bytes, exclusive);
    console.log('Synthetic handoff prepared. Retain this verification command separately.');
    console.log('npm run recovery:verify -- ' + fingerprint);
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
}
async function verify(fingerprint) {
  assert.match(fingerprint, /^[a-f0-9]{64}$/);
  await directory('.local');
  await directory(evidence);
  await directory(storage);
  const path = join(evidence, fingerprint + '.json');
  assert.ok((await lstat(path)).isFile());
  const bytes = await readFile(path);
  assert.equal(digest(bytes), fingerprint);
  const manifest = JSON.parse(bytes);
  assert.ok([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].includes(manifest.version));
  assert.equal(Object.hasOwn(manifest, 'signouts'), manifest.version >= 15);
  if (manifest.version >= 15) assert.match(manifest.signouts, /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(manifest, 'queue'), manifest.version >= 14);
  if (manifest.version >= 14) assert.match(manifest.queue, /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(manifest, 'pilot'), manifest.version >= 13);
  if (manifest.version >= 13) assert.match(manifest.pilot, /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(manifest, 'reviewLinks'), manifest.version >= 12);
  if (manifest.version >= 12) assert.match(manifest.reviewLinks, /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(manifest, 'enrollments'), manifest.version >= 11);
  if (manifest.version >= 11) assert.match(manifest.enrollments, /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(manifest, 'clocks'), manifest.version >= 10);
  if (manifest.version >= 10) assert.match(manifest.clocks, /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(manifest, 'services'), manifest.version >= 9);
  if (manifest.version >= 9) assert.match(manifest.services, /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(manifest, 'comparison'), manifest.version >= 7);
  if (manifest.version >= 7) assert.match(manifest.comparison, /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(manifest, 'followUp'), manifest.version >= 6);
  if (manifest.version >= 6) assert.match(manifest.followUp, /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(manifest, 'dispatch'), manifest.version >= 5);
  if (manifest.version >= 5) assert.match(manifest.dispatch, /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(manifest, 'review'), manifest.version >= 4);
  if (manifest.version >= 4) assert.match(manifest.review, /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(manifest, 'family'), manifest.version >= 3);
  assert.equal(Object.hasOwn(manifest, 'settlement'), manifest.version >= 2);
  if (manifest.version >= 3) assert.match(manifest.family, /^[a-f0-9]{64}$/);
  assert.match(manifest.id, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
  const folder = join(storage, manifest.id);
  await directory(folder);
  const exchange = join(folder, 'exchange');
  const dumpPath = join(folder, 'claims.dump');
  assert.ok((await lstat(dumpPath)).isFile());
  const dump = await readFile(dumpPath);
  assert.equal(digest(dump), manifest.dump);
  assert.deepEqual(await inventory(exchange), manifest.files);
  await sandbox(
    async (target) => {
      // Recheck the isolated copy before restoring anything. Never start work on
      // the retained files or use an existing application database.
      await cp(exchange, target.root, { recursive: true });
      assert.deepEqual(await inventory(target.root), manifest.files);
      archiveDatabase(
        'pg_restore',
        target.name,
        ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'],
        dump,
      );
      if (manifest.version >= 14) assert.equal(await queueDigest(target.db), manifest.queue);
      if (manifest.version >= 13)
        assert.equal(pilotDigest(await pilotSnapshot(target.db)), manifest.pilot);
      await verifyEmployerDigest(target.db, manifest.members);
      if (manifest.version >= 10) assert.equal(await clockDigest(target.db), manifest.clocks);
      if (manifest.version >= 11) assert.equal(await enrollmentDigest(target.db), manifest.enrollments);
      if (manifest.version >= 12) assert.equal(await reviewLinksDigest(target.db), manifest.reviewLinks);
      // An older handoff can predate optional employee audit fields. Upgrade only
      // the restored disposable database, leaving the original backup untouched.
      target.migrate();
      if (manifest.version >= 15) await verifySignouts(target, manifest.signouts);
      if (manifest.version >= 14) await verifyQueue(target, manifest.queue);
      const store = createLocalClaims(target.url);
      try {
        const { history } = await store.employers();
        assert.equal(history.length, 6);
        const [run] = await store.list(undefined, manifest.batch, true);
        verifySubmissions(run);
        assert.equal(
          run.claims.find((c) => c.scenario === 'professional').coverageLabel,
          'SYN-G2026',
        );
        if (manifest.version >= 9) assert.equal(await serviceDigest(target.db, store, manifest.batch), manifest.services);
        if (manifest.version >= 7)
          assert.equal(await comparisonDigest(target.db, store, manifest.batch, manifest.version), manifest.comparison);
        if (manifest.version >= 6) await verifyFollowUp(target.db, store, manifest);
        if (manifest.version >= 5)
          assert.equal(await dispatchDigest(target.db, store, manifest.batch), manifest.dispatch);
        if (manifest.version >= 4)
          assert.equal(await reviewDigest(target.db, store, manifest.batch), manifest.review);
        if (manifest.version >= 3) assert.equal(await familyDigest(target, store), manifest.family);
        if (manifest.version >= 2) {
          await resumeRemittance(target, store, manifest);
          return;
        }
        const worker = await localRuns(target.url, target.root);
        await worker.close();
        assert.deepEqual(await inventory(target.root), manifest.files);
      } finally {
        await store.close();
      }
    },
    { migrate: false },
  );
  await publish({ state: 'verified', version: manifest.version });
  if (manifest.version >= 15) console.log('Employee sign-outs matched across worker restart.');
  if (manifest.version >= 14) console.log('Failed jobs and control counters verified across restart and rollback.');
  if (manifest.version >= 13) console.log('Pilot claim and payment records matched before and after publication.');
  if (manifest.version >= 12) console.log('Review event links verified after restart.');
  if (manifest.version >= 11) console.log('Payee enrollment and revocation history verified after restart.');
  if (manifest.version >= 10) console.log('Service clock and ownership audit verified across worker restart.');
  if (manifest.version >= 9) console.log('835 review and audit verified across worker restart.');
  if (manifest.version >= 8)
    console.log('Linked reassessment and original finding verified after restart.');
  if (manifest.version >= 7)
    console.log('Signed comparison verified from both claims after restart.');
  if (manifest.version >= 6)
    console.log(
      'Benefits follow-up, transfers and duplicate prevention verified across worker restart.',
    );
  if (manifest.version >= 5)
    console.log('Four bank instructions and Finance review verified across worker restart.');
  if (manifest.version >= 4)
    console.log(
      'Open Pricing escalation, evidence and audit history verified across worker restart.',
    );
  if (manifest.version >= 3)
    console.log(
      'Separate family identities, duplicate receipt and 12 mixed claims verified across pages.',
    );
  if (manifest.version >= 2)
    console.log(
      'One simulated $125 settlement and one resumed 835 verified across worker restart.',
    );
  console.log(
    'Verified synthetic restore · 14 submissions · 6 employer revisions · archive and membership matched.',
  );
}

async function publish(outcome) {
  const folder = '.local/recovery-status';
  await mkdir('.local', { recursive: true });
  await directory('.local');
  await mkdir(folder, { recursive: true });
  await directory(folder);
  const result = RecoveryStatus.parse({ ...outcome, checkedAt: new Date().toISOString() });
  const tmp = join(folder, randomUUID() + '.tmp');
  await writeFile(tmp, JSON.stringify(result) + '\n', { ...exclusive, mode: 0o644 });
  await rename(tmp, join(folder, 'latest.json'));
}

try {
  const [action, fingerprint, ...extra] = process.argv.slice(2);
  const [prepareAction, verifyAction] = recoveryActions;
  if (action === prepareAction && fingerprint === undefined) await prepare();
  else if (action === verifyAction && fingerprint && !extra.length) await verify(fingerprint);
  else throw Error('Invalid arguments');
} catch {
  if (process.argv[2] === 'verify')
    await publish({ state: 'failed' }).catch(() =>
      console.error('Could not update local drill status.'),
    );
  console.error(
    'Recovery check failed. Preserve the original backup and verify the retained fingerprint, archive and local PostgreSQL service.',
  );
  process.exitCode = 1;
}
