import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import {
  manualRemittance,
  pilotEvidence,
  reviewReadiness,
  readinessSummary,
} from '@rez-claims/domain/review-readiness';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

// Each release mode uses its own generated data and isolated local database.
// Deliberate evidence faults affect only copies of returned records.
for (const trigger of ['SETTLEMENT', 'INITIATION'])
  await browserSandbox((lab) =>
    stage(
      lab,
      1,
      async ({ store, worker, ids: [batch] }) => {
        const snapshot = async () => (await store.list(undefined, batch))[0];
        const initial = await snapshot();
        assert.equal(initial.trigger, trigger);
        const manual = (run) => manualRemittance(run).cases[0];
        assert.equal(manual(initial).status, 'Pending');
        const amounts = (item) => item.comparison.map((row) => row.observedCents);
        assert.deepEqual(amounts(manual(initial)), [30000, 17500, 12500, null, null]);
        assert.deepEqual(amounts(manualRemittance(initial).cases[1]), [60000, 20000, 40000, null, null]);
        const rows = pilotEvidence(initial);
        assert.equal(rows.length, 14);
        assert.deepEqual(
          rows
            .filter((r) => r.status !== 'Passed' || r.issues.length)
            .map((r) => [r.scenario, r.status, r.issues]),
          [],
        );
        const professional = (run) => run.claims.find((c) => c.scenario === 'professional');
        const check = (run) => pilotEvidence(run).find((r) => r.scenario === 'professional');
        for (const mutate of [
          (c) => c.documents.push(c.documents[0]),
          (c) => (c.documents[0].acknowledgment.receipt = randomUUID()),
          (c) => (c.documents[0].sha256 = 'invalid'),
          (c) => c.events.splice(0, 1),
          (c) => c.review.total++,
          (c) => (c.acknowledgmentIssue = true),
        ]) {
          const run = structuredClone(initial);
          mutate(professional(run));
          assert.equal(check(run).status, 'Failed');
        }
        const rules = readinessSummary(initial);
        assert.equal(rules.candidates, 5);
        assert.equal(rules.pending, 5);
        assert.equal(rules.automaticFinalization, false);
        assert.doesNotMatch(
          JSON.stringify(rules),
          /SYN-|receipt|memberId|sha256|claimReference|actor_id|employee_id|[a-f0-9]{8}-[a-f0-9]{4}-/i,
        );
        for (const key of ['id', 'receipt', 'scenario']) {
          const invalid = structuredClone(initial);
          invalid.claims[0][key] = invalid.claims[1][key];
          assert.deepEqual(readinessSummary(invalid), { complete: false });
          assert.equal(reviewReadiness(invalid).candidates, 0);
        }
        for (const issue of [
          'PATIENT_LINK_MISMATCH',
          'ROSTER_MISMATCH',
          'REFERENCE_MISMATCH',
          'SCHEDULE_MISMATCH',
          'DUPLICATE_EVIDENCE_MISMATCH',
        ]) {
          const changed = structuredClone(initial);
          professional(changed).referenceIssues = [issue];
          const result = readinessSummary(changed);
          assert.equal(result.candidates, 4);
          assert.equal(result.evidenceConflicts, 1);
        }
        for (const change of [
          (c) => (c.acknowledgmentIssue = true),
          (c) => c.documents.push(c.documents[0]),
          (c) => (c.documents[0].acknowledgment.kind = 'TA1'),
          (c) => c.documents[0].acknowledgment.errors.push('INVALID'),
          (c) => (c.documents[0].sha256 = 'invalid'),
          (c) => c.events.reverse(),
          (c) => c.events.push(c.events[1]),
          (c) => c.review.evidence.push({ ...c.review.evidence[0], covered: false }),
        ]) {
          const changed = structuredClone(initial);
          change(professional(changed));
          assert.equal(reviewReadiness(changed).candidates, 4);
        }
        for (const flag of ['submissionIssue', 'comparisonIssue', 'reassessmentPending']) {
          const changed = structuredClone(initial);
          professional(changed)[flag] = true;
          assert.equal(readinessSummary(changed).candidates, 4);
          assert.equal(readinessSummary(changed).evidenceConflicts, 1);
        }
        const pendingReview = structuredClone(initial);
        const held = pendingReview.claims.find((c) => c.scenario === 'zero-pay');
        held.reassessmentPending = true;
        assert.equal(pilotEvidence(pendingReview).find((r) => r.c === held).status, 'Passed');
        assert.equal(readinessSummary(pendingReview).evidenceConflicts, 0);
        const patientConflict = structuredClone(initial);
        professional(patientConflict).patientLinkProblems = ['MEMBER'];
        assert.equal(readinessSummary(patientConflict).candidates, 4);
        assert.equal(check(patientConflict).status, 'Failed');
        const dated = structuredClone(initial);
        const service = dated.claims.find((c) => c.scenario === 'multi-line');
        const secondCheck = service.review.evidence[1];
        secondCheck.verifiedThrough = secondCheck.date;
        assert.equal(readinessSummary(dated).candidates, 5);
        secondCheck.verifiedThrough = '2025-12-31';
        assert.equal(readinessSummary(dated).candidates, 4);
        assert.equal(readinessSummary(dated).evidenceConflicts, 1);
        assert.equal(pilotEvidence(dated).find((r) => r.c === service).status, 'Failed');
        secondCheck.verifiedThrough = secondCheck.date;
        service.submission.lines[1].lineNo = service.submission.lines[0].lineNo;
        assert.equal(readinessSummary(dated).candidates, 4);
        const conflict = structuredClone(initial);
        conflict.claims.find((c) => c.scenario === 'multi-line').review.evidence[1].covered = false;
        assert.equal(reviewReadiness(conflict).candidates, 4);
        const duplicate = initial.claims.find((c) => c.scenario === 'possible-duplicate');
        await store.command(
          { action: 'resolve', id: duplicate.id, version: duplicate.version },
          'reviewer',
        );
        const resolved = pilotEvidence(await snapshot()).find(
          (r) => r.scenario === 'possible-duplicate',
        );
        assert.equal(resolved.status, 'Passed');
        assert.equal(resolved.next, 'Review price');
        const act = async (action, extra = {}) => {
          const { id, version } = professional(await snapshot());
          await store.command(
            { action, id, version, ...extra },
            action === 'approve' ? 'reviewer' : action === 'acknowledge' ? 'admin' : 'finance',
          );
          const result = check(await snapshot());
          assert.equal(result.status, 'Passed');
          assert.deepEqual(result.issues, []);
          return result.next;
        };
        assert.equal(await act('approve'), 'Reserve funds');
        const approved = await snapshot();
        assert.equal(readinessSummary(approved).matched, 1);
        const invalidAudit = structuredClone(approved);
        professional(invalidAudit).approvalAuditIssue = true;
        const audit = readinessSummary(invalidAudit);
        assert.equal(audit.candidates, 5);
        assert.equal(audit.decisionMismatches, 1);
        assert.equal(audit.matched, 0);
        assert.equal(check(invalidAudit).status, 'Failed');
        assert.equal(manual(invalidAudit).status, 'Check evidence');
        for (const alter of [
          (events, a) => events.push(a),
          (events, a) => (a.actor_id = randomUUID()),
          (events, a) => a.amount++,
          (events, a) => events.splice(1, 0, ...events.splice(events.indexOf(a), 1)),
        ]) {
          const changed = structuredClone(approved);
          const events = professional(changed).events;
          alter(
            events,
            events.find((e) => e.action === 'APPROVE'),
          );
          const comparison = readinessSummary(changed);
          assert.equal(comparison.decisionMismatches, 1);
          assert.equal(comparison.matched, 0);
          assert.equal(comparison.candidates, 5);
        }
        assert.equal(await act('reserve'), 'Initiate payment');
        const early = trigger === 'INITIATION';
        const settle = () => act('settle', { confirmedCents: 12500, bankReference: randomUUID() });
        assert.equal(await act('initiate'), early ? 'Await 835 publication' : 'Confirm settlement');
        if (!early) {
          await worker.tick();
          assert.equal(
            professional(await snapshot()).documents.some((d) => d.kind === '835'),
            false,
          );
          assert.equal(await settle(), 'Await 835 publication');
        }
        await worker.tick();
        const sent = check(await snapshot());
        assert.equal(sent.next, early ? 'Confirm settlement' : 'Await 835 response');
        const documentId = sent.c.documents.find((d) => d.kind === '835').id;
        const checkPendingReply = async (scenario, settled) => {
          const copy = structuredClone(await snapshot());
          const item = copy.claims.find((claim) => claim.scenario === scenario);
          const doc = item.documents.find((d) => d.kind === '835');
          const result = () => pilotEvidence(copy).find((r) => r.scenario === scenario);
          for (const [response, label] of [
            ['999_ACCEPTED', '999 acceptance'], ['999_REJECTED', '999 rejection'],
            ['TA1_REJECTED', 'TA1 rejection'],
          ]) {
            item.pendingReply = { documentId: doc.id, response, receiptId: randomUUID() };
            const next = 'Operations · Confirm archived ' + label +
              (settled ? '' : ' · Finance · Confirm settlement');
            assert.equal(result().next, next);
            assert.deepEqual(result().issues, []);
            const manualCase = manualRemittance(copy).cases.find((c) => c.scenario === scenario);
            assert.equal(manualCase.status, 'Pending');
            assert.equal(manualCase.next, next);
          }
          item.pendingReply.documentId = randomUUID();
          assert.equal(result().next, 'Verify the 835 response');
          item.pendingReply.documentId = doc.id;
          item.responseIssue = true;
          assert.equal(result().next, 'Verify the 835 response');
        };
        await checkPendingReply('professional', !early);
        const reply = {
          action: 'acknowledge',
          id: sent.c.id,
          version: sent.c.version,
          documentId,
          response: '999_ACCEPTED',
        };
        await assert.rejects(store.command(reply, 'finance'), /ROLE_DENIED/);
        await assert.rejects(
          store.command({ ...reply, documentId: randomUUID() }, 'admin'),
          /UNMATCHED_RESPONSE/,
        );
        await store.command(reply, 'admin');
        await store.command(reply, 'admin');
        await assert.rejects(
          store.command({ ...reply, response: '999_REJECTED' }, 'admin'),
          /CONFLICTING_RESPONSE/,
        );
        const afterReply = check(await snapshot());
        assert.equal(afterReply.c.events.filter((e) => e.action === '999_ACCEPTED').length, 1);
        assert.equal(afterReply.next, early ? 'Confirm settlement' : 'Reconcile payment');
        if (early) {
          await assert.rejects(
            store.command(
              { action: 'reconcile', id: sent.c.id, version: afterReply.c.version },
              'finance',
            ),
          );
          assert.equal(await settle(), 'Reconcile payment');
        }
        assert.equal(await act('reconcile'), 'Reconciled');
        const done = await snapshot();
        assert.equal(manual(done).status, 'Verified locally', manual(done).next);
        assert.deepEqual(amounts(manual(done)), [30000, 17500, 12500, 12500, 12500]);
        assert.ok(manual(done).comparison.every((row) => row.result === 'Match'));
        for (const source of ['settlement', '835']) {
          const copy = structuredClone(done);
          const c = professional(copy);
          const index = source === 'settlement' ? 3 : 4;
          const entries = source === 'settlement' ? c.events : c.documents;
          const entry = entries.find((e) => e.action === 'SETTLE' || e.kind === '835');
          if (source === 'settlement') entry.amount = 0;
          else entry.summary.amount = 0;
          assert.equal(manual(copy).comparison[index].observedCents, 0);
          assert.equal(manual(copy).comparison[index].result, 'Mismatch');
          assert.equal(manual(copy).status, 'Check evidence');
          entries.push(structuredClone(entry));
          assert.equal(manual(copy).comparison[index].observedCents, null);
          assert.equal(manual(copy).comparison[index].result, 'Multiple records');
          assert.equal(manual(copy).status, 'Check evidence');
        }
        for (const override of [
          { s3Demo: true },
          { referenceVersion: randomUUID() },
          { trigger: 'UNKNOWN' },
          { replayOf: randomUUID() },
          { ready: false },
        ]) {
          const excluded = manual({ ...done, ...override });
          assert.equal(excluded.status, 'Pending');
          assert.ok(amounts(excluded).every((value) => value === null));
        }
        for (const mutate of [
          (c) => (c.submission.type = '837I'),
          (c) => (c.documents.find((d) => d.kind === '835').sentAt = '2000-01-01T00:00:00Z'),
          (c) => (c.documents.find((d) => d.kind === '835').summary.claim = 'other'),
          (c) => c.review.lines[0].adjustment++,
        ]) {
          const copy = structuredClone(done);
          mutate(professional(copy));
          assert.equal(manual(copy).status, 'Check evidence');
        }
        for (const mutate of [
          (c) => c.documents.find((d) => d.kind === '835').summary.amount++,
          (c) => (c.documents.find((d) => d.kind === '835').response = '999_REJECTED'),
          (c) => c.events.find((e) => e.action === 'SETTLE').amount++,
          (c) => (c.events.find((e) => e.action === 'RESERVE').actor_id = null),
          (c) => (c.events = c.events.filter((e) => e.action !== 'RECONCILE')),
        ]) {
          const copy = structuredClone(done);
          mutate(professional(copy));
          assert.equal(check(copy).status, 'Passed');
          assert.ok(check(copy).issues.length);
          assert.equal(manual(copy).status, 'Check evidence');
          assert.notEqual(check(copy).next, 'Reconciled');
        }
        const post = {
          action: 'return_payment',
          id: sent.c.id,
          version: professional(done).version,
          reference: randomUUID(),
        };
        await store.operate(post);
        await store.operate(post);
        assert.equal(manual(await snapshot()).status, 'Check evidence');
        assert.equal(manual(await snapshot()).returned, true);
        const returned = check(await snapshot());
        assert.deepEqual(returned.issues, ['Review bank return']);
        assert.equal(returned.c.events.filter((e) => e.action === 'PAYMENT_RETURNED').length, 1);
        const report = await store.registeredReport(batch);
        assert.equal(report.totals.returned, 12500);
        assert.equal(report.totals.net, 0);
        assert.equal(report.totals.outstanding, 12500);
        const second = initial.claims.find((c) => c.scenario === 'facility');
        const getSecond = async () =>
          pilotEvidence(await snapshot()).find((r) => r.scenario === 'facility');
        for (const action of ['approve', 'reserve', 'initiate', 'settle']) {
          const c = (await getSecond()).c;
          await store.command(
            {
              action,
              id: c.id,
              version: c.version,
              ...(action === 'settle'
                ? { confirmedCents: 40000, bankReference: randomUUID() }
                : {}),
            },
            action === 'approve' ? 'reviewer' : 'finance',
          );
        }
        await worker.tick();
        const facility = (await getSecond()).c;
        await checkPendingReply('facility', true);
        await store.command(
          {
            action: 'acknowledge',
            id: second.id,
            version: facility.version,
            documentId: facility.documents.find((d) => d.kind === '835').id,
            response: early ? 'TA1_REJECTED' : '999_REJECTED',
          },
          'admin',
        );
        const rejected = await getSecond();
        assert.equal(manualRemittance(await snapshot()).cases[1].status, 'Check evidence');
        assert.equal(rejected.status, 'Passed');
        assert.deepEqual(rejected.issues, ['Review rejected 835']);
        const delivery = rejected.c.documents.find((d) => d.kind === '835');
        await store.operate({
          action: 'review_rejection',
          id: second.id,
          version: rejected.c.version,
          documentId: delivery.id,
          digest: delivery.sha256,
          response: delivery.response,
        });
        const reviewed = await getSecond();
        assert.deepEqual(reviewed.issues, ['Await 835 correction instructions']);
        assert.equal(reviewed.next, 'Await 835 correction instructions');
        const changed = await snapshot();
        changed.claims.find((c) => c.id === second.id).events.at(-1).evidence_ref = randomUUID();
        assert.deepEqual(pilotEvidence(changed).find((r) => r.scenario === 'facility').issues, [
          'Review rejected 835',
        ]);
        await assert.rejects(
          store.command(
            { action: 'reconcile', id: second.id, version: reviewed.c.version },
            'finance',
          ),
        );
        const returnReference = randomUUID();
        await store.operate({
          action: 'return_payment', id: second.id, version: reviewed.c.version, reference: returnReference,
        });
        const combined = (await getSecond()).c;
        const caseWithReturn = manualRemittance(await snapshot()).cases[1];
        assert.equal(caseWithReturn.returned, true);
        assert.equal(caseWithReturn.reply, early ? 'TA1 rejected' : '999 rejected');
        assert.equal(caseWithReturn.next, 'Review bank return · Await 835 correction instructions');
        await store.operate({
          action: 'review_return',
          id: second.id,
          version: combined.version,
          settlementReference: combined.events.find((e) => e.action === 'SETTLE').bank_reference,
          returnReference,
          amount: 40000,
        });
        const finalCase = manualRemittance(await snapshot()).cases[1];
        assert.equal(finalCase.status, 'Check evidence');
        assert.equal(finalCase.next, 'Return reviewed · Unpaid · Finance follow-up required · Await 835 correction instructions');
        const final = (await getSecond()).c;
        assert.deepEqual(final.documents, rejected.c.documents);
        assert.equal(final.events.filter((e) => e.action === 'INITIATE').length, 1);
        assert.equal(final.events.filter((e) => e.action === 'RECONCILE').length, 0);
        assert.equal((await store.registeredReport(batch)).totals.net, 0);
        await assert.rejects(store.command(
          { action: 'reconcile', id: second.id, version: final.version }, 'finance',
        ));
        console.log(
          trigger,
          '14 baselines, duplicate resolution, 11 faults, repeated replies, returns and rejected facility 835 passed.',
        );
      },
      trigger,
    ),
  );

// One reservation funds two distinct transfers. Replies are always per document.
for (const trigger of ['INITIATION', 'SETTLEMENT']) {
  await browserSandbox((lab) => stage(lab, 1, async ({ store, worker, ids: [batch] }) => {
    const snapshot = async () => (await store.list(undefined, batch))[0];
    const row = async (name) => pilotEvidence(await snapshot()).find((r) => r.scenario === name);
    const move = async (name, action, extra = {}) => {
      const { id, version } = (await row(name)).c;
      const role = action === 'approve' ? 'reviewer' : action === 'acknowledge' ? 'admin' : 'finance';
      await store.command({ action, id, version, ...extra }, role);
    };
    const items = [];
    for (const name of ['professional', 'facility']) {
      await move(name, 'approve');
      const { id, version } = (await row(name)).c;
      items.push({ id, version });
    }
    await store.operate({ action: 'group', batch, items, total: 52500 });
    for (const [name, confirmedCents] of [['professional', 12500], ['facility', 40000]]) {
      await move(name, 'initiate');
      if (trigger === 'INITIATION') await worker.tick();
      await move(name, 'settle', { confirmedCents, bankReference: randomUUID() });
    }
    await worker.tick();
    const fileId = async (name) => (await row(name)).c.documents.find((d) => d.kind === '835').id;
    const accepted = { documentId: await fileId('professional'), response: '999_ACCEPTED' };
    const rejected = { documentId: await fileId('facility'),
      response: trigger === 'INITIATION' ? 'TA1_REJECTED' : '999_REJECTED' };
    assert.notEqual(accepted.documentId, rejected.documentId);
    await assert.rejects(move('professional', 'acknowledge', rejected), /UNMATCHED_RESPONSE/);
    await move('facility', 'acknowledge', rejected);
    assert.equal((await row('professional')).next, 'Await 835 response');
    await move('professional', 'acknowledge', accepted);
    await move('professional', 'reconcile');
    await assert.rejects(move('facility', 'reconcile'));
    const successful = await row('professional');
    const failed = await row('facility');
    assert.equal(successful.next, 'Reconciled');
    assert.equal(successful.reply, accepted.response);
    assert.equal(failed.next, 'Review rejected 835');
    assert.equal(failed.reply, rejected.response);
    assert.deepEqual(successful.reservation, { verified: true, number: 1, claims: 2, approvedCents: 52500 });
    assert.deepEqual(failed.reservation, successful.reservation);
    const run = await snapshot();
    for (const mutate of [
      (copy) => { copy.reservationGroups = []; },
      (copy) => { copy.reservationGroups[0].verified = false; },
      (copy) => { copy.reservationGroups[0].total++; },
      (copy) => { copy.reservationGroups.push(copy.reservationGroups[0]); },
    ]) {
      const copy = structuredClone(run);
      mutate(copy);
      const affected = pilotEvidence(copy).filter((r) => r.reservation);
      assert.equal(affected.length, 2);
      for (const entry of affected) {
        assert.deepEqual(entry.reservation, { verified: false });
        assert.ok(entry.issues.includes('Check the payment batch'));
      }
    }
    console.log(trigger, 'Grouped claims retained independent 835 responses and reconciliation.');
  }, trigger));
}
