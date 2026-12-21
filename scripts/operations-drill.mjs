import { checkEnrollment } from './enrollment-drill.mjs';
import { checkServiceIsolation } from './service-isolation.mjs';
import { checkServiceDesk } from './service-clock-drill.mjs';
import { reviewReadiness } from '@rez-claims/domain/review-readiness';
import { createReceiptStore } from '@rez-claims/db';
import { browserSandbox as sandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import {
  claimTotals,
  template,
  assess,
  defaults,
  paymentRegister,
  Settings,
} from '@rez-claims/contracts';
import { createApiServer } from '@rez-claims/api';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
await sandbox((lab) =>
  stage(lab, 1, async ({ store, worker, ids: [batch] }) => {
    const get = async () => (await store.list(undefined, batch))[0];
    const run = await get();
    await checkEnrollment(lab);
    await checkServiceDesk(lab);
    await checkServiceIsolation(lab);
    const readiness = reviewReadiness(run);
    assert.equal(readiness.accepted, 11);
    assert.equal(readiness.matched, 0);
    assert.equal(readiness.candidates, 5);
    assert.equal(readiness.complete, true);
    const altered = structuredClone(run);
    const byName = (name) => altered.claims.find((c) => c.scenario === name);
    byName('professional').review.total++;
    byName('facility').review.evidence = [];
    byName('multi-line').review.lines[1].rate++;
    byName('multi-unit').documents = [];
    byName('modifier').escalated = true;
    assert.equal(reviewReadiness(altered).candidates, 0);
    assert.equal(reviewReadiness({ ...run, ready: false }).complete, false);
    const identity = (scenario) => run.claims.find((c) => c.scenario === scenario).personId;
    assert.equal(identity('bad-isa'), null);
    assert.ok(identity('professional'));
    assert.notEqual(identity('professional'), identity('facility'));
    for (const scenario of ['exact-duplicate', 'possible-duplicate'])
      assert.equal(identity(scenario), identity('professional'));
    assert.equal(run.claims.filter((c) => c.personId).length, 13);
    assert.ok(assess(run).every((x) => x.status === 'Passed'));
    assert.equal((await store.overview()).rows.length, 14);
    const config = { action: 'configure', version: 0, settings: defaults };
    const group = 'SYN-DEMO';
    const registration = {
      action: 'register_employer',
      group,
      revision: 0,
      issuer: 'SYN-ISSUER',
      roster: 'SYN-ROSTER',
    };
    const server = createApiServer(undefined, undefined, store, 'reviewer');
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      assert.equal(
        (await fetch('http://127.0.0.1:' + server.address().port + '/api/employers')).status,
        403,
      );
      assert.equal(
        (
          await fetch(
            'http://127.0.0.1:' + server.address().port + '/api/registered-report?batch=' + batch,
          )
        ).status,
        403,
      );
      for (const [route, payload] of [
        ['operations', config],
        ['operations', registration],
        ['local-runs', { id: randomUUID(), action: 'start', trigger: 'SETTLEMENT' }],
      ]) {
        const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + route, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-synthetic-run': '1',
            'x-role': 'admin',
          },
          body: JSON.stringify(payload),
        });
        assert.equal(res.status, 403);
      }
    } finally {
      server.close();
    }
    assert.equal(Settings.safeParse({ ...defaults, inbound: 'production/' }).success, false);
    await store.operate(config);
    await assert.rejects(store.operate(config));
    const admin = createApiServer(undefined, undefined, store, 'admin');
    admin.listen(0, '127.0.0.1');
    await once(admin, 'listening');
    try {
      const endpoint = 'http://127.0.0.1:' + admin.address().port + '/api/operations';
      const post = async (input) =>
        (
          await fetch(endpoint, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-synthetic-run': '1' },
            body: JSON.stringify(input),
          })
        ).status;
      const period = { start: '2026-01-01', end: '2026-12-31' };
      const route = {
        action: 'add_route',
        group,
        revision: 1,
        plan: 'SYN-PLAN',
        system: 'SYN-X',
        location: 'SYN-NORTH',
        contract: 'SYN-C',
        funding: 'SYN-F',
        schedule: 'SYN-V1',
        ...period,
      };
      const coverage = {
        action: 'add_coverage',
        group,
        revision: 2,
        personId: identity('professional'),
        plan: route.plan,
        eligibilityId: 'SYN-FAM',
        individual: 'SYN-1',
        ...period,
        end: '2026-06-30',
      };
      assert.equal(await post({ ...registration, group: 'invalid' }), 400);
      assert.equal(await post(route), 409);
      assert.equal(await post(registration), 200);
      assert.equal(await post(registration), 409);
      assert.equal(await post({ ...coverage, revision: 1 }), 409);
      assert.deepEqual((await Promise.all([post(route), post(route)])).sort(), [200, 409]);
      assert.equal(await post({ ...route, revision: 2 }), 409);
      assert.equal(await post({ ...coverage, personId: randomUUID() }), 409);
      assert.equal(await post(coverage), 200);
      assert.equal(await post({ ...coverage, revision: 3, personId: identity('facility') }), 409);
      assert.equal(
        await post({
          ...coverage,
          revision: 3,
          individual: 'SYN-2',
          personId: identity('facility'),
        }),
        200,
      );
      assert.equal(
        await post({ ...coverage, revision: 4, start: '2026-06-30', end: period.end }),
        409,
      );
      assert.equal(
        await post({
          ...coverage,
          revision: 4,
          start: '2026-07-01',
          end: period.end,
          eligibilityId: 'SYN-RENEW',
        }),
        200,
      );
      const records = await (await fetch(new URL('/api/employers', endpoint))).json();
      assert.equal(records.history.length, 5);
      assert.deepEqual(records.history[2].change, coverage);
      for (const entry of records.history) {
        const log = await store.audit({ search: entry.id });
        assert.equal(log.rows.length, 1);
        assert.equal(log.rows[0].action, entry.change.action.toUpperCase());
      }
      assert.deepEqual(await get(), run);
      const projected = async (role) => {
        const reader = createApiServer(undefined, undefined, store, role);
        reader.listen(0, '127.0.0.1');
        await once(reader, 'listening');
        try {
          const base = 'http://127.0.0.1:' + reader.address().port + '/api/';
          const summary = await (await fetch(base + 'operations')).json();
          const [detail] = await (await fetch(base + 'local-runs?batch=' + batch)).json();
          assert.equal(detail.claims.length, 14);
          const labels = {};
          for (const claim of detail.claims) {
            const row = summary.rows.find((r) => r.id === claim.id);
            assert.equal(row.coverageLabel, claim.coverageLabel);
            assert.ok(!('personId' in row));
            labels[claim.scenario] = claim.coverageLabel;
          }
          assert.doesNotMatch(JSON.stringify(summary.rows), /SYN-FAM|SYN-RENEW|SYN-PLAN/);
          return labels;
        } finally {
          reader.close();
        }
      };
      const labels = await projected('reviewer');
      assert.equal(labels.professional, group);
      assert.equal(labels.facility, group);
      assert.equal(labels['bad-isa'], 'Missing identity');
      assert.equal(labels['multi-line'], 'No coverage');
      for (const role of ['observer', 'finance', 'pricing'])
        assert.ok(Object.values(await projected(role)).every((x) => x === undefined));
      assert.deepEqual(await projected('benefits'), labels);

      console.log(
        'Employer permissions, concurrent edits, dependent isolation, renewal, audit and baseline isolation passed',
      );
      const settings = structuredClone(defaults);
      settings.connections.inbound = template('inbound', 'SFTP');
      settings.connections.inbound.path = 'rez-claims-demo/partner/inbound/';
      const save = () =>
        fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-synthetic-run': '1' },
          body: JSON.stringify({ action: 'configure', version: 1, settings }),
        });
      assert.equal((await save()).status, 200);
      assert.equal((await save()).status, 409);
      settings.connections.inbound.password = 'not-allowed';
      assert.equal((await save()).status, 400);
      delete settings.connections.inbound.password;
      assert.deepEqual((await (await fetch(endpoint)).json()).settings, settings);
    } finally {
      admin.close();
    }
    const cases = run.claims.filter((c) => ['professional', 'facility'].includes(c.scenario));
    for (const c of cases) await store.command({ action: 'approve', id: c.id, version: c.version });
    const input = {
      action: 'group',
      batch,
      total: 52500,
      items: cases.map((c) => ({ id: c.id, version: c.version + 1 })),
    };
    const consumed = async () =>
      (await get()).claims.filter((c) =>
        c.events.some((e) => e.action === 'APPROVE' && e.consumedAt),
      ).length;
    assert.equal(await consumed(), 0);
    // Fail on the last member so the transaction has to undo the first reservation.
    const last = input.items.at(-1).id;
    const prior = await get();
    const { rows: [source] } = await lab.db.query('SELECT canonical FROM local_claims WHERE id=$1', [last]);
    await lab.db.query(`UPDATE local_claims SET canonical=jsonb_set(canonical,'{lines,0,units}','"9"') WHERE id=$1`, [last]);
    try {
      await assert.rejects(store.operate(input), /SUBMISSION_MISMATCH/);
      assert.equal(await consumed(), 0);
      assert.equal(paymentRegister(await get()).reserved, 0);
      assert.equal((await lab.db.query('SELECT trace FROM local_reservation_groups WHERE batch_id=$1', [batch])).rowCount, 0);
    } finally {
      await lab.db.query('UPDATE local_claims SET canonical=$2 WHERE id=$1', [last, source.canonical]);
    }
    assert.deepEqual(await get(), prior);
    const corrupt = cases[1].id;
    const swap = async (claim, action, actor) =>
      lab.db.query('UPDATE local_events SET actor_id=$1 WHERE claim_id=$2 AND action=$3', [
        actor,
        claim,
        action,
      ]);
    const reviewerId = (await get()).claims
      .find((x) => x.id === corrupt)
      .events.find((e) => e.action === 'APPROVE').actor_id;
    const financeId = (
      await lab.db.query(
        "SELECT actor_id FROM local_roles WHERE batch_id=$1 AND role='payment_approver'",
        [batch],
      )
    ).rows[0].actor_id;
    assert.notEqual(reviewerId, financeId);
    await swap(corrupt, 'APPROVE', financeId);
    await assert.rejects(store.operate(input), /INVALID_RESULT/);
    assert.equal(await consumed(), 0);
    assert.equal(paymentRegister(await get()).reserved, 0);
    await swap(corrupt, 'APPROVE', reviewerId);
    await lab.db.query(
      "UPDATE local_events SET amount=amount+1 WHERE claim_id=$1 AND action='APPROVE'",
      [corrupt],
    );
    await assert.rejects(store.operate(input), /INVALID_RESULT/);
    assert.equal(await consumed(), 0);
    assert.equal(paymentRegister(await get()).reserved, 0);
    await lab.db.query(
      "UPDATE local_events SET amount=amount-1 WHERE claim_id=$1 AND action='APPROVE'",
      [corrupt],
    );
    const access = { action: 'access', batch, role: 'payment_approver', revoked: true };
    await store.operate(access);
    await assert.rejects(store.operate(input));
    await store.operate({ ...access, revoked: false });
    await assert.rejects(store.operate({ ...input, total: 1 }));
    await lab.db.query('UPDATE local_batches SET opening_cents=0 WHERE id=$1', [batch]);
    await assert.rejects(store.operate(input));
    assert.equal(paymentRegister(await get()).reserved, 0);
    await lab.db.query('UPDATE local_batches SET opening_cents=500000 WHERE id=$1', [batch]);
    const results = await Promise.allSettled([store.operate(input), store.operate(input)]);
    assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal(paymentRegister(await get()).reserved, 52500);
    assert.equal(await consumed(), 2);
    const c = cases.find((x) => x.scenario === 'professional');
    const initiate = { action: 'initiate', id: c.id, version: c.version + 2 };
    const groups = await lab.db.query('SELECT * FROM local_reservation_groups WHERE batch_id=$1', [
      batch,
    ]);
    assert.equal(groups.rowCount, 1);
    const manifest = groups.rows[0];
    assert.equal(manifest.total, 52500);
    assert.deepEqual(manifest.items.map((i) => i.id).sort(), cases.map((i) => i.id).sort());
    await assert.rejects(
      lab.db.query('UPDATE local_reservation_groups SET total=1 WHERE trace=$1', [manifest.trace]),
      /append only/,
    );
    const sibling = cases.find((x) => x.id !== c.id);
    const editTrace = (trace) =>
      lab.db.query(
        "UPDATE local_events SET evidence_ref=$1 WHERE claim_id=$2 AND action='RESERVE'",
        [trace, sibling.id],
      );
    for (const ref of [null, randomUUID()]) {
      await editTrace(ref);
      const blocked = await store.worklist({ kind: 'RESERVATION_MISMATCH' });
      assert.equal(blocked.total, 2);
      assert.deepEqual(blocked.items.map((i) => i.claim).sort(), cases.map((i) => i.id).sort());
      assert.ok(blocked.items.every((i) => !i.flags.includes('INITIATE')));
      assert.equal((await store.worklist({ kind: 'INITIATE' })).total, 0);
      assert.equal(
        (await store.alerts({})).rows.filter((i) => i.kind === 'Reservation mismatch').length,
        2,
      );
      await assert.rejects(store.command(initiate), /INVALID_GROUP_TRACE/);
      await assert.rejects(store.registeredReport(batch), /INVALID_GROUP_TRACE/);
    }
    await editTrace(manifest.trace);
    assert.equal((await store.worklist({ kind: 'RESERVATION_MISMATCH' })).total, 0);
    assert.equal((await store.worklist({ kind: 'INITIATE' })).total, 2);
    assert.ok(!(await store.alerts({})).rows.some((i) => i.kind === 'Reservation mismatch'));
    await lab.db.query(
      "UPDATE local_events SET amount=amount+1 WHERE claim_id=$1 AND action='RESERVE'",
      [sibling.id],
    );
    await assert.rejects(store.command(initiate), /INVALID_GROUP_TRACE/);
    await lab.db.query(
      "UPDATE local_events SET amount=amount-1 WHERE claim_id=$1 AND action='RESERVE'",
      [sibling.id],
    );
    await swap(c.id, 'RESERVE', reviewerId);
    await assert.rejects(store.command(initiate), /INVALID_RESULT/);
    await assert.rejects(store.registeredReport(batch), /INVALID_RESULT/);
    await swap(c.id, 'RESERVE', financeId);
    await lab.db.query(
      "UPDATE local_events SET amount=amount+1 WHERE claim_id=$1 AND action='RESERVE'",
      [c.id],
    );
    await assert.rejects(store.command(initiate), /INVALID_RESULT/);
    assert.equal((await get()).claims.find((x) => x.id === c.id).payment, 'RESERVED');
    await lab.db.query(
      "UPDATE local_events SET amount=amount-1 WHERE claim_id=$1 AND action='RESERVE'",
      [c.id],
    );
    await store.command(initiate);
    await store.command({
      action: 'settle',
      id: c.id,
      version: c.version + 3,
      confirmedCents: 12500,
      bankReference: randomUUID(),
    });
    const approvedRun = await get();
    assert.equal(reviewReadiness(approvedRun).matched, 2);
    const mismatch = structuredClone(approvedRun);
    mismatch.claims.find((row) => row.id === c.id).events.find((e) => e.action === 'APPROVE')
      .amount++;
    assert.equal(reviewReadiness(mismatch).conflicts, 1);
    const paidReport = await store.registeredReport(batch);
    assert.equal(paidReport.excluded, 0);
    assert.equal(paidReport.groups.length, 1);
    assert.equal(paidReport.groups[0].group, group);
    assert.equal(paidReport.groups[0].totals.people, 2);
    assert.equal(paidReport.groups[0].totals.approved, 52500);
    assert.equal(paidReport.groups[0].totals.net, 12500);
    assert.equal(paidReport.groups[0].totals.outstanding, 40000);
    const settled = claimTotals((await store.overview()).rows);
    assert.equal(settled.paid, 12500);
    assert.equal(settled.outstanding, 40000);
    assert.equal(settled.approved, 2);
    assert.ok(settled.averageMinutes !== null);
    const ret = {
      action: 'return_payment',
      id: c.id,
      version: c.version + 4,
      reference: randomUUID(),
    };
    await swap(c.id, 'RESERVE', reviewerId);
    // The reservation actor is checked by the bank evidence gate before return validation.
    await assert.rejects(store.operate(ret), /BANK_EVIDENCE_MISMATCH/);
    const ledger = async () => (await lab.db.query(
      'SELECT matched, net_paid FROM local_ledger_balances WHERE batch_id=$1', [batch])).rows[0];
    assert.deepEqual(await ledger(), { matched: false, net_paid: null });
    assert.equal(paymentRegister(await get()).paid, 12500);
    await swap(c.id, 'RESERVE', financeId);
    assert.deepEqual(await ledger(), { matched: true, net_paid: '12500' });
    await store.operate(ret);
    await store.operate(ret);
    assert.deepEqual(await ledger(), { matched: true, net_paid: '0' });
    await assert.rejects(store.operate({ ...ret, reference: randomUUID() }));
    assert.equal(paymentRegister(await get()).paid, 0);
    assert.equal((await store.overview()).rows.filter((c) => c.returned).length, 1);
    const returnedReport = await store.registeredReport(batch);
    assert.equal(returnedReport.ledgerNet, 0);
    assert.equal(returnedReport.groups[0].totals.returned, 12500);
    assert.equal(returnedReport.groups[0].totals.outstanding, 52500);
    const reversed = claimTotals((await store.overview()).rows);
    assert.equal(reversed.returned, 12500);
    assert.equal(reversed.paid, 0);
    assert.equal(reversed.outstanding, 52500);
    const id = randomUUID(),
      replayOf = run.claims.find((c) => c.claim === 'HELD').id;
    await store.command({ action: 'start', id, replayOf, trigger: 'SETTLEMENT' });
    for (let i = 0; i < 4 && (await store.pending()).length; i++) await worker.tick();
    assert.equal((await store.overview()).runs.find((r) => r.id === id).replay, replayOf);
    assert.ok((await get()).claims.some((c) => c.id === replayOf && c.claim === 'HELD'));
    const receipts = createReceiptStore(lab.url);
    try {
      for (const scenario of ['bad-isa', 'reused-control']) {
        const source = run.claims.find((c) => c.scenario === scenario);
        const fresh = randomUUID();
        await store.command({
          action: 'start',
          trigger: 'SETTLEMENT',
          id: fresh,
          replayOf: source.id,
        });
        for (let n = 0; n < 4 && (await store.pending()).length; n++) await worker.tick();
        const result = (await store.list(undefined, fresh))[0].claims.find(
          (c) => c.scenario === scenario,
        );
        assert.equal(result.claim, 'REVIEW');
        assert.ok(result.personId);
        if (source.personId) assert.equal(result.personId, source.personId);
        assert.notEqual(source.receipt, result.receipt);
        assert.ok((await receipts.detail(result.receipt)).claim);
        assert.equal((await receipts.detail(source.receipt)).state, 'REJECTED');
        await store.command({ action: 'approve', id: result.id, version: result.version }, 'reviewer');
        const approved = (await store.list(undefined, fresh))[0].claims.find(c => c.id === result.id);
        assert.equal(approved.claim, 'APPROVED');
      }
    } finally {
      await receipts.close();
    }
    assert.ok(
      (await store.worklist({ kind: 'BANK_RETURN', hours: '0', page: '0' })).items.some(
        (x) => x.claim === c.id,
      ),
    );
    assert.ok((await store.alerts({})).rows.some((x) => x.kind === 'Bank return'));
    const duplicate = run.claims.find((row) => row.scenario === 'possible-duplicate');
    await store.command({ action: 'resolve', id: duplicate.id, version: duplicate.version });
    const resolved = reviewReadiness(await get()).rows.find((row) => row.claim.id === duplicate.id);
    assert.equal(resolved.claim.claim, 'REVIEW');
    assert.equal(resolved.candidate, false);
    assert.ok(resolved.issues.includes('Exception history'));
    const first = await store.audit({ search: '' });
    assert.ok(first.next);
    const more = await store.audit({ search: '', cursor: first.next });
    assert.ok(more.rows.length > 0);
    assert.ok(more.rows.every((r) => !first.rows.some((f) => f.id === r.id)));
    const history = await store.audit({ search: c.id });
    assert.ok(history.rows.some((r) => r.action === 'PAYMENT_RETURNED'));
    console.log(
      '14 cases, access, settings, rollback, concurrent reservation, return and linked replay passed',
    );
  }),
);

// A genuine reservation in a separate run cannot borrow a group's trace.
await sandbox((lab) =>
  stage(lab, 2, async ({ store, ids, rows }) => {
    const [first, other] = rows;
    for (const row of rows)
      await store.command({ action: 'approve', id: row.id, version: row.version }, 'reviewer');
    await store.operate({
      action: 'group',
      batch: ids[0],
      total: 12500,
      items: [{ id: first.id, version: first.version + 1 }],
    });
    await store.command({ action: 'reserve', id: other.id, version: other.version + 1 }, 'finance');
    const trace = (
      await lab.db.query('SELECT trace FROM local_reservation_groups WHERE batch_id=$1', [ids[0]])
    ).rows[0].trace;
    const swap = (ref) =>
      lab.db.query(
        "UPDATE local_events SET evidence_ref=$1 WHERE claim_id=$2 AND action='RESERVE'",
        [ref, other.id],
      );
    const initiate = (row) =>
      store.command({ action: 'initiate', id: row.id, version: row.version + 2 }, 'finance');
    await swap(trace);
    for (const batch of ids) {
      const scoped = await store.alerts({ batch });
      assert.equal(scoped.total, 1);
      assert.equal(scoped.rows[0].batch, batch);
      assert.equal(scoped.rows[0].kind, 'Reservation mismatch');
    }
    assert.equal((await store.alerts({ batch: randomUUID() })).total, 0);
    for (const row of rows) await assert.rejects(initiate(row), /INVALID_GROUP_TRACE/);
    await swap(randomUUID());
    await assert.rejects(initiate(other), /INVALID_GROUP_TRACE/);
    await initiate(first);
    await swap(null);
    await initiate(other);
    console.log(
      'Foreign trace, unexpected membership, missing manifest and independent reservations passed',
    );
  }),
);
