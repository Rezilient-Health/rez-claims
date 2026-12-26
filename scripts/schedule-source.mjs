import assert from 'node:assert/strict';
import { randomUUID, createHash, generateKeyPairSync, sign } from 'node:crypto';
import { Schedule } from '@rez-claims/contracts';
import { route } from './submission-fixtures.mjs';
import { createScheduleTasks, createScheduleStore } from '@rez-claims/db';
import { policy, library, schedule } from './schedule-task-fixtures.mjs';
import { browserSandbox } from './lab-db.mjs';

export async function checkScheduleSource() {
  await browserSandbox(async ({ db, url }) => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const source = Buffer.from('Synthetic source version one');
    const proposal = Schedule.parse({
      ...schedule,
      status: 'PROPOSED',
      signedBy: null,
      sourceSha256: createHash('sha256').update(source).digest('hex'),
    });
    const proof = (s, key = privateKey) => ({
      source,
      signature: sign(
        null,
        Buffer.from('rez-claims/proposal/v1\n' + JSON.stringify(Schedule.parse(s))),
        key,
      ),
    });
    assert.throws(() => createScheduleStore(url), /SOURCE_KEY_REQUIRED/);
    const store = createScheduleStore(url, publicKey);
    const fixture = createScheduleStore(url, 'synthetic-fixtures');
    const tasks = [];
    const workspace = (key) => {
      const task = createScheduleTasks(url, library, undefined, undefined, undefined, key);
      tasks.push(task);
      return task.workspace({
        profiles: [{ ...policy, sourceSha256: proposal.sourceSha256 }],
        route,
        readVerifiedArchive: async () => null,
      });
    };
    const load = (s) => store.importProposal(s, proof(s));
    try {
      const cert = proof(proposal);
      await assert.rejects(store.importProposal(proposal), /SOURCE_PROOF_REQUIRED/);
      await assert.rejects(fixture.importProposal(proposal, cert), /SOURCE_KEY_REQUIRED/);
      await assert.rejects(
        store.importProposal(proposal, { ...cert, source: Buffer.from('Changed') }),
        /SOURCE_CHANGED/,
      );
      await assert.rejects(
        store.importProposal(proposal, proof(proposal, generateKeyPairSync('ed25519').privateKey)),
        /INVALID_SOURCE_SIGNATURE/,
      );
      await assert.rejects(
        store.importProposal({ ...proposal, version: 'OTHER' }, cert),
        /INVALID_SOURCE_SIGNATURE/,
      );
      const [line] = proposal.entries;
      const pair = (a, b) => ({
        ...proposal,
        entries: [
          { ...line, ...a },
          { ...line, ...b, id: 'SECOND' },
        ],
      });
      await assert.rejects(load(pair({}, {})), /DUPLICATE_TERM/);
      await assert.rejects(
        load(pair({ codeEnd: '99215' }, { codeStart: '99215', codeEnd: '99216' })),
        /OVERLAPPING_TERMS/,
      );
      for (const change of [
        { setting: 'OTHER' },
        { rateCents: 1.5 },
        { codeEnd: '9' },
        { modifiers: ['25', '25'] },
      ]) {
        await assert.rejects(
          store.importProposal({ ...proposal, entries: [{ ...line, ...change }] }, cert),
          /INVALID_SCHEDULE/,
        );
      }
      await assert.rejects(
        store.importProposal({ ...proposal, effectiveThrough: '2025-01-01' }, cert),
        /INVALID_SCHEDULE/,
      );
      assert.equal((await db.query('SELECT * FROM fee_schedules')).rowCount, 0);
      const [id, replay] = await Promise.all([load(proposal), load(proposal)]);
      assert.equal(id, replay);
      assert.equal(
        (
          await db.query(
            'SELECT * FROM schedule_sources s JOIN audit_events a ON a.id=s.event_id WHERE a.entity_id=s.schedule_id',
          )
        ).rowCount,
        1,
      );
      assert.equal(await store.effectiveSigned(proposal.effectiveFrom), null);
      await assert.rejects(db.query('DELETE FROM schedule_sources'), /immutable/);
      await assert.rejects(db.query('DELETE FROM fee_schedule_entries'), /immutable/);
      await assert.rejects(db.query('UPDATE fee_schedule_entries SET rate_cents=1'), /immutable/);
      await assert.rejects(db.query("UPDATE fee_schedules SET version='OTHER'"), /immutable/);
      await assert.rejects(load({ ...proposal, sourceDocRef: 'OTHER' }), /VERSION_CONFLICT/);
      await db.query("UPDATE fee_schedules SET status='SIGNED',signed_by='SYN-OWNER'");
      assert.equal((await store.effectiveSigned(proposal.effectiveFrom)).id, id);
      const admin = {
        role: 'admin',
        employeeId: randomUUID(),
        workspaceKey: randomUUID(),
        expiresAt: Date.now() + 240000,
      };
      const managed = workspace(publicKey);
      const cmd = {
        action: 'ACTIVATE',
        previous: 0,
        confirmed: true,
        fingerprint: (await managed.inbox(admin)).choices[0].fingerprint,
      };
      const activate = (w) => w.command(admin, cmd);
      await assert.rejects(activate(workspace()), /SOURCE_KEY_REQUIRED/);
      await assert.rejects(
        activate(workspace(generateKeyPairSync('ed25519').publicKey)),
        /INVALID_SOURCE_SIGNATURE/,
      );
      await assert.rejects(fixture.effectiveSigned(proposal.effectiveFrom), /SOURCE_KEY_REQUIRED/);
      await assert.rejects(db.query('DELETE FROM schedule_source_orders'), /immutable/);
      await db.query(
        'ALTER TABLE schedule_source_orders DISABLE TRIGGER retain_schedule_source_order',
      );
      try {
        await db.query('DELETE FROM schedule_source_orders');
      } finally {
        await db.query(
          'ALTER TABLE schedule_source_orders ENABLE TRIGGER retain_schedule_source_order',
        );
      }
      await assert.rejects(activate(managed), /SOURCE_ORDER_REQUIRED/);
      assert.deepEqual(await Promise.all([load(proposal), load(proposal)]), [id, id]);
      assert.equal((await db.query('SELECT * FROM schedule_source_orders')).rowCount, 1);
      // A partial restore can disagree with the attestation despite retaining
      // both stored digests. Exercise the read path without a fresh import.
      const rate = proposal.entries[0];
      const updateRate = (value) =>
        db.query(
          'UPDATE fee_schedule_entries SET rate_cents=$1 WHERE schedule_id=$2 AND entry_id=$3',
          [value, id, rate.id],
        );
      await db.query('ALTER TABLE fee_schedule_entries DISABLE TRIGGER protect_rate_source');
      try {
        await updateRate(rate.rateCents + 1);
        await assert.rejects(activate(managed), /PROPOSAL_CHANGED/);
        await assert.rejects(store.effectiveSigned(proposal.effectiveFrom), /PROPOSAL_CHANGED/);
      } finally {
        await updateRate(rate.rateCents);
        await db.query('ALTER TABLE fee_schedule_entries ENABLE TRIGGER protect_rate_source');
      }
      assert.deepEqual(await Promise.all([load(proposal), load(proposal)]), [id, id]);
      assert.equal((await store.effectiveSigned(proposal.effectiveThrough)).signed_by, 'SYN-OWNER');
      await assert.rejects(load({ ...proposal, sourceDocRef: 'REVISED' }), /VERSION_CONFLICT/);
      await activate(managed);
      const other = { ...pair({}, { modifiers: ['25'] }), version: 'OTHER' };
      await load(other);
      await db.query(
        "UPDATE fee_schedules SET status='SIGNED',signed_by='SYN-OWNER' WHERE version='OTHER'",
      );
      await assert.rejects(store.effectiveSigned(proposal.effectiveThrough), /AMBIGUOUS_SCHEDULE/);
      await db.query("UPDATE fee_schedules SET status='SUPERSEDED' WHERE id=$1", [id]);
      assert.equal(await load(proposal), id);
      assert.equal((await store.effectiveSigned(proposal.effectiveThrough)).version, 'OTHER');
      const retained = await db.query(
        `SELECT f.status, f.signed_by, a.action FROM fee_schedules f
          JOIN audit_events a ON a.entity_id=f.id WHERE f.id=$1`,
        [id],
      );
      assert.deepEqual(retained.rows, [
        { status: 'SUPERSEDED', signed_by: 'SYN-OWNER', action: 'PROPOSAL_IMPORTED' },
      ]);
    } finally {
      await Promise.all([store.close(), fixture.close(), ...tasks.map((task) => task.close())]);
    }
  });
}
