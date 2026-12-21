import {prepareServiceRecovery} from './service-clock-backup.mjs';
import { employerDigest, verifyEmployerDigest } from './employer-backup.mjs';
import { pilotEvidence } from '@rez-claims/domain/review-readiness';
import { paymentRegister, registerCSV, bankReferences } from '@rez-claims/contracts';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { sandbox, archiveDatabase, stageTransfer } from './recovery-lab.mjs';
import { cp, readFile, readdir, rename, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createLocalClaims } from '@rez-claims/db';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { stage } from './contention.mjs';

const hash = (data) => createHash('sha256').update(data).digest('hex');
async function files(root) {
  const result = {};
  for (const key of (await readdir(root, { recursive: true, withFileTypes: true })).filter((f) =>
    f.isFile(),
  )) {
    const path = join(key.parentPath, key.name);
    result[path.slice(root.length)] = hash(await readFile(path));
  }
  return result;
}
await sandbox(async (source) => {
  // Only the generated source database has a non-UTC server default.
  assert.match(source.name, /^claims_drill_[a-f0-9]{32}$/);
  await source.db.query('ALTER DATABASE ' + source.name + " SET timezone TO 'America/Denver'");
  const { id, command, before } = await stage(source, 1, async ({ store, rows, ids }) => {
    const row = rows[0];
    await store.command({ action: 'approve', id: row.id, version: row.version++ });
    await store.operate({
      action: 'group',
      batch: ids[0],
      total: 12500,
      items: [{ id: row.id, version: row.version++ }],
    });
    await store.command({ action: 'initiate', id: row.id, version: row.version++ });
    const command = {
      action: 'settle',
      id: row.id,
      version: row.version,
      bankReference: randomUUID(),
      confirmedCents: 12500,
    };
    await store.command(command);
    const [run] = await store.list(undefined, ids[0]);
    const facility = run.claims.find((c) => c.scenario === 'facility');
    await store.command({ action: 'approve', id: facility.id, version: facility.version });
    await stageTransfer(store, row.personId);
    const [before] = await store.list(undefined, ids[0]);
    assert.equal(before.claims.find((c) => c.id === row.id).remit, 'READY');
    return { id: ids[0], command, before };
  });
  const clock = await source.db.query(
    'SELECT abs(extract(epoch from created_at-now())) < 300 AS current FROM local_batches WHERE id=$1',
    [id],
  );
  assert.equal(clock.rows[0].current, true, 'Stored run time should agree with database time');
  const verifyServiceRecovery = await prepareServiceRecovery(source);
  // Source is quiescent. Capture the database and the corresponding filesystem together.
  const dump = archiveDatabase('pg_dump', source.name, ['-Fc', '--no-owner', '--no-acl']);
  const fingerprint = hash(dump);
  const expectedDirectory = await employerDigest(source.db);
  const manifest = await files(source.root);
  assert.equal(Object.keys(manifest).filter((k) => k.includes('/archive/')).length, 14);
  await sandbox(
    async (target) => {
      assert.equal(hash(dump), fingerprint);
      archiveDatabase(
        'pg_restore',
        target.name,
        ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'],
        dump,
      );
      await cp(source.root, target.root, { recursive: true });
      assert.deepEqual(await files(target.root), manifest);
      await verifyEmployerDigest(target.db, expectedDirectory);
      await verifyServiceRecovery(target);
      const enrollment = (
        await target.db.query(
          "SELECT id FROM local_employer_history WHERE group_code='SYN-G2026' AND revision=2",
        )
      ).rows[0].id;
      for (const changes of [
        [
          ['DELETE FROM audit_events WHERE entity_id=$1', enrollment],
          ['DELETE FROM local_employer_history WHERE id=$1', enrollment],
        ],
        [
          [
            "UPDATE local_employer_history SET change=change || jsonb_build_object('start','2026-01-02') WHERE id=$1",
            enrollment,
          ],
        ],
        [['UPDATE local_claims SET person_id=NULL WHERE id=$1', command.id]],
        [["UPDATE audit_events SET at=at + interval '1 second' WHERE entity_id=$1", enrollment]],
      ]) {
        await target.db.query('BEGIN');
        try {
          for (const [sql, id] of changes)
            assert.equal((await target.db.query(sql, [id])).rowCount, 1);
          await assert.rejects(
            verifyEmployerDigest(target.db, expectedDirectory),
            /EMPLOYER_BACKUP_MISMATCH/,
          );
        } finally {
          await target.db.query('ROLLBACK');
        }
        await verifyEmployerDigest(target.db, expectedDirectory);
      }
      console.log(
        'Employer backup detected paired enrollment loss, shifted service period, detached person and altered audit time.',
      );
      // Only the disposable target is perturbed. Keep its original copy intact.
      const checkBlocked = async () => {
        await assert.rejects(localRuns(target.url, target.root), {
          message: 'LOCAL_ARCHIVE_PREFLIGHT_FAILED',
        });
        assert.equal(
          (
            await target.db.query(
              "SELECT count(*)::int n FROM local_documents WHERE kind='835' AND sent_at IS NOT NULL",
            )
          ).rows[0].n,
          0,
        );
      };
      for (const state of ['REJECTED', 'APPROVED']) {
        const receipt = before.claims.find((c) => c.claim === state).receipt;
        const { sha256 } = (
          await target.db.query('SELECT sha256 FROM inbound_files WHERE receipt_id=$1', [receipt])
        ).rows[0];
        const path = join(target.root, 'rehearsal', 'archive', sha256 + '.bin');
        const saved = join(target.root, sha256 + '.saved');
        await rename(path, saved);
        await checkBlocked();
        const corrupted = await readFile(saved);
        corrupted[0] ^= 1;
        await writeFile(path, corrupted, { flag: 'wx' });
        await checkBlocked();
        assert.deepEqual(await readFile(path), corrupted);
        await rename(path, saved + '.fault');
        await rename(saved, path);
        await unlink(saved + '.fault');
        await target.db.query('UPDATE inbound_files SET size=size+1 WHERE receipt_id=$1', [
          receipt,
        ]);
        await checkBlocked();
        await target.db.query('UPDATE inbound_files SET size=size-1 WHERE receipt_id=$1', [
          receipt,
        ]);
      }
      assert.deepEqual(await files(target.root), manifest);
      console.log(
        'Worker startup rejected missing, same-size altered and size-mismatched archives on approved and rejected claims.',
      );
      const restored = createLocalClaims(target.url);
      const worker = await localRuns(target.url, target.root);
      try {
        const current = async () => (await restored.list(undefined, id))[0];
        const normalize = (batch) => ({
          ...batch,
          claims: batch.claims.slice().sort((a, b) => a.id.localeCompare(b.id)),
        });
        assert.deepEqual(normalize(await current()), normalize(before));
        const trace = before.claims
          .find((c) => c.id === command.id)
          .events.find((e) => e.action === 'RESERVE').evidence_ref;
        assert.ok(trace);
        assert.equal(
          (
            await target.db.query('SELECT total FROM local_reservation_groups WHERE trace=$1', [
              trace,
            ])
          ).rows[0].total,
          12500,
        );
        const report = await restored.registeredReport(id);
        assert.equal(report.ledgerNet, 12500);
        assert.equal(report.groups.find((g) => g.group === 'SYN-G2026').totals.net, 12500);
        const [labeled] = await restored.list(undefined, id, true);
        assert.equal(labeled.claims.find((c) => c.id === command.id).coverageLabel, 'SYN-G2026');
        assert.equal((await restored.employers()).history.length, 6);
        const facility = before.claims.find((c) => c.scenario === 'facility');
        assert.equal(facility.events.find((e) => e.action === 'APPROVE').consumedAt, null);
        const reserve = { action: 'reserve', id: facility.id, version: facility.version };
        // Damage only the disposable restore. Retain values from the verified snapshot.
        const pending = (await restored.unsent()).find(
          (d) => d.kind === '835' && d.claim_id === command.id,
        );
        assert.ok(pending);
        // Simulate a partial snapshot with no remaining local remittance markers.
        const checkRemit = async (expected) => {
          const snapshot = await current();
          const result = pilotEvidence(snapshot).find((r) => r.c?.id === command.id);
          assert.equal(result.status, 'Passed');
          assert.equal(!!result.c.responseIssue, expected);
          assert.equal(result.issues.includes('Verify the 835 response'), expected);
          const work = await restored.worklist({ kind: 'REMITTANCE_MISMATCH' });
          assert.equal(work.total, Number(expected));
          if (expected) assert.equal(work.items[0].claim, command.id);
          assert.equal(
            (await restored.alerts({ batch: id })).rows.some(
              (row) => row.claim === command.id && row.kind === 'Remittance mismatch',
            ),
            expected,
          );
          assert.equal(
            !!(await restored.overview()).rows.find((row) => row.id === command.id).responseIssue,
            expected,
          );
        };
        await checkRemit(false);
        await target.db.query(
          'CREATE TEMP TABLE saved_pending AS SELECT * FROM local_documents WHERE id=$1',
          [pending.id],
        );
        assert.equal(
          (await target.db.query('DELETE FROM local_documents WHERE id=$1', [pending.id])).rowCount,
          1,
        );
        await target.db.query("UPDATE local_claims SET remit_state='NONE' WHERE id=$1", [
          command.id,
        ]);
        await checkRemit(true);
        await worker.tick();
        assert.equal(
          (await current()).claims
            .find((c) => c.id === command.id)
            .documents.some((d) => d.kind === '835'),
          false,
        );
        await target.db.query('INSERT INTO local_documents SELECT * FROM saved_pending');
        await target.db.query("UPDATE local_claims SET remit_state='READY' WHERE id=$1", [
          command.id,
        ]);
        await checkRemit(false);
        console.log('Missing 835 detected from payment state without issuing a replacement.');
        const { schedule, roster } = facility.review;
        const snapshot = (
          await target.db.query(
            "SELECT r.source_hash,e.rate_cents FROM roster_snapshots r CROSS JOIN fee_schedule_entries e WHERE r.id=$1 AND e.schedule_id=$2 AND e.entry_id='SYN-1'",
            [roster, schedule],
          )
        ).rows[0];
        const rate = (value) =>
          target.db.query(
            "UPDATE fee_schedule_entries SET rate_cents=$2 WHERE schedule_id=$1 AND entry_id='SYN-1'",
            [schedule, value],
          );
        const rosterHash = (value) =>
          target.db.query('UPDATE roster_snapshots SET source_hash=$2 WHERE id=$1', [
            roster,
            value,
          ]);
        for (const [change, original, damaged, kind, error] of [
          [
            rate,
            snapshot.rate_cents,
            snapshot.rate_cents + 1,
            'Schedule mismatch',
            /SCHEDULE_CHANGED/,
          ],
          [rosterHash, snapshot.source_hash, '0'.repeat(64), 'Roster mismatch', /ROSTER_CHANGED/],
        ]) {
          assert.equal((await change(damaged)).rowCount, 1);
          const alerts = await restored.alerts({ batch: id });
          assert.equal(alerts.total, 11);
          assert.ok(alerts.rows.every((row) => row.kind === kind));
          await assert.rejects(restored.command(reserve), error);
          await assert.rejects(restored.verifyOutbound(pending), error);
          await assert.rejects(
            restored.sent(pending.id, hash(JSON.stringify(pending.payload))),
            error,
          );
          assert.deepEqual(await files(target.root), manifest);
          assert.equal((await change(original)).rowCount, 1);
          assert.equal((await restored.alerts({ batch: id })).total, 0);
          assert.deepEqual(normalize(await current()), normalize(before));
        }
        console.log(
          'Restored rate and roster faults blocked reservation and 835 publication. Original approvals and files survived recovery.',
        );
        await restored.command(reserve);
        await assert.rejects(restored.command(reserve), /STALE/);
        const reserved = (await current()).claims.find((c) => c.id === facility.id);
        assert.ok(reserved.events.find((e) => e.action === 'APPROVE').consumedAt);
        assert.equal(reserved.events.filter((e) => e.action === 'RESERVE').length, 1);
        await restored.command(command);
        await assert.rejects(restored.command({ ...command, bankReference: randomUUID() }));
        // A file can disappear after a successful startup but before the first 835.
        const input = join(
          target.root,
          'rehearsal',
          'archive',
          before.claims.find((c) => c.id === command.id).submission.source.sha256 + '.bin',
        );
        const held = join(target.root, 'held-input');
        await rename(input, held);
        await worker.tick();
        await worker.tick();
        assert.equal((await current()).claims.find((c) => c.id === command.id).remit, 'READY');
        assert.equal((await restored.unsent()).filter((d) => d.id === pending.id).length, 1);
        await assert.rejects(
          readFile(join(target.root, 'rehearsal', 'outbound', pending.id + '.json')),
          { code: 'ENOENT' },
        );
        await rename(held, input);
        await worker.tick();
        await worker.tick();
        const claim = (await current()).claims.find((c) => c.id === command.id);
        assert.equal(claim.remit, 'SENT');
        assert.equal(claim.events.filter((e) => e.action === 'SETTLE').length, 1);
        assert.equal(claim.documents.filter((d) => d.kind === '835').length, 1);
        assert.equal(
          Object.keys(await files(target.root)).length,
          Object.keys(manifest).length + 1,
        );
        const {
          rows: [counts],
        } = await target.db.query(
          'SELECT (SELECT count(*)::int FROM inbound_files) receipts,(SELECT count(*)::int FROM claim_jobs) jobs',
        );
        assert.deepEqual(counts, { receipts: 14, jobs: 11 });
        console.log(
          'Restore verified: 14 receipts, 11 jobs, matching archived bytes, one settlement and one resumed 835.',
        );
      } finally {
        await worker.close();
        await restored.close();
      }
    },
    { migrate: false },
  );
});

// Interrupt only the disposable database, after the first two claims commit.
await sandbox(async ({ url, root, db }) => {
  const id = randomUUID();
  const store = createLocalClaims(url);
  let worker = await localRuns(url, root);
  try {
    await db.query(
      "ALTER TABLE local_claims ADD CONSTRAINT rehearsal_stop CHECK(scenario <> 'multi-line')",
    );
    await store.command({ action: 'start', id, trigger: 'SETTLEMENT' }, 'admin');
    await worker.tick();
    await worker.tick();
    const current = async () => (await store.list(undefined, id))[0];
    const stopped = await current();
    assert.equal(stopped.problem, 'WORKER_FAILED');
    assert.equal(stopped.failureStage, 'LINK_CLAIM');
    assert.equal(stopped.claims.length, 2);
    await worker.close();
    worker = await localRuns(url, root);
    await db.query('ALTER TABLE local_claims DROP CONSTRAINT rehearsal_stop');
    await assert.rejects(store.command({ action: 'retry', id }, 'reviewer'), /ROLE_DENIED/);
    await store.command({ action: 'retry', id }, 'admin');
    await worker.tick();
    await worker.tick();
    const recovered = await current();
    assert.equal(recovered.ready, true);
    assert.equal(recovered.failureStage, null);
    assert.equal(recovered.claims.length, 14);
    for (const c of stopped.claims)
      assert.equal(recovered.claims.find((row) => row.id === c.id).receipt, c.receipt);
    const { rows } = await db.query(
      "SELECT action FROM audit_events WHERE entity_id=$1 AND action LIKE 'STOPPED_AT_%'",
      [id],
    );
    assert.deepEqual(rows, [{ action: 'STOPPED_AT_LINK_CLAIM' }]);
    const {
      rows: [counts],
    } = await db.query(
      'SELECT (SELECT count(*)::int FROM inbound_files) receipts,(SELECT count(*)::int FROM claim_jobs) jobs',
    );
    assert.deepEqual(counts, { receipts: 14, jobs: 11 });
    console.log(
      'Recovered after two claims with original receipt IDs, one audited failure stage and 11 jobs.',
    );
  } finally {
    await worker.close();
    await store.close();
  }
});

// Restore a broken two-claim group alongside an independent pending 835.
// Fault injection and reversal are confined to the disposable databases.
await sandbox(async (source) => {
  const { batch, grouped, independent, trace, docs } = await stage(
    source,
    1,
    async ({ store, ids: [batch] }) => {
      const [run] = await store.list(undefined, batch);
      const scenario = (name) => run.claims.find((c) => c.scenario === name);
      const grouped = [scenario('professional'), scenario('facility')];
      const independent = scenario('multi-line');
      const command = async (row, action, extra = {}) =>
        store.command(
          { id: row.id, version: row.version++, action, ...extra },
          action === 'approve' ? 'reviewer' : 'finance',
        );
      for (const row of grouped) await command(row, 'approve');
      await store.operate({
        action: 'group',
        batch,
        total: 52500,
        items: grouped.map((r) => ({ id: r.id, version: r.version++ })),
      });
      await command(independent, 'approve');
      await command(independent, 'reserve');
      for (const row of [...grouped, independent]) {
        await command(row, 'initiate');
        await command(row, 'settle', {
          confirmedCents: row.review.total,
          bankReference: randomUUID(),
        });
      }
      const docs = (await store.unsent()).filter((d) => d.kind === '835');
      assert.equal(docs.length, 3);
      for (const doc of docs) await store.verifyOutbound(doc);
      const trace = (await store.list(undefined, batch))[0].reservationGroups[0].trace;
      await source.db.query(
        "UPDATE local_events SET evidence_ref=NULL WHERE action='RESERVE' AND claim_id=$1",
        [grouped[1].id],
      );
      return { batch, grouped, independent, trace, docs };
    },
  );
  const dump = archiveDatabase('pg_dump', source.name, ['-Fc', '--no-owner', '--no-acl']);
  await sandbox(
    async (target) => {
      archiveDatabase(
        'pg_restore',
        target.name,
        ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'],
        dump,
      );
      await cp(source.root, target.root, { recursive: true });
      const store = createLocalClaims(target.url);
      let worker = await localRuns(target.url, target.root);
      const file = (doc) => join(target.root, 'rehearsal', 'outbound', doc.id + '.json');
      const docFor = (row) => docs.find((d) => d.claim_id === row.id);
      const checks = () => store.worklist({ kind: 'RESERVATION_MISMATCH' });
      const audit = async (doc, action) =>
        (
          await target.db.query(
            "SELECT count(*)::int n FROM audit_events WHERE entity='local_document' AND entity_id=$1 AND action=$2",
            [doc.id, action],
          )
        ).rows[0].n;
      try {
        assert.equal((await checks()).total, 2);
        const first = docFor(grouped[0]);
        await assert.rejects(
          store.sent(first.id, hash(JSON.stringify(first.payload))),
          /INVALID_GROUP_TRACE/,
        );
        await assert.rejects(store.registeredReport(batch), /INVALID_GROUP_TRACE/);
        await worker.tick();
        await worker.close();
        worker = await localRuns(target.url, target.root);
        await worker.tick();
        const waiting = (await store.list(undefined, batch))[0];
        assert.equal(waiting.reservationGroups[0].verified, false);
        const pilotMembers = (run) => pilotEvidence(run).filter((r) => r.reservation);
        const disputed = pilotMembers(waiting);
        assert.equal(disputed.length, 2);
        for (const member of disputed) {
          assert.deepEqual(member.reservation, { verified: false });
          assert.ok(member.issues.includes('Check the payment batch'));
        }
        const unaffected = pilotEvidence(waiting).find((r) => r.c?.id === independent.id);
        assert.equal(unaffected.reservation, null);
        assert.equal(unaffected.next, 'Await 835 response');
        for (const row of grouped) {
          const doc = docFor(row);
          await assert.rejects(readFile(file(doc)), { code: 'ENOENT' });
          assert.equal(await audit(doc, 'PUBLICATION_FAILED'), 1);
          assert.equal(await audit(doc, 'LOCAL_PUBLICATION'), 0);
          const claim = waiting.claims.find((c) => c.id === row.id);
          assert.equal(claim.remit, 'READY');
          assert.equal(claim.payment, 'SETTLED');
          assert.ok(claim.documents.find((d) => d.id === doc.id).failed);
        }
        assert.equal(await audit(docFor(independent), 'LOCAL_PUBLICATION'), 1);
        assert.deepEqual(
          JSON.parse(await readFile(file(docFor(independent)))),
          docFor(independent).payload,
        );
        // Undo only the deliberate fault from this drill using the known original trace.
        const fixed = await target.db.query(
          "UPDATE local_events SET evidence_ref=$1 WHERE claim_id=$2 AND action='RESERVE' AND evidence_ref IS NULL",
          [trace, grouped[1].id],
        );
        assert.equal(fixed.rowCount, 1);
        assert.equal((await checks()).total, 0);
        await worker.tick();
        await worker.tick();
        assert.equal((await store.unsent()).length, 0);
        const recovered = (await store.list(undefined, batch))[0];
        assert.equal(recovered.reservationGroups[0].verified, true);
        const members = pilotMembers(recovered);
        assert.equal(members.length, 2);
        for (const member of members) {
          assert.deepEqual(member.reservation, { verified: true, number: 1, claims: 2, approvedCents: 52500 });
          assert.equal(member.next, 'Await 835 response');
        }
        for (const doc of docs) {
          const c = recovered.claims.find((c) => c.id === doc.claim_id);
          assert.equal(c.remit, 'SENT');
          const saved = c.documents.find((d) => d.id === doc.id);
          assert.ok(saved.sent && !saved.failed);
          assert.equal(hash(await readFile(file(doc))), saved.sha256);
          assert.equal(saved.sha256, hash(JSON.stringify(doc.payload)));
          assert.equal(await audit(doc, 'LOCAL_PUBLICATION'), 1);
          for (const action of ['RESERVE', 'INITIATE', 'SETTLE', 'REMITTANCE_SENT'])
            assert.equal(c.events.filter((e) => e.action === action).length, 1);
        }
        assert.equal((await store.registeredReport(batch)).ledgerNet, 67500);
        console.log(
          'Restored broken trace held two 835s across restart. Independent delivery continued and all three published exactly once after fixture recovery.',
        );
      } finally {
        await worker.close();
        await store.close();
      }
    },
    { migrate: false },
  );
});

// Preserve a corrected settlement, a reconciled payment and a post-reconciliation
// return across an actual dump/restore. Replay only the original synthetic commands.
await sandbox(async (source) => {
  const { batch, postings, reversal, before } = await stage(
    source,
    1,
    async ({ store, worker, ids: [batch] }) => {
      const read = async () => (await store.list(undefined, batch))[0];
      const initial = await read();
      const postings = [];
      for (const [name, cents] of [
        ['professional', 12500],
        ['facility', 40000],
      ]) {
        const claim = initial.claims.find((row) => row.scenario === name);
        const command = async (action, extra = {}) => {
          const input = { action, id: claim.id, version: claim.version++, ...extra };
          await store.command(input, action === 'approve' ? 'reviewer' : 'finance');
          if (action === 'settle') postings.push(input);
        };
        for (const action of ['approve', 'reserve', 'initiate']) await command(action);
        if (name === 'professional')
          await command('settle', { confirmedCents: 12499, bankReference: randomUUID() });
        await command('settle', { confirmedCents: cents, bankReference: randomUUID() });
      }
      await worker.tick();
      for (const row of (await read()).claims.filter((c) => c.payment === 'SETTLED')) {
        const doc = row.documents.find((d) => d.kind === '835');
        assert.ok(doc.sent);
        await store.command(
          {
            id: row.id,
            version: row.version,
            action: 'acknowledge',
            documentId: doc.id,
            response: '999_ACCEPTED',
          },
          'admin',
        );
        await store.command(
          { id: row.id, version: row.version + 1, action: 'reconcile' },
          'finance',
        );
      }
      const returned = (await read()).claims.find((c) => c.scenario === 'facility');
      assert.equal(returned.payment, 'RECONCILED');
      const reversal = {
        action: 'return_payment',
        id: returned.id,
        version: returned.version,
        reference: randomUUID(),
      };
      await store.operate(reversal);
      return { batch, postings, reversal, before: await read() };
    },
  );
  const dump = archiveDatabase('pg_dump', source.name, ['-Fc', '--no-owner', '--no-acl']);
  const manifest = await files(source.root);
  await sandbox(
    async (target) => {
      archiveDatabase(
        'pg_restore',
        target.name,
        ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'],
        dump,
      );
      await cp(source.root, target.root, { recursive: true });
      const restored = createLocalClaims(target.url);
      let worker;
      try {
        worker = await localRuns(target.url, target.root);
        const check = async () => {
          const [current] = await restored.list(undefined, batch);
          const pilot = pilotEvidence(current);
          assert.deepEqual(pilot, pilotEvidence(before));
          assert.equal(pilot.filter((row) => row.status === 'Passed').length, 14);
          assert.equal(pilot.filter((row) => row.next === 'Reconciled').length, 1);
          assert.equal(pilot.find((row) => row.scenario === 'professional').next, 'Reconciled');
          assert.deepEqual(pilot.find((row) => row.scenario === 'facility').issues, [
            'Review bank return',
          ]);
          const register = paymentRegister(current);
          assert.equal(register.approved, 52500);
          assert.equal(register.paid, 12500);
          assert.equal(register.outstanding, 40000);
          assert.equal(register.unmatched, 0);
          assert.equal(
            register.rows.find((r) => r.scenario === 'professional').verification,
            'Verified',
          );
          assert.equal(
            register.rows.find((r) => r.scenario === 'facility').verification,
            'Returned',
          );
          assert.equal(registerCSV(register), registerCSV(paymentRegister(before)));
          assert.equal((await restored.registeredReport(batch)).ledgerNet, 12500);
          assert.deepEqual(
            (await restored.overview()).rows.flatMap(bankReferences).sort(),
            [...postings.map((p) => p.bankReference), reversal.reference].sort(),
          );
          const queue = await restored.worklist({ kind: 'BANK_RETURN' });
          assert.equal(queue.total, 1);
          assert.equal(queue.items[0].claim, reversal.id);
          assert.equal((await restored.worklist({ kind: 'RECONCILE' })).total, 0);
          assert.equal((await restored.worklist({ kind: 'BANK_HISTORY_CONFLICT' })).total, 0);
          for (const row of current.claims.filter((c) => c.claim === 'APPROVED')) {
            const original = before.claims.find((c) => c.id === row.id);
            assert.equal(row.version, original.version);
            assert.deepEqual(row.events, original.events);
            assert.deepEqual(row.documents, original.documents);
            assert.equal(row.documents.filter((d) => d.kind === '835').length, 1);
          }
          assert.deepEqual(await files(target.root), manifest);
        };
        await check();
        // Mutate only the restored lab. Each check restores the exact field from
        // the known snapshot before continuing to the next fault.
        const paid = postings[1].id;
        for (const id of [paid, reversal.id]) {
          const setActor = (actor) =>
            target.db.query(
              "UPDATE local_events SET actor=$2 WHERE claim_id=$1 AND action='999_ACCEPTED'",
              [id, actor],
            );
          assert.equal((await setActor('unexpected')).rowCount, 1);
          const [damaged] = await restored.list(undefined, batch);
          const row = pilotEvidence(damaged).find((r) => r.c?.id === id);
          assert.equal(row.status, 'Passed');
          assert.ok(row.issues.includes('Verify the 835 response'));
          assert.notEqual(row.next, 'Reconciled');
          if (id === reversal.id) assert.ok(row.issues.includes('Review bank return'));
          await assert.rejects(restored.registeredReport(batch), /RESPONSE_EVIDENCE_MISMATCH/);
          await assert.rejects(
            restored.registeredReport(batch, { from: '2025-01-01', through: '2025-01-31' }),
            /RESPONSE_EVIDENCE_MISMATCH/,
          );
          const work = await restored.worklist({ kind: 'REMITTANCE_MISMATCH' });
          assert.equal(work.total, 1);
          assert.equal(work.items[0].claim, id);
          await assert.rejects(
            restored.command(
              {
                action: 'acknowledge',
                id,
                version: row.c.version,
                documentId: row.c.documents.find((d) => d.kind === '835').id,
                response: '999_ACCEPTED',
              },
              'admin',
            ),
            /RESPONSE_EVIDENCE_MISMATCH/,
          );
          assert.equal((await setActor('synthetic gateway')).rowCount, 1);
          await check();
        }
        console.log(
          'Restored pilot results and challenged gateway evidence checked for reconciled and returned payments.',
        );
        for (const [id, action, field, bad] of [
          [paid, 'SETTLE', 'bank_reference', null],
          [paid, 'RECONCILE', 'actor', 'unexpected'],
          [paid, 'BANK_MISMATCH', 'amount', 12500],
          [reversal.id, 'PAYMENT_RETURNED', 'actor_id', randomUUID()],
          [reversal.id, 'PAYMENT_RETURNED', 'evidence_ref', null],
          [reversal.id, 'PAYMENT_RETURNED', 'evidence_ref', postings[1].bankReference],
        ]) {
          const event = before.claims
            .find((row) => row.id === id)
            .events.find((e) => e.action === action);
          const change = (value) =>
            target.db.query(
              'UPDATE local_events SET ' + field + '=$1 WHERE claim_id=$2 AND action=$3',
              [value, id, action],
            );
          assert.equal((await change(bad)).rowCount, 1);
          const [changed] = await restored.list(undefined, batch);
          const flagged = pilotEvidence(changed).find((row) => row.c?.id === id);
          assert.ok(flagged.issues.includes('Check bank evidence'));
          assert.notEqual(flagged.next, 'Reconciled');
          const register = paymentRegister(changed);
          const work = await restored.worklist({ kind: 'BANK_HISTORY_CONFLICT' });
          assert.ok(work.items.some((item) => item.claim === id));
          assert.ok(work.items.every((item) => !item.flags.includes('RECONCILE')));
          const alerts = await restored.alerts({ batch });
          assert.ok(
            alerts.rows.some((row) => row.claim === id && row.kind === 'Bank history conflict'),
          );
          const affected = register.rows.find((r) => r.trace === id);
          assert.equal(affected.verification, 'Needs verification');
          assert.match(affected.issues, /Check bank history/);
          assert.equal(register.paid, 12500);
          if (id === paid || bad === postings[1].bankReference)
            assert.equal(register.unmatched, 12500);
          await assert.rejects(restored.registeredReport(batch), /BANK_EVIDENCE_MISMATCH/);
          await assert.rejects(
            id === paid ? restored.command(postings[1], 'finance') : restored.operate(reversal),
            /BANK_EVIDENCE_MISMATCH/,
          );
          assert.equal((await change(event[field])).rowCount, 1);
          await check();
        }
        console.log(
          'Six bank history faults held reports and replays until original evidence was restored.',
        );
        for (const cmd of postings) await restored.command(cmd, 'finance');
        await restored.operate(reversal);
        await assert.rejects(
          restored.command({ ...postings[1], bankReference: reversal.reference }, 'finance'),
          /REFERENCE_CONFLICT/,
        );
        await assert.rejects(
          restored.operate({ ...reversal, reference: postings[0].bankReference }),
          /REFERENCE_CONFLICT/,
        );
        await worker.tick();
        await check();
        console.log(
          'Corrected payment, two reconciliations and one return survived restore and replay with unchanged CSV, files and $125 net paid.',
        );
      } finally {
        await worker?.close();
        await restored.close();
      }
    },
    { migrate: false },
  );
});

// A rejected gateway reply must survive a restart separately from settlement.
// Store both release settings in one dump to challenge cross-run matching.
await sandbox(async (source) => {
  const cases = [];
  for (const trigger of ['INITIATION', 'SETTLEMENT']) {
    const early = trigger === 'INITIATION';
    cases.push(
      await stage(
        source,
        1,
        async ({ store, worker, ids: [batch] }) => {
          const read = async () => (await store.list(undefined, batch))[0];
          const initial = await read();
          for (const [scenario, confirmedCents] of [
            ['professional', 12500],
            ['facility', 40000],
          ]) {
            const claim = initial.claims.find((c) => c.scenario === scenario);
            for (const action of ['approve', 'reserve', 'initiate']) {
              await store.command(
                { action, id: claim.id, version: claim.version++ },
                action === 'approve' ? 'reviewer' : 'finance',
              );
            }
            const initiated = (await read()).claims.find((c) => c.id === claim.id);
            assert.equal(Boolean(initiated.responseIssue), false);
            assert.equal(
              initiated.documents.some((d) => d.kind === '835'),
              early,
            );
            if (!early)
              await store.command(
                {
                  action: 'settle',
                  id: claim.id,
                  version: claim.version,
                  confirmedCents,
                  bankReference: randomUUID(),
                },
                'finance',
              );
          }
          await worker.tick();
          const sent = await read();
          const reply = (scenario, response) => {
            const c = sent.claims.find((c) => c.scenario === scenario);
            const doc = c.documents.find((d) => d.kind === '835');
            assert.ok(doc.sent);
            return {
              action: 'acknowledge',
              id: c.id,
              version: c.version,
              documentId: doc.id,
              response,
            };
          };
          const rejection = reply('facility', early ? 'TA1_REJECTED' : '999_REJECTED');
          await store.command(rejection, 'admin');
          const declined = (await read()).claims.find((c) => c.id === rejection.id);
          const investigation = {
            ...rejection,
            action: 'review_rejection',
            version: declined.version,
            digest: declined.documents.find((d) => d.id === rejection.documentId).sha256,
          };
          await store.operate(investigation);
          assert.match(registerCSV(paymentRegister(await read())), /Rejection reviewed/);
          return {
            batch,
            early,
            rejection,
            pending: reply('professional', '999_ACCEPTED'),
            before: await read(),
          };
        },
        trigger,
      ),
    );
  }
  const dump = archiveDatabase('pg_dump', source.name, ['-Fc', '--no-owner', '--no-acl']);
  const manifest = await files(source.root);
  await sandbox(
    async (target) => {
      archiveDatabase(
        'pg_restore',
        target.name,
        ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'],
        dump,
      );
      await cp(source.root, target.root, { recursive: true });
      const restored = createLocalClaims(target.url);
      let worker;
      try {
        worker = await localRuns(target.url, target.root);
        await worker.tick();
        for (const { batch, early, rejection, pending, before } of cases) {
          const read = async () => (await restored.list(undefined, batch))[0];
          const other = cases.find((c) => c.batch !== batch);
          await restored.command(rejection, 'admin');
          await assert.rejects(
            restored.command({ ...rejection, response: '999_ACCEPTED' }, 'admin'),
            /CONFLICTING_RESPONSE/,
          );
          await assert.rejects(
            restored.command({ ...pending, documentId: other.pending.documentId }, 'admin'),
            /UNMATCHED_RESPONSE/,
          );
          const current = await read();
          assert.deepEqual(pilotEvidence(current), pilotEvidence(before));
          assert.equal(registerCSV(paymentRegister(current)), registerCSV(paymentRegister(before)));
          assert.equal(paymentRegister(current).paid, early ? 0 : 52500);
          const [waiting, rejected] = [pending, rejection].map((cmd) =>
            pilotEvidence(current).find((row) => row.c?.id === cmd.id),
          );
          assert.equal(waiting.next, early ? 'Confirm settlement' : 'Await 835 response');
          assert.deepEqual(rejected.issues, ['Await 835 correction instructions']);
          assert.equal(
            rejected.c.events.filter((e) => e.action.endsWith('_REJECTION_REVIEWED')).length,
            1,
          );
          await assert.rejects(
            restored.operate({
              ...rejection,
              action: 'review_rejection',
              version: rejected.c.version,
              digest: rejected.c.documents.find((d) => d.id === rejection.documentId).sha256,
            }),
            /REJECTION_REVIEW_CONFLICT/,
          );
          for (const { c } of [waiting, rejected]) {
            await assert.rejects(
              restored.command({ action: 'reconcile', id: c.id, version: c.version }, 'finance'),
            );
          }
          await restored.command(pending, 'admin');
          await restored.command(pending, 'admin');
          const after = await read();
          const accepted = pilotEvidence(after).find((row) => row.c?.id === pending.id);
          assert.equal(accepted.next, early ? 'Confirm settlement' : 'Reconcile payment');
          assert.equal(accepted.c.events.filter((e) => e.action === '999_ACCEPTED').length, 1);
          assert.deepEqual(
            after.claims.find((c) => c.id === rejection.id),
            rejected.c,
          );
          assert.equal(paymentRegister(after).paid, early ? 0 : 52500);
        }
        await worker.tick();
        assert.deepEqual(await files(target.root), manifest);
        console.log(
          'Pending and rejected replies recovered under both release settings. Cross-run replies blocked, files and settlement totals unchanged.',
        );
      } finally {
        await worker?.close();
        await restored.close();
      }
    },
    { migrate: false },
  );
});
