import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { sandbox } from './recovery-lab.mjs';
import { stage } from './contention.mjs';

await sandbox((lab) =>
  stage(lab, 1, async ({ store, worker }) => {
    const { rows } = await lab.db.query(
      `SELECT d.*,c.scenario FROM local_documents d JOIN local_claims c ON c.id=d.claim_id`,
    );
    assert.equal(rows.length, 26);
    const item = (scenario, kind) => rows.find((r) => r.scenario === scenario && r.kind === kind);
    const targets = [
      item('bad-isa', 'TA1'),
      item('reused-control', 'TA1'),
      item('professional', '999'),
      item('professional', '277CA'),
      item('facility', '999'),
      item('facility', '277CA'),
      item('exact-duplicate', '999'),
      item('exact-duplicate', '277CA'),
      item('possible-duplicate', '277CA'),
    ];
    // Roll the disposable database back to before its publication confirmations.
    await lab.db.query(
      "DELETE FROM audit_events WHERE entity='local_document' AND action='LOCAL_PUBLICATION'",
    );
    await lab.db.query('UPDATE local_documents SET sha256=NULL,sent_at=NULL');
    const mismatches = () => store.worklist({ kind: 'ACKNOWLEDGMENT_MISMATCH' });
    assert.equal((await mismatches()).total, 0);
    const verifyMismatch = async (claim) => {
      const result = await mismatches();
      assert.equal(result.total, 1);
      assert.equal(result.items[0].claim, claim);
      assert.ok(
        !result.items[0].flags.some((f) =>
          ['RESERVE', 'INITIATE', 'CONFIRM_SETTLEMENT', 'RECONCILE'].includes(f),
        ),
      );
      assert.ok((await store.overview()).rows.find((r) => r.id === claim).acknowledgmentIssue);
      const alert = (await store.alerts({})).rows.find((a) => a.kind === 'Acknowledgment mismatch');
      assert.equal(alert?.claim, claim);
      assert.doesNotMatch(JSON.stringify(result), /sha256|payload|receipt_id|canonical/);
    };
    const update = async (id, payload) =>
      (
        await lab.db.query('UPDATE local_documents SET payload=$2 WHERE id=$1 RETURNING *', [
          id,
          payload,
        ])
      ).rows[0];
    let faultCount = 0;
    for (const original of targets) {
      const { id, payload } = original;
      const valid = await update(id, payload);
      await store.verifyOutbound(valid);
      // Swapping real receipt references within a batch must fail even
      // when the response type and disposition agree.
      const other = targets.find(r => r.kind === original.kind && r.payload.receipt !== payload.receipt);
      assert.ok(other);
      for (const change of [
        { receipt: other.payload.receipt },
        { receipt: randomUUID() },
        { kind: 'other' },
        { synthetic: false },
        { accepted: !payload.accepted },
        { errors: ['unexpected'] },
        { extra: true },
      ]) {
        const changed = { ...payload, ...change };
        await assert.rejects(
          store.verifyOutbound({ ...valid, payload: changed }),
          /INVALID_ACKNOWLEDGMENT/,
        );
        const damaged = await update(id, changed);
        await assert.rejects(store.verifyOutbound(damaged), /INVALID_ACKNOWLEDGMENT/);
        const digest = createHash('sha256').update(JSON.stringify(damaged.payload)).digest('hex');
        await assert.rejects(store.sent(id, digest), /INVALID_ACKNOWLEDGMENT/);
        await update(id, payload);
        faultCount++;
      }
    }
    const rejected = item('exact-duplicate', '277CA');
    await update(rejected.id, { ...rejected.payload, accepted: true });
    await worker.tick();
    const held = await store.unsent();
    assert.equal(held.length, 2);
    assert.ok(held.every((d) => d.claim_id === rejected.claim_id && d.failed_at));
    await verifyMismatch(rejected.claim_id);
    assert.ok(
      (await store.overview()).rows
        .find((r) => r.id === rejected.claim_id)
        .reasons.includes('EXACT_DUPLICATE'),
    );
    await update(rejected.id, rejected.payload);
    assert.equal((await mismatches()).total, 0);
    await worker.tick();
    await worker.tick();
    assert.equal((await store.unsent()).length, 0);
    // A response cannot prove its own receipt. Damage only the disposable audit.
    for (const scenario of ['bad-isa', 'facility', 'professional', 'exact-duplicate']) {
      const doc = item(scenario, scenario === 'bad-isa' ? 'TA1' : '999');
      const damaged = await lab.db.query(
        "UPDATE audit_events SET actor='other' WHERE entity_id=$1 AND action='FILE_ARCHIVED' RETURNING id",
        [doc.payload.receipt],
      );
      assert.equal(damaged.rowCount, 1);
      await assert.rejects(store.sent(doc.id, doc.sha256), /INVALID_ACKNOWLEDGMENT/);
      const affected = (await mismatches()).items.map(row => row.claim);
      // Matching claims in distinct envelopes have independent archive events.
      assert.deepEqual(affected, [doc.claim_id]);
      await lab.db.query("UPDATE audit_events SET actor='system' WHERE id=$1", [damaged.rows[0].id]);
      await store.sent(doc.id, doc.sha256);
      assert.equal((await mismatches()).total, 0);
    }
    const facility = item('facility', '277CA');
    const original = await lab.db.query('SELECT canonical FROM local_claims WHERE id=$1', [facility.claim_id]);
    const canonical = original.rows[0].canonical;
    await lab.db.query('UPDATE local_claims SET canonical=$2 WHERE id=$1', [
      facility.claim_id, { ...canonical, source: { ...canonical.source, sha256: '0'.repeat(64) } },
    ]);
    await assert.rejects(store.sent(facility.id, facility.sha256), /INVALID_ACKNOWLEDGMENT/);
    await verifyMismatch(facility.claim_id);
    await lab.db.query('UPDATE local_claims SET canonical=$2 WHERE id=$1', [facility.claim_id, canonical]);
    await store.sent(facility.id, facility.sha256);
    // A lost confirmation can be retried, but it must still prove the original
    // delivery and must never create a second publication record.
    for (const { id, sha256, claim_id } of targets) {
      await store.sent(id, sha256);
      await lab.db.query('UPDATE local_documents SET sha256=$2 WHERE id=$1', [id, '0'.repeat(64)]);
      await assert.rejects(store.sent(id, sha256), /INVALID_ACKNOWLEDGMENT/);
      await lab.db.query('UPDATE local_documents SET sha256=$2 WHERE id=$1', [id, sha256]);
      await lab.db.query("UPDATE audit_events SET actor='other' WHERE entity_id=$1 AND action='LOCAL_PUBLICATION'", [id]);
      await assert.rejects(store.sent(id, sha256), /INVALID_ACKNOWLEDGMENT/);
      await lab.db.query("UPDATE audit_events SET actor='worker' WHERE entity_id=$1 AND action='LOCAL_PUBLICATION'", [id]);
      await lab.db.query(
        "UPDATE audit_events SET employee_id=$2, employee_role='admin' WHERE entity_id=$1 AND action='LOCAL_PUBLICATION'",
        [id, randomUUID()],
      );
      await assert.rejects(store.sent(id, sha256), /INVALID_ACKNOWLEDGMENT/);
      await verifyMismatch(claim_id);
      await lab.db.query(
        "UPDATE audit_events SET employee_id=NULL, employee_role=NULL WHERE entity_id=$1 AND action='LOCAL_PUBLICATION'",
        [id],
      );
      // The expected worker audit must not mask a contradictory publication.
      const conflict = randomUUID();
      await lab.db.query(
        "INSERT INTO audit_events(id,entity,entity_id,actor,action) VALUES ($1,'inbound_file',$2,'worker','LOCAL_PUBLICATION')",
        [conflict, id],
      );
      await assert.rejects(store.sent(id, sha256), /INVALID_ACKNOWLEDGMENT/);
      await verifyMismatch(claim_id);
      await lab.db.query('DELETE FROM audit_events WHERE id=$1', [conflict]);
      await store.sent(id, sha256);
    }
    const audit = await lab.db.query(
      "SELECT count(*)::int n,count(DISTINCT entity_id)::int ids FROM audit_events WHERE entity='local_document' AND action='LOCAL_PUBLICATION'",
    );
    assert.deepEqual(audit.rows, [{ n: 26, ids: 26 }]);
    const ack = item('professional', '277CA');
    const current = async () => (await store.list())[0].claims.find((c) => c.id === ack.claim_id);
    const changeHash = (value) =>
      lab.db.query('UPDATE local_documents SET sha256=$2 WHERE id=$1', [ack.id, value]);
    const actor = (value) =>
      lab.db.query(
        "UPDATE audit_events SET actor=$2 WHERE entity_id=$1 AND action='LOCAL_PUBLICATION'",
        [ack.id, value],
      );
    for (const action of ['approve', 'reserve', 'initiate', 'settle']) {
      const before = await current();
      const request = {
        id: before.id,
        version: before.version,
        action,
        ...(action === 'settle' ? { confirmedCents: 12500, bankReference: randomUUID() } : {}),
      };
      const reject = async (reason) => {
        await assert.rejects(store.command(request), /INVALID_ACKNOWLEDGMENT/);
        await verifyMismatch(ack.claim_id);
        const claim = await current();
        assert.equal(claim.acknowledgmentIssue, true);
        assert.deepEqual(claim.acknowledgmentProblems, [{ kind: '277CA', reason }]);
        assert.ok(claim.documents.every((d) => !d.acknowledgment && !d.summary));
      };
      if (action === 'approve') {
        // A missing member of the pair once passed the all-sent test.
        await lab.db.query("UPDATE local_documents SET kind='835' WHERE id=$1", [ack.id]);
        await reject('MISSING');
        await lab.db.query("UPDATE local_documents SET kind='277CA' WHERE id=$1", [ack.id]);
      }
      await changeHash('0'.repeat(64));
      const syntax = item('professional', '999');
      await assert.rejects(store.sent(syntax.id, syntax.sha256), /INVALID_ACKNOWLEDGMENT/);
      await reject('DIGEST');
      if (action === 'reserve') {
        const batch = (await store.list())[0];
        await assert.rejects(
          store.operate({
            action: 'group',
            batch: batch.id,
            total: 12500,
            items: [{ id: before.id, version: before.version }],
          }),
          /INVALID_ACKNOWLEDGMENT/,
        );
        assert.deepEqual((await store.list())[0].reservationGroups, []);
      }
      await changeHash(ack.sha256);
      await actor('unexpected');
      await reject('DELIVERY');
      await actor('worker');
      await update(ack.id, { ...ack.payload, receipt: randomUUID() });
      await reject('RECEIPT');
      await update(ack.id, ack.payload);
      assert.equal((await mismatches()).total, 0);
      assert.deepEqual(await current(), before);
      await store.command(request);
    }
    const remit = (await store.unsent()).find((d) => d.kind === '835');
    await changeHash('0'.repeat(64));
    await assert.rejects(store.verifyOutbound(remit), /INVALID_ACKNOWLEDGMENT/);
    await assert.rejects(
      store.sent(
        remit.id,
        createHash('sha256').update(JSON.stringify(remit.payload)).digest('hex'),
      ),
      /INVALID_ACKNOWLEDGMENT/,
    );
    await worker.tick();
    assert.equal((await current()).remit, 'READY');
    await changeHash(ack.sha256);
    await worker.tick();
    await worker.tick();
    const final = await current();
    assert.equal(final.remit, 'SENT');
    for (const action of ['SETTLE', 'REMITTANCE_SENT'])
      assert.equal(final.events.filter((e) => e.action === action).length, 1);
    console.log(
      'Changed receipt, digest and actor blocked approval, reservation, initiation and settlement. Recovery sent one 835.',
    );
    console.log(
      `${faultCount} acknowledgment faults rejected before delivery and at commit. Both related responses held, 24 independent confirmations continued and 26 recovered once.`,
    );
  }),
);
