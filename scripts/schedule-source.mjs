import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { Schedule } from '@rez-claims/contracts';
import { createScheduleStore } from '@rez-claims/db';
import { schedule } from './schedule-task-fixtures.mjs';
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
      assert.deepEqual(await Promise.all([load(proposal), load(proposal)]), [id, id]);
      assert.equal((await store.effectiveSigned(proposal.effectiveThrough)).signed_by, 'SYN-OWNER');
      await assert.rejects(load({ ...proposal, sourceDocRef: 'REVISED' }), /VERSION_CONFLICT/);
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
          JOIN audit_events a ON a.entity_id=f.id WHERE f.id=$1`, [id],
      );
      assert.deepEqual(retained.rows, [
        { status: 'SUPERSEDED', signed_by: 'SYN-OWNER', action: 'PROPOSAL_IMPORTED' },
      ]);
    } finally {
      await Promise.all([store.close(), fixture.close()]);
    }
  });
}
