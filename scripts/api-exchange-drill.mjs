import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { template, scenarios, assess, dailyReport, paymentRecordsAgree, paymentRegister } from '@rez-claims/contracts';
import { createLocalClaims, fixture } from '@rez-claims/db';
import { verifyLabResponse } from '@rez-claims/worker';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { LocalFolderExchangeAdapter, SyntheticApiExchange } from '@rez-claims/integrations';
import { sftpLab, mockBank } from '@rez-claims/integrations';
import { operatorLab } from './operator-lab.mjs';
import { pilotEvidence } from '@rez-claims/domain/review-readiness';
import { InboundReceiptPoller } from '@rez-claims/domain';
import { createReceiptStore } from '@rez-claims/db';
import { sandbox } from './lab-db.mjs';

// Independent known allowances for the generated VISIT and SITE schedules.
const facility = process.argv.includes('--facility');
const scenario = facility ? 'facility' : 'professional';
const expectedCents = facility ? 40000 : 12500;
console.log('Testing', facility ? '837I' : '837P', 'through payment and remittance.');
const returnFirst = process.argv.includes('--return-first');
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
for (const transport of ['HTTPS', 'SFTP']) {
  for (const response of ['999_REJECTED', 'TA1_REJECTED', '999_ACCEPTED'])
    await exercise(transport, response);
}

async function exercise(transport, response) {
  await sandbox(async ({ name, url, root, db }) => {
    const id = randomUUID();
    const token = randomBytes(32).toString('hex');
    const paths = Object.fromEntries(
      ['inbound', 'outbound', 'remit'].map((flow) => [flow, template(flow, transport).path]),
    );
    const sources = new Map(
      scenarios.map((name) => [id + '-' + name + '.json', Buffer.from(fixture(id, name))]),
    );
    const modifiedAt = new Date().toISOString();
    const responses = new Map();
    const responsePath = template('response', transport).path;
    const sent = new Map();
    let lost = false;
    let corruptResponse = false;
    const publish = (path, bytes) => {
      sent.set(path, bytes);
      if (transport === 'HTTPS' && path.startsWith(paths.remit)) {
        const { documentId, trace } = JSON.parse(bytes);
        responses.set(
          documentId + '.json',
          Buffer.from(
            JSON.stringify({
              synthetic: true,
              documentId,
              trace,
              sha256: digest(bytes),
              response,
            }),
          ),
        );
      }
    };
    const server = createServer(async (req, res) => {
      const end = (code, data) => {
        res.writeHead(code);
        res.end(data);
      };
      if (req.headers.authorization !== 'Bearer ' + token) return end(401);
      const path = req.url.slice(1);
      const inbound = path.startsWith(responsePath) ? responsePath : paths.inbound;
      const items = inbound === responsePath ? responses : sources;
      if (req.method === 'GET' && path === inbound)
        return end(
          200,
          JSON.stringify(
            [...items].map(([key, b]) => ({
              key,
              size: b.length,
              revision: digest(b),
              modifiedAt,
            })),
          ),
        );
      if (req.method === 'GET' && path.startsWith(inbound)) {
        const bytes = items.get(path.slice(inbound.length));
        if (!bytes || req.headers['if-match'] !== '"' + digest(bytes) + '"') return end(412);
        if (corruptResponse && inbound === responsePath)
          return end(200, Buffer.alloc(bytes.length));
        return end(200, bytes);
      }
      if (!path.startsWith(paths.outbound) && !path.startsWith(paths.remit)) return end(404);
      if (req.method === 'GET') return end(sent.has(path) ? 200 : 404, sent.get(path));
      if (req.method !== 'PUT' || req.headers['if-none-match'] !== '*' || sent.has(path))
        return end(412);
      const chunks = [];
      for await (const part of req) chunks.push(part);
      publish(path, Buffer.concat(chunks));
      if (!lost && path.startsWith(paths.remit)) {
        lost = true;
        return res.destroy();
      }
      end(201);
    });
    const ssh =
      transport === 'SFTP'
        ? await sftpLab({ ...paths, response: responsePath }, sources, responses, publish)
        : undefined;
    if (!ssh) {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
    }
    const lab = ssh?.exchange ?? { port: server.address().port, token, paths };
    const bank = await mockBank();
    const store = createLocalClaims(url, undefined, false, bank.client);
    let worker, operators;
    try {
      operators = await operatorLab(store);
      worker = await localRuns(url, root, lab);
      const get = async () => (await store.list(undefined, id))[0];
      const claim = async () => (await get()).claims.find((c) => c.scenario === scenario);
      const move = async (action, options = {}, specialist) => {
        const c = await claim();
        const role = ['approve', 'review_update'].includes(action)
          ? 'reviewer'
          : action === 'acknowledge'
            ? 'admin'
            : 'finance';
        const command = { id: c.id, version: c.version, action, ...options };
        if (action === 'reserve') await operators.denied('reviewer', command);
        if (action === 'approve') await operators.denied('finance', command);
        if (specialist) {
          await operators.denied('reviewer', command);
          await operators.denied(specialist === 'pricing' ? 'benefits' : 'pricing', command);
        }
        await operators.run(specialist ?? role, command);
      };
      await operators.run('admin', { action: 'start', id, trigger: 'INITIATION' });
      await worker.tick();
      await worker.tick();
      const run = await get();
      assert.equal(run.claims.length, 14);
      assert.ok(assess(run).every((x) => x.status === 'Passed'));
      for (const bytes of sources.values()) {
        assert.deepEqual(
          await readFile(join(root, 'rehearsal', 'archive', digest(bytes) + '.bin')),
          bytes,
        );
      }
      for (const c of run.claims)
        for (const d of c.documents) assert.ok(sent.has(paths.outbound + d.id + '.json'));
      await move('review_update', {
        operation: 'ESCALATE',
        owner: 'PRICING',
        note: 'Verify the synthetic rate.',
      });
      await assert.rejects(move('approve'), /command_conflict/);
      await move(
        'review_update',
        { operation: 'NOTE', owner: 'PRICING', note: 'Checking rate.' },
        'pricing',
      );
      await move(
        'review_update',
        {
          operation: 'RETURN', confirmedReview: 'CLAIM_EVIDENCE',
          owner: 'REVIEWER',
          note: 'Rate matches the test schedule.',
        },
        'pricing',
      );
      await move('review_update', {
        operation: 'ESCALATE',
        owner: 'BENEFITS',
        note: 'Verify eligibility.',
      });
      await move(
        'review_update',
        { operation: 'RETURN', confirmedReview: 'CLAIM_EVIDENCE', owner: 'REVIEWER', note: 'Coverage confirmed.' },
        'benefits',
      );
      await move('review_update', {
        operation: 'ESCALATE',
        owner: 'PRICING',
        note: 'Check terms.',
      });
      const original = (await store.overview()).rows.find(
        (row) => row.id === run.claims.find((c) => c.scenario === scenario).id,
      );
      assert.equal(original.escalatedAt, (await claim()).updates.at(-1).at);
      assert.equal(original.teamSince, original.escalatedAt);
      await move(
        'review_update',
        { operation: 'ASSIGN', owner: 'BENEFITS', note: 'Check benefits first.' },
        'pricing',
      );
      const transferred = (await store.overview()).rows.find((row) => row.id === original.id);
      assert.equal(transferred.escalatedAt, original.escalatedAt);
      assert.equal(transferred.owner, 'BENEFITS');
      assert.equal(transferred.teamSince, (await claim()).updates.at(-1).at);
      await move(
        'review_update',
        { operation: 'NOTE', owner: 'BENEFITS', note: 'Review in progress.' },
        'benefits',
      );
      const noted = (await store.overview()).rows.find((row) => row.id === original.id);
      assert.equal(noted.teamSince, transferred.teamSince);
      assert.equal(noted.escalatedAt, original.escalatedAt);
      await assert.rejects(move('approve'), /command_conflict/);
      await move(
        'review_update',
        { operation: 'RETURN', confirmedReview: 'CLAIM_EVIDENCE', owner: 'REVIEWER', note: 'Benefits verified.' },
        'benefits',
      );
      assert.deepEqual(
        (await claim()).updates.map((u) => [u.action, u.acting_role, u.owner]),
        [
          ['ESCALATE', 'REVIEWER', 'PRICING'],
          ['NOTE', 'PRICING', 'PRICING'],
          ['RETURN', 'PRICING', 'REVIEWER'],
          ['ESCALATE', 'REVIEWER', 'BENEFITS'],
          ['RETURN', 'BENEFITS', 'REVIEWER'],
          ['ESCALATE', 'REVIEWER', 'PRICING'],
          ['ASSIGN', 'PRICING', 'BENEFITS'],
          ['NOTE', 'BENEFITS', 'BENEFITS'],
          ['RETURN', 'BENEFITS', 'REVIEWER'],
        ],
      );
      const closed = (await store.overview()).rows.find((row) => row.id === original.id);
      assert.equal(closed.teamSince, null);
      assert.equal(closed.escalatedAt, null);
      const checkPending = async (role, command, route) => {
        const before = await claim();
        const access = {
          action: 'access',
          batch: id,
          role: role === 'finance' ? 'payment_approver' : 'reviewer',
        };
        await operators.staleSession(role, command, route);
        await operators.denied(role, { ...access, revoked: true }, 'operations');
        await operators.run('admin', { ...access, revoked: true }, 'operations');
        const revokedRoles = async () =>
          (await store.overview()).runs.find((r) => r.id === id).revoked;
        assert.deepEqual(await revokedRoles(), [access.role]);
        await operators.denied(role, command, route);
        assert.deepEqual(await claim(), before);
        await operators.run('admin', { ...access, revoked: false }, 'operations');
        assert.deepEqual(await revokedRoles(), []);
      };
      for (const [role, action] of [
        ['reviewer', 'approve'],
        ['finance', 'reserve'],
      ]) {
        const pending = await claim();
        const command = { id: pending.id, version: pending.version, action };
        await checkPending(role, command);
        await operators.run(role, command);
      }
      const reserved = await claim();
      assert.equal(reserved.payment, 'RESERVED');
      assert.equal(reserved.review.total, expectedCents);
      assert.equal(reserved.submission.type, facility ? '837I' : '837P');
      const instruction = { clientReference: reserved.id, amountCents: reserved.review.total };
      await checkPending('finance', {
        id: reserved.id,
        version: reserved.version,
        action: 'initiate',
      });
      assert.equal(bank.submissions(), 0);
      await move('initiate');
      const accepted = await bank.client.lookup(instruction);
      assert.equal(accepted.state, 'ACCEPTED');
      assert.equal(bank.submissions(), 1);
      assert.equal(await bank.client.availableCents(), 500000 - expectedCents);
      await worker.close();
      worker = await localRuns(url, root, lab);
      await worker.tick();
      if (returnFirst) {
        // Record the full return before collecting any clearinghouse response.
        bank.settle(instruction.clientReference);
        const settlement = await bank.client.lookup(instruction);
        await move('settle', {
          confirmedCents: settlement.amountCents, bankReference: settlement.bankReference,
        });
        bank.returnFunds(reserved.id);
        const returned = await bank.client.lookup(instruction);
        await operators.run('finance', {
          action: 'return_payment', id: reserved.id, version: (await claim()).version,
          reference: returned.returnReference,
        }, 'operations');
      }
      const c = await claim();
      const documentId = c.documents.find((d) => d.kind === '835').id;
      const remit = ssh
        ? await ssh.pickup(documentId, response)
        : JSON.parse(sent.get(paths.remit + documentId + '.json'));
      assert.equal(remit.documentId, documentId);
      assert.equal(remit.trace, c.id);
      assert.equal(remit.amount, expectedCents);
      if (ssh) {
        const publisher = ssh.exchange(null);
        const key = documentId + '.json';
        const expected = sent.get(paths.remit + key);
        await publisher.publishOutbound(key, expected, '835');
        await assert.rejects(
          publisher.publishOutbound(key, Buffer.from('{}'), '835'),
          /SFTP_OUTPUT_CONFLICT/,
        );
        assert.deepEqual(sent.get(paths.remit + key), expected);
        await assert.rejects(publisher.readInbound('../outside.json'), /SFTP_UNLISTED/);
      }
      if (!ssh) assert.ok(lost);
      const archive = await LocalFolderExchangeAdapter.create(join(root, 'responses'));
      const api = ssh
        ? ssh.exchange(archive, responsePath)
        : new SyntheticApiExchange({ ...paths, inbound: responsePath }, lab.port, token, archive);
      const responseKey = documentId + '.json';
      const [listed] = await api.listInbound();
      assert.equal(listed.key, responseKey);
      const ackBytes = responses.get(responseKey);
      assert.equal(listed.revision, digest(ackBytes));
      await assert.rejects(api.readInbound(responseKey, '0'.repeat(64)), /SOURCE_CHANGED/);
      if (ssh) {
        responses.set(responseKey, Buffer.alloc(ackBytes.length));
        await assert.rejects(api.readInbound(responseKey, listed.revision), /SFTP_SOURCE_CHANGED/);
        responses.set(responseKey, ackBytes);
        responses.set('unpublished.json', Buffer.from('{}'));
        await assert.rejects(api.listInbound(), /SFTP_INVALID_ITEM/);
        await assert.rejects(api.readInbound(responseKey), /SFTP_UNLISTED/);
        responses.delete('unpublished.json');
        await api.listInbound();
        assert.deepEqual(await api.readInbound(responseKey, listed.revision), ackBytes);
      }
      const receipts = createReceiptStore(url);
      try {
        const poller = new InboundReceiptPoller(api, receipts);
        // Use the listing time so both transports exercise two observations.
        const now = listed.modifiedAt.getTime();
        responses.delete(responseKey);
        assert.equal((await poller.poll(now)).recorded, 0);
        assert.deepEqual(await claim(), c);
        const corrupt = Buffer.alloc(ackBytes.length);
        responses.set(responseKey, ssh ? corrupt : ackBytes);
        corruptResponse = true;
        assert.equal((await poller.poll(now)).recorded, 0);
        const failure = await poller.poll(now);
        assert.equal(failure.firstFailure, 'READ_INPUT');
        assert.equal(failure.failed, 1);
        assert.equal(await archive.readVerifiedArchive(digest(corrupt)), null);
        assert.equal(await archive.readVerifiedArchive(digest(ackBytes)), null);
        await worker.tick();
        assert.deepEqual(await claim(), c);
        assert.equal(bank.submissions(), 1);
        assert.equal([...sent.keys()].filter((k) => k.startsWith(paths.remit)).length, 1);

        assert.equal(await worker.pendingReply(c.id), null);
        // Move only the synthetic delivery clock. The pending reply must have
        // its own age, even if the original 835 was delivered hours earlier.
        const sentAt = c.documents.find((doc) => doc.id === documentId).sentAt;
        const waiting = async (kind) => (await store.worklist({ kind })).items.map((i) => i.claim);
        const overdue = async (team = 'Operations', response = '60') =>
          (await store.alerts({ batch: id, team, response })).rows.filter((r) =>
            r.claim === c.id && ['Response overdue', '835 confirmation overdue'].includes(r.kind));
        const shifted = await db.query(
          "UPDATE local_documents SET sent_at=now()-interval '3 hours' WHERE id=$1 RETURNING sent_at",
          [documentId],
        );
        assert.deepEqual(await waiting('RESPONSE_PENDING'), [c.id]);
        assert.deepEqual(await waiting('CONFIRM_835_REPLY'), []);
        assert.deepEqual(await overdue(), [{
          kind: 'Response overdue', team: 'Operations', batch: id, claim: c.id,
          since: shifted.rows[0].sent_at.toISOString(),
        }]);
        corruptResponse = false;
        responses.set(responseKey, ackBytes);
        assert.equal((await poller.poll(now)).recorded, 1);
        const receipt = await receipts.delivery(digest(responseKey), listed.revision);
        assert.deepEqual(await waiting('RESPONSE_PENDING'), []);
        assert.deepEqual(await waiting('CONFIRM_835_REPLY'), [c.id]);
        assert.deepEqual(await overdue(), []);
        const original = await db.query('SELECT received_at FROM inbound_files WHERE receipt_id=$1',
          [receipt.receipt_id]);
        const aged = await db.query(
          "UPDATE inbound_files SET received_at=now()-interval '90 minutes' WHERE receipt_id=$1 RETURNING received_at",
          [receipt.receipt_id],
        );
        assert.deepEqual(await overdue(), [{
          kind: '835 confirmation overdue', team: 'Operations', batch: id, claim: c.id,
          since: aged.rows[0].received_at.toISOString(),
        }]);
        assert.deepEqual(await overdue('Finance'), []);
        assert.deepEqual(await overdue('Operations', '120'), []);
        await db.query('UPDATE inbound_files SET received_at=$2 WHERE receipt_id=$1',
          [receipt.receipt_id, original.rows[0].received_at]);
        await db.query('UPDATE local_documents SET sent_at=$2 WHERE id=$1', [documentId, sentAt]);
        const restart = new InboundReceiptPoller(api, receipts);
        await restart.poll(now);
        assert.equal((await restart.poll(now)).replayed, 1);
        assert.equal(responses.size, 1);
        const verify = (claim, key = responseKey) =>
          verifyLabResponse(claim, key, listed.revision, receipts, archive);
        await assert.rejects(verify(c, randomUUID() + '.json'), /UNMATCHED_RESPONSE/);
        await assert.rejects(verify({ ...c, id: randomUUID() }), /UNMATCHED_RESPONSE/);
        const stale = structuredClone(c);
        stale.documents.find((doc) => doc.id === documentId).sha256 = '0'.repeat(64);
        await assert.rejects(verify(stale), /UNMATCHED_RESPONSE/);
        const delivery = await receipts.delivery(digest(responseKey), listed.revision);
        const ack = { ...await verify(c), receiptId: delivery.receipt_id };
        const scope = { employer: 'SYN-OPS', batch: id, claim: c.id, documentId,
          receiptId: ack.receiptId, reason: '835 confirmation overdue' };
        const outstanding = await store.incidentRecovery(scope);
        assert.equal(outstanding.alert.recovery, 'CONFIRM_REPLY');
        assert.equal(outstanding.resolved, false);
        await assert.rejects(store.incidentRecovery({ ...scope, receiptId: randomUUID() }), /RESPONSE_EVIDENCE_MISMATCH/);
        const pending = { ...c, pendingReply: ack };
        assert.deepEqual(await claim(), pending);
        const pilotPending = pilotEvidence(await get()).find((r) => r.c?.id === c.id);
        const replyLabel = {
          '999_ACCEPTED': '999 acceptance',
          '999_REJECTED': '999 rejection',
          TA1_REJECTED: 'TA1 rejection',
        }[response];
        assert.equal(pilotPending.next,
          returnFirst ? 'Review bank return · Operations · Confirm archived ' + replyLabel
            : 'Operations · Confirm archived ' + replyLabel + ' · Finance · Confirm settlement');
        const registerRow = async () => paymentRegister(await get()).rows.find((r) => r.trace === c.id);
        const overview = await store.overview();
        const summary = overview.rows.find((row) => row.id === c.id);
        assert.deepEqual(summary.pendingReply, ack);
        assert.ok(paymentRecordsAgree(id, pending, summary));
        assert.ok(!paymentRecordsAgree(id, c, summary));
        for (const change of [
          { receiptId: randomUUID() }, { documentId: randomUUID() },
          { response: response === '999_ACCEPTED' ? '999_REJECTED' : '999_ACCEPTED' },
        ]) assert.ok(!paymentRecordsAgree(id, pending, {
          ...summary, pendingReply: { ...ack, ...change },
        }));
        const report = dailyReport(overview, { source: 'local' });
        assert.equal(report.totals.repliesToConfirm, 1);
        assert.equal(report.totals.acknowledged, 0);
        assert.equal(dailyReport(overview, { source: 's3' }).totals.repliesToConfirm, 0);
        assert.ok(report.csv.split('\r\n').some((line) => line.endsWith(',0,1')));
        const awaiting = await registerRow();
        assert.equal(awaiting.verification, returnFirst ? 'Returned' : '835 reply to confirm');
        assert.equal(awaiting.payment, returnFirst ? 'RETURNED' : 'INITIATED');
        if (returnFirst) {
          assert.match(awaiting.issues, /835 reply to confirm/);
          assert.equal(awaiting.outstandingCents, accepted.amountCents);
          assert.deepEqual(await waiting('BANK_RETURN'), [c.id]);
        }
        assert.equal(awaiting.paidCents, 0);
        assert.deepEqual(ack, { documentId, response, receiptId: delivery.receipt_id });
        await assert.rejects(move('acknowledge', { ...ack, receiptId: randomUUID() }), /command_conflict/);
        const conflict = response === '999_ACCEPTED' ? '999_REJECTED' : '999_ACCEPTED';
        await assert.rejects(
          move('acknowledge', { documentId, response: conflict }),
          /command_conflict/,
        );
        assert.deepEqual(await claim(), pending);
        await assert.rejects(
          store.command({ action: 'acknowledge', id: c.id, version: c.version, ...ack }),
          /EMPLOYEE_EVIDENCE_REQUIRED/,
        );
        if (process.argv.includes('--restore')) {
          const { restoreReply } = await import('./reply-restore.mjs');
          await restoreReply({
            name, root, id, claim: pending, response, receiptId: delivery.receipt_id,
            hash: listed.revision, pending: true, mobile: !!ssh,
          });
        }
        if (returnFirst) {
          await worker.close();
          worker = await localRuns(url, root, lab);
          await worker.tick();
          assert.deepEqual(await claim(), pending);
          await operators.denied('finance', {
            id: c.id, version: c.version, action: 'acknowledge', ...ack,
          });
          if (process.argv.includes('--browser')) {
            const { checkReturnedReply } = await import('./reply-audit-browser.mjs');
            await checkReturnedReply({ operators, id, claim: pending, mobile: !!ssh, store });
          }
        }
        await move('acknowledge', ack);
        const decision = await store.incidentRecovery(scope);
        assert.equal(decision.source, outstanding.source);
        assert.equal(decision.opened, outstanding.opened);
        assert.notEqual(decision.alert.digest, outstanding.alert.digest);
        assert.equal(decision.resolved, response === '999_ACCEPTED');
        assert.equal(decision.alert.recovery, decision.resolved ? 'REPLY_ACCEPTED' : 'REPLY_REJECTED');
        const recorded = await claim();
        assert.deepEqual(await waiting('CONFIRM_835_REPLY'), []);
        assert.deepEqual(await waiting('RESPONSE_PENDING'), []);
        const event = recorded.events.find((entry) => entry.action === response);
        assert.equal(event.evidence_ref, delivery.receipt_id);
        assert.equal(event.actor, 'synthetic exchange');
        assert.ok(!recorded.responseIssue);
        const after = dailyReport(await store.overview(), {});
        assert.equal(after.totals.repliesToConfirm, 0);
        assert.equal(after.totals.acknowledged, response === '999_ACCEPTED' ? 1 : 0);
        assert.equal(after.totals.paid, report.totals.paid);
        const confirmed = await registerRow();
        assert.equal(confirmed.verification,
          response === '999_ACCEPTED' ? (returnFirst ? 'Returned' : 'Awaiting settlement') : 'Needs verification');
        assert.equal(confirmed.outstandingCents, awaiting.outstandingCents);
        assert.equal(confirmed.paidCents, 0);
        await move('acknowledge', ack);
        assert.deepEqual(await store.incidentRecovery(scope), decision);
        await assert.rejects(
          move('acknowledge', { documentId, response: conflict }),
          /command_conflict/,
        );
        assert.deepEqual(await claim(), recorded);
        assert.equal(recorded.events.filter((event) => event.action === response).length, 1);
        if (returnFirst) {
          await assert.rejects(move('reconcile'), /command_conflict/);
          assert.equal(confirmed.returnedCents, accepted.amountCents);
          assert.doesNotMatch(confirmed.issues, /835 reply to confirm/);
          assert.deepEqual(await waiting('BANK_RETURN'), [c.id]);
          assert.equal(recorded.remit, response === '999_ACCEPTED' ? 'ACKNOWLEDGED' : 'REJECTED');
          assert.equal(bank.submissions(), 1);
          assert.equal(await bank.client.availableCents(), 500000);
          assert.equal([...sent.keys()].filter((k) => k.startsWith(paths.remit)).length, 1);
          await worker.close();
          worker = await localRuns(url, root, lab);
          await worker.tick();
          assert.deepEqual(await claim(), recorded);
          if (process.argv.includes('--restore')) {
            const { restoreReply } = await import('./reply-restore.mjs');
            await restoreReply({
              name, root, id, claim: recorded, response, receiptId: delivery.receipt_id,
              hash: listed.revision,
            });
          }
          console.log(ssh ? 'SFTP' : 'Loopback HTTP', response, 'confirmed after bank return. Outstanding balance retained.');
          return;
        }
      } finally {
        await receipts.close();
      }
      await assert.rejects(move('reconcile'), /command_conflict/);
      const awaitingSettlement = await claim();
      await assert.rejects(
        move('settle', {
          confirmedCents: accepted.amountCents,
          bankReference: accepted.bankReference,
        }),
        /command_conflict/,
      );
      assert.deepEqual(await claim(), awaitingSettlement);
      bank.settle(instruction.clientReference);
      const settled = await bank.client.lookup(instruction);
      assert.equal(settled.state, 'SETTLED');
      assert.equal(settled.bankReference, accepted.bankReference);
      const confirmation = {
        confirmedCents: settled.amountCents,
        bankReference: settled.bankReference,
      };
      await assert.rejects(
        move('settle', { ...confirmation, confirmedCents: settled.amountCents - 1 }),
        /command_conflict/,
      );
      await assert.rejects(
        move('settle', { ...confirmation, bankReference: randomUUID() }),
        /command_conflict/,
      );
      assert.deepEqual(await claim(), awaitingSettlement);
      await move('settle', confirmation);
      await move('settle', confirmation);
      const intact = await claim();
      const receiptId = intact.events.find((event) => event.action === response).evidence_ref;
      const setEvidence = async (value) => {
        const result = await db.query(
          'UPDATE local_events SET evidence_ref=$1 WHERE claim_id=$2 AND action=$3',
          [value, c.id, response],
        );
        assert.equal(result.rowCount, 1);
      };
      for (const wrong of [null, c.receipt]) {
        await setEvidence(wrong);
        assert.equal((await claim()).responseIssue, true);
        await assert.rejects(move('reconcile'), /command_conflict/);
      }
      await worker.close();
      worker = undefined;
      await assert.rejects(localRuns(url, root, lab), /LOCAL_ARCHIVE_PREFLIGHT_FAILED/);
      await setEvidence(receiptId);
      if (process.argv.includes('--restore')) {
        const { restoreReply } = await import('./reply-restore.mjs');
        await restoreReply({ name, root, id, claim: intact, response, receiptId, hash: listed.revision });
        assert.equal(bank.submissions(), 1);
      }
      const responseFile = join(root, 'responses', 'archive', listed.revision + '.bin');
      const displaced = join(root, 'held-response.bin');
      await rename(responseFile, displaced);
      try {
        await assert.rejects(localRuns(url, root, lab), /LOCAL_ARCHIVE_PREFLIGHT_FAILED/);
      } finally {
        await rename(displaced, responseFile);
      }
      worker = await localRuns(url, root, lab);
      assert.deepEqual(await claim(), intact);
      if (!ssh && response === '999_REJECTED' && process.argv.includes('--browser')) {
        const { checkReplyAudit } = await import('./reply-audit-browser.mjs');
        await checkReplyAudit({ root, url, store, id, claim: intact, receiptId, setEvidence });
      }
      if (response !== '999_ACCEPTED') {
        const rejected = await claim();
        assert.equal(rejected.payment, 'SETTLED');
        assert.equal(rejected.remit, 'REJECTED');
        await assert.rejects(move('reconcile'), /command_conflict/);
        const review = {
          action: 'review_rejection',
          version: rejected.version,
          id: rejected.id,
          documentId,
          digest: digest(sent.get(paths.remit + documentId + '.json')),
          response,
        };
        await operators.denied('finance', review, 'operations');
        await operators.run('admin', review, 'operations');
        const reviewedSignal = await store.incidentRecovery({ employer: 'SYN-OPS', batch: id,
          claim: rejected.id, documentId, reason: 'Response overdue' });
        assert.equal(reviewedSignal.alert.recovery, 'REJECTION_REVIEWED');
        assert.equal(reviewedSignal.resolved, true);
        await assert.rejects(operators.run('admin', review, 'operations'), /operation_conflict/);
        await worker.close();
        worker = await localRuns(url, root, lab);
        await worker.tick();
        const reviewed = await claim();
        assert.equal(reviewed.events.at(-1).action, response.split('_')[0] + '_REJECTION_REVIEWED');
        assert.equal(reviewed.events.at(-1).evidence_ref, documentId);
        assert.deepEqual(reviewed.documents, rejected.documents);
        assert.equal(reviewed.payment, 'SETTLED');
        assert.equal(reviewed.remit, 'REJECTED');
        await assert.rejects(move('reconcile'), /command_conflict/);
        assert.equal(bank.submissions(), 1);
        assert.equal([...sent.keys()].filter((k) => k.startsWith(paths.remit)).length, 1);
        console.log(
          (ssh ? 'SFTP' : 'Loopback HTTP') +
            ' ' +
            response +
            ' retained one settlement and one reviewed rejection after restart.',
        );
        return;
      }
      await move('reconcile');
      await worker.tick();
      assert.equal((await claim()).payment, 'RECONCILED');
      assert.equal([...sent.keys()].filter((k) => k.startsWith(paths.remit)).length, 1);
      const beforeReturn = await claim();
      const premature = {
        action: 'return_payment',
        id: c.id,
        version: beforeReturn.version,
        reference: randomUUID(),
      };
      await assert.rejects(operators.run('finance', premature, 'operations'), /operation_conflict/);
      assert.deepEqual(await claim(), beforeReturn);
      bank.returnFunds(c.id);
      await assert.rejects(operators.run('finance', premature, 'operations'), /operation_conflict/);
      assert.deepEqual(await claim(), beforeReturn);
      const returned = await bank.client.lookup(instruction);
      assert.equal(returned.state, 'RETURNED');
      assert.equal(returned.bankReference, accepted.bankReference);
      const reversal = {
        action: 'return_payment',
        id: c.id,
        version: (await claim()).version,
        reference: returned.returnReference,
      };
      await checkPending('finance', reversal, 'operations');
      await operators.run('finance', reversal, 'operations');
      await operators.run('finance', reversal, 'operations');
      const summary = (await store.overview()).rows.find((row) => row.id === c.id);
      assert.ok(summary.approvedAt);
      assert.equal(summary.returned, true);
      assert.deepEqual(summary.bank, [settled.bankReference]);
      assert.equal(summary.returnReference, returned.returnReference);
      assert.ok(summary.docs.some((doc) => doc.id === documentId && doc.state === 'Sent'));
      const register = paymentRegister(await get());
      assert.equal(register.paid, 0);
      assert.equal(register.outstanding, expectedCents);
      assert.equal(register.rows[0].returnedCents, expectedCents);
      assert.equal(await bank.client.availableCents(), 500000);
      assert.equal(bank.submissions(), 1);
      console.log(
        (ssh ? 'SFTP' : 'Loopback HTTP') +
          ' synthetic exchange passed including 14 scenarios, verified archives, restart, one 835, delayed and corrupt acknowledgment recovery, bank timeout, reconciliation and post-settlement return.',
      );
    } finally {
      operators?.close();
      bank?.close();
      ssh?.close();
      if (!ssh) server.close();
      server.closeAllConnections();
      await Promise.all([worker?.close(), store.close()]);
    }
  });
}
