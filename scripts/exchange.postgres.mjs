import '../packages/db/tests/guard.mjs';
import { randomUUID, createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserSandbox } from './lab-db.mjs';
import { readinessSummary } from '@rez-claims/domain/review-readiness';
import { decodeSynthetic837 } from '@rez-claims/worker';
import { createLocalClaims, createReceiptStore, fixture } from '@rez-claims/db';

import { exchangeWorker } from './exchange-worker.mjs';
import { paymentRegister, registerCSV, exchangeReport } from '@rez-claims/contracts';
import { fake } from './fake-s3.mjs';
for (const extended of [false, true])
  test(
    'versioned pickup, interruption recovery and replies / ' +
      (extended ? '14 initiation' : '4 settlement'),
    () => browserSandbox((lab) => exerciseExchange(lab, extended)),
  );

async function exerciseExchange({ url, db }, extended) {
    const store = createLocalClaims(url);
    const id = randomUUID();
    const client = fake('archive');
    const service = () => exchangeWorker(url, id, client, {}, extended);
    let worker = service();
    try {
      const current = async () => (await store.list(undefined, id))[0];
      await worker.start(extended ? 'INITIATION' : 'SETTLEMENT', true);
      assert.ok(!(await store.pending()).some((b) => b.id === id));
      await assert.rejects(
        store.command({ action: 'start', trigger: 'SETTLEMENT', empty: true, id }),
        /BATCH_CONFLICT/,
      );
      const sender = service();
      try {
        await worker.tick();
        assert.equal(client.keys.size, 0);
        await sender.send('possible-duplicate');
        await worker.tick();
        assert.equal((await current()).claims.length, 0);
        await sender.send('professional');
      } finally {
        await sender.close();
      }
      await assert.rejects(worker.tick(), /INTAKE_STOPPED/);
      assert.equal((await current()).failureStage, 'EXCHANGE');
      assert.equal((await current()).claims.length, 0);
      assert.equal(client.keys.size, 3);
      await worker.close();
      worker = service();
      client.fault = undefined;
      await store.command({ action: 'retry', id });
      await worker.tick();
      assert.equal((await current()).claims.length, 2);
      assert.equal((await current()).ready, false);
      assert.deepEqual(readinessSummary(await current()), { complete: false });
      const secondSender = service();
      try {
        await secondSender.send();
        await secondSender.send();
      } finally {
        await secondSender.close();
      }
      await worker.tick();
      const batch = await current();
      assert.equal(batch.ready, true);
      assert.equal(batch.s3Demo, true);
      const baseline = extended ? 82 : 24;
      assert.equal(batch.expectedClaims, extended ? 14 : 4);
      assert.equal(batch.claims.length, batch.expectedClaims);
      const rules = readinessSummary(batch);
      assert.equal(rules.complete, true);
      assert.equal(rules.candidates, extended ? 5 : 2);
      assert.equal(rules.pending, rules.candidates);
      assert.equal(rules.evidenceConflicts, 0);
      if (extended) {
        assert.equal(batch.claims.filter((c) => c.claim === 'REJECTED').length, 3);
        assert.equal(batch.claims.filter((c) => c.claim === 'REVIEW').length, 5);
        assert.equal(
          batch.claims.flatMap((c) => c.documents).filter((d) => d.kind === 'TA1').length,
          2,
        );
        for (const [scenario, cents] of Object.entries({
          'multi-unit': 25000,
          modifier: 15000,
          'multi-line': 15000,
        })) {
          assert.equal(batch.claims.find((c) => c.scenario === scenario).review.total, cents);
        }
      }

      assert.equal(batch.objects.length, baseline);
      assert.ok(batch.objects.every((o) => o.verified));
      assert.equal(client.keys.size, baseline);
      assert.equal(batch.claims.filter((c) => c.claim === 'HELD').length, extended ? 6 : 2);
      const claim = async () => (await current()).claims.find((c) => c.scenario === 'professional');
      const move = async (action, extra = {}) => {
        const c = await claim();
        await store.command({ action, id: c.id, version: c.version, ...extra });
      };
      for (const action of ['approve', 'reserve', 'replenish', 'reserve', 'initiate'])
        await move(action);
      assert.equal((await claim()).remit, extended ? 'READY' : 'NONE');
      if (!extended) await move('settle', { confirmedCents: 12500, bankReference: randomUUID() });
      assert.equal((await claim()).remit, 'READY');
      assert.ok(
        !(await store.unsent()).some(
          (d) => d.claim_id === batch.claims.find((c) => c.scenario === 'professional').id,
        ),
      );
      const unsent = (await claim()).documents.find((d) => d.kind === '835');
      await assert.rejects(store.sent(unsent.id, '0'.repeat(64)));
      const beforePickup = createLocalClaims(url, id);
      let queued, queuedHash;
      try {
        [queued] = await beforePickup.unsent();
        assert.equal(queued.id, unsent.id);
        await beforePickup.verifyOutbound(queued);
        queuedHash = createHash('sha256').update(JSON.stringify(queued.payload)).digest('hex');
        await assert.rejects(beforePickup.sent(queued.id, queuedHash));
      } finally {
        await beforePickup.close();
      }
      const retry = async () => {
        const c = await claim();
        const d = c.documents.find((d) => d.failedAt);
        const command = {
          action: 'retry_exchange',
          id: c.id,
          version: c.version,
          documentId: d.id,
          failedAt: d.failedAt,
        };
        await assert.rejects(store.command({ ...command, documentId: randomUUID() }), /NOT_FAILED/);
        await store.command(command);
        await assert.rejects(store.command(command), /NOT_FAILED/);
      };
      client.fault = 'collision';
      await worker.tick();
      assert.equal((await claim()).remit, 'READY');
      assert.ok((await claim()).documents.find((d) => d.kind === '835').failed);
      client.fault = undefined;
      await worker.tick();
      assert.equal((await claim()).remit, 'READY');
      const exchangeProof = createLocalClaims(url, id);
      try {
        await assert.rejects(exchangeProof.verifyOutbound(queued), /INVALID_REMITTANCE/);
        await assert.rejects(exchangeProof.sent(queued.id, queuedHash), /EXCHANGE_RETRY_REQUIRED/);
        assert.equal((await claim()).remit, 'READY');
        await retry();
        await exchangeProof.verifyOutbound(queued);
      } finally {
        await exchangeProof.close();
      }
      client.fault = 'pickup';
      await worker.tick();
      assert.equal(client.keys.size, baseline + 1);
      assert.equal((await claim()).remit, 'READY');
      client.fault = undefined;
      await retry();
      await worker.tick();
      await worker.tick();
      assert.equal(client.keys.size, baseline + 1);
      assert.equal((await claim()).remit, 'SENT');
      const output = [...client.keys.keys()].find((k) => k.includes('/835-'));
      assert.equal(JSON.parse(client.keys.get(output)).amount, 12500);

      const sent = await claim();
      const doc = sent.documents.find((d) => d.kind === '835');
      const ack = {
        action: 'acknowledge',
        id: sent.id,
        documentId: doc.id,
        response: '999_ACCEPTED',
        version: sent.version,
      };
      await store.command(ack);
      await store.command(ack);
      await assert.rejects(
        store.command({ ...ack, response: 'TA1_REJECTED' }),
        /CONFLICTING_RESPONSE/,
      );
      await assert.rejects(move('reconcile'));
      const scoped = createLocalClaims(url, id);
      try {
        await assert.rejects(
          scoped.command({ ...ack, version: (await claim()).version }),
          /UNVERIFIED_RESPONSE/,
        );
      } finally {
        await scoped.close();
      }
      client.fault = 'archive';
      await worker.tick();
      assert.equal((await claim()).remit, 'SENT');
      assert.ok((await claim()).documents.some((d) => d.responseFailed));
      await retry();
      await worker.close();
      worker = service();
      client.fault = undefined;
      await worker.tick();
      await worker.tick();
      assert.equal((await claim()).remit, 'ACKNOWLEDGED');
      assert.equal(client.keys.size, baseline + 5);
      if (extended) {
        await assert.rejects(move('reconcile'));
        await move('settle', { confirmedCents: 12500, bankReference: randomUUID() });
      }
      const key = 'rez-claims-demo/processing/' + id + '/response-' + doc.id + '.json';
      const priorObject = (
        await db.query('SELECT verified_at FROM demo_objects WHERE object_key=$1', [key])
      ).rows[0];
      const setVerified = (at) =>
        db.query('UPDATE demo_objects SET verified_at=$1 WHERE object_key=$2', [at, key]);
      assert.ok(priorObject.verified_at);
      await setVerified(null);
      assert.equal((await claim()).responseIssue, true);
      await assert.rejects(move('reconcile'), /RESPONSE_EVIDENCE_MISMATCH/);
      await setVerified(priorObject.verified_at);
      assert.equal((await claim()).responseIssue, undefined);
      await move('reconcile');
      assert.equal((await claim()).payment, 'RECONCILED');
      const clean = await current();
      assert.equal(readinessSummary(clean).matched, 1);
      const report = exchangeReport(clean);
      assert.deepEqual(report.issues, []);
      assert.equal(report.reconciledCents, 12500);
      const register = paymentRegister(clean);
      assert.equal(register.paid, 12500);
      assert.equal(register.unmatched, 0);
      assert.equal(register.exceptions, 0);
      assert.ok(!registerCSV(register).includes('member'));
      assert.equal(report.availableCents, 487500);
      assert.ok(!JSON.stringify(report).includes('receipt'));
      clean.objects[0].verified = false;
      assert.ok(exchangeReport(clean).issues.includes('UNVERIFIED_OBJECT'));
      clean.claims
        .find((c) => c.scenario === 'professional')
        .documents.find((d) => d.kind === '835').summary.amount++;
      assert.ok(exchangeReport(clean).issues.includes('REMITTANCE_EVIDENCE'));

      for (const [scenario, response] of [
        ['facility', 'TA1_REJECTED'],
        ['possible-duplicate', '999_REJECTED'],
      ]) {
        const act = async (action, extra = {}) => {
          const row = (await current()).claims.find((c) => c.scenario === scenario);
          await store.command({ id: row.id, version: row.version, action, ...extra });
        };
        if (scenario === 'possible-duplicate') await act('resolve');
        for (const a of ['approve', 'reserve', 'initiate']) await act(a);
        await act('settle', {
          bankReference: randomUUID(),
          confirmedCents: scenario === 'facility' ? 40000 : 12500,
        });
        if (scenario === 'possible-duplicate') {
          const exchange = createLocalClaims(url, id, extended);
          try {
            const flagged = (await current()).claims.find((c) => c.scenario === scenario);
            const doc = (await exchange.unsent()).find(
              (d) => d.kind === '835' && d.claim_id === flagged.id,
            );
            assert.ok(doc);
            const setEvidence = (ref) =>
              db.query(
                "UPDATE local_events SET evidence_ref=$1 WHERE claim_id=$2 AND action='RESOLVE'",
                [ref, flagged.id],
              );
            await setEvidence(randomUUID());
            await assert.rejects(exchange.verifyOutbound(doc), /DUPLICATE_EVIDENCE_MISMATCH/);
            await setEvidence(flagged.receipt);
            await exchange.verifyOutbound(doc);
          } finally {
            await exchange.close();
          }
        }
        await worker.tick();
        const before = (await current()).claims.find((c) => c.scenario === scenario);
        await act('acknowledge', {
          response,
          documentId: before.documents.find((d) => d.kind === '835').id,
        });
        await worker.tick();
        const after = (await current()).claims.find((c) => c.scenario === scenario);
        assert.equal(after.remit, 'REJECTED');
        const exceptions = paymentRegister(await current());
        assert.ok(exceptions.unmatched >= 40000);
        assert.ok(exceptions.exceptions > 0);
        assert.ok(exchangeReport(await current()).issues.includes('NEGATIVE_RESPONSE'));
        await assert.rejects(act('reconcile'));
      }
    } finally {
      await worker.close();
      await store.close();
    }
}

test('exchange companion substitution cannot create a claim, patient or job', () =>
  browserSandbox(async ({ url, db }) => {
    const claims = createLocalClaims(url);
    const receipts = createReceiptStore(url);
    const batch = randomUUID();
    const scenario = 'professional';
    const bytes = Buffer.from(fixture(batch, scenario));
    const data = JSON.parse(bytes.toString());
    const raw = Buffer.from(data.envelope);
    const sha256 = createHash('sha256').update(raw).digest('hex');
    try {
      await claims.command({ action: 'start', id: batch, trigger: 'SETTLEMENT' });
      await receipts.record({
        sourceHash: createHash('sha256').update(batch).digest('hex'),
        sha256, size: raw.length, archiveRef: sha256 + '.bin',
      });
      const receive = (input) => claims.receive(batch, scenario, sha256, (receipt) =>
        decodeSynthetic837(input, receipt, raw, { batch, scenario }));
      data.companion.memberId = 'SYN-M999';
      for (let i = 0; i < 2; i++)
        await assert.rejects(receive(Buffer.from(JSON.stringify(data))), /FIXTURE_SOURCE_MISMATCH/);
      const counts = async () => (await db.query(`
        SELECT (SELECT count(*)::int FROM inbound_files) receipts,
               (SELECT count(*)::int FROM local_claim_people) patients,
               (SELECT count(*)::int FROM local_claims) claims,
               (SELECT count(*)::int FROM claim_jobs) jobs`)).rows[0];
      assert.deepEqual(await counts(), { receipts: 1, patients: 0, claims: 0, jobs: 0 });
      await receive(bytes);
      await receive(bytes);
      assert.deepEqual(await counts(), { receipts: 1, patients: 1, claims: 1, jobs: 1 });
      assert.equal((await db.query('SELECT person_token FROM local_claim_people')).rows[0].person_token,
        'SYN-M0');
    } finally {
      await Promise.all([claims.close(), receipts.close()]);
    }
  }));
