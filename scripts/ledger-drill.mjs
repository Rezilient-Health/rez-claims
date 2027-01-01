import { once } from 'node:events';
import { createApiServer } from '@rez-claims/api';
import { matchesTimeline } from '@rez-claims/contracts';
import { verifyPostingCase } from './posting-followup.mjs';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { stage } from './contention.mjs';
import { sandbox, archiveDatabase } from './recovery-lab.mjs';
import { postingPosition, compareLocalClose, ledgerMatches, registerOnHold, paymentRegister } from '@rez-claims/contracts';

async function databaseBalances(db, batch) {
  const { rows: [row] } = await db.query(
    'SELECT * FROM local_ledger_balances WHERE batch_id=$1', [batch]);
  assert.equal(row.matched, true);
  assert.equal(row.reconstructed, '0');
  return ['entries', 'available', 'reserved', 'in_flight', 'net_paid', 'returned'].map((key) => {
    assert.notEqual(row[key], null);
    return Number(row[key]);
  });
}
const postings = async (db, batch) => (await db.query(
  'SELECT * FROM local_ledger_entries WHERE batch_id=$1 ORDER BY posting_key', [batch])).rows;

await sandbox(async (lab) => {
  const { db } = lab;
  await stage(lab, 1, async ({ store, ids: [batch], worker }) => {
    const snapshot = async () => (await store.list(undefined, batch))[0];
    const claim = async (scenario) => (await snapshot()).claims.find((c) => c.scenario === scenario);
    const command = async (name, action, extras = {}) => {
      const { id, version } = await claim(name);
      return { id, version, action, ...extras };
    };
    // Fixed cents from the two generated cases. In-flight is part of reserved.
    async function check(...expected) {
      assert.deepEqual(await databaseBalances(db, batch), expected);
      const run = await snapshot();
      assert.ok(ledgerMatches(run));
      const { balances, ...history } = run.ledger;
      assert.deepEqual(
        [history.entries, balances.available, balances.reserved, balances.inFlight,
          balances.netPaid, balances.returned], expected,
      );
      assert.equal(registerOnHold({ ...run, ledger: null }), true);
      for (const key of Object.keys(balances)) {
        const changed = { ...history, balances: { ...balances, [key]: balances[key] + 1 } };
        assert.equal(registerOnHold({ ...run, ledger: changed }), true, key);
      }
      const register = paymentRegister(run);
      const [, available, reserved, , paid, returned] = expected;
      assert.deepEqual([register.reserved, register.paid, register.returned], [reserved, paid, returned]);
      assert.equal(available + reserved + paid + returned, 500000);
      assert.equal((await store.registeredReport(batch)).ledgerNet, paid);
    }
    // Dispute the original funding time without changing any claim or amount.
    async function disputed(submit) {
      const shift = (seconds) => db.query(
        "UPDATE local_batches SET created_at=created_at + $2::int * interval '1 second' WHERE id=$1",
        [batch, seconds],
      );
      await shift(1);
      try {
        const held = await snapshot();
        assert.equal(registerOnHold(held), true);
        const entries = await postings(db, batch);
        await assert.rejects(submit, /LEDGER_CONFLICT/);
        assert.deepEqual(await snapshot(), held);
        assert.deepEqual(await postings(db, batch), entries);
      } finally {
        await shift(-1);
      }
    }
    const a = 'professional';
    const b = 'facility';
    await check(1, 500000, 0, 0, 0, 0);
    for (const name of [a, b]) await store.command(await command(name, 'approve'), 'reviewer');
    // A partial response that omits the entire journal must block export
    // just as an explicit null journal does. Restore evidence without edits.
    const approved = await snapshot();
    const { ledger, ...partialRun } = approved;
    let result = partialRun;
    const server = createApiServer(undefined, undefined, { ...store, list: async () => [result] });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const download = () => fetch('http://127.0.0.1:' + server.address().port + '/api/payment-register.csv?batch=' + batch);
      for (result of [partialRun, { ...partialRun, ledger: null }]) {
        const response = await download();
        assert.equal(response.status, 409);
        assert.equal(response.headers.has('content-disposition'), false);
        assert.equal(registerOnHold(result), true);
      }
      result = approved;
      assert.equal((await download()).status, 200);
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
    const items = (await Promise.all([claim(a), claim(b)])).map(({ id, version }) => ({ id, version }));
    const group = { action: 'group', batch, total: 52500, items };
    await assert.rejects(store.operate({ ...group, total: 52501 }));
    await check(1, 500000, 0, 0, 0, 0);
    // An incomplete second approval must not consume the first or reserve any money.
    const setAmount = (amount) => db.query(
      "UPDATE local_events SET amount=$2 WHERE claim_id=$1 AND action='APPROVE'",
      [items[1].id, amount],
    );
    await setAmount(null);
    try {
      await assert.rejects(store.operate(group), /INVALID_RESULT/);
      assert.equal((await claim(a)).payment, 'NONE');
      assert.equal((await claim(b)).payment, 'NONE');
      assert.equal((await claim(a)).events.find(e => e.action === 'APPROVE').consumedAt, null);
      assert.equal((await postings(db,batch)).length, 1);
    } finally {
      await setAmount(40000);
    }
    // Force the second posting to fail after the first has been written.
    // The temporary constraint lives only in this disposable drill database.
    const prepared = await snapshot();
    await db.query(`ALTER TABLE local_ledger_entries ADD CONSTRAINT simulate_posting_failure
      CHECK (kind <> 'PAYMENT_RESERVED' OR amount_cents <> 40000)`);
    try {
      await assert.rejects(store.operate(group), /simulate_posting_failure/);
      assert.deepEqual(await snapshot(), prepared);
      await check(1, 500000, 0, 0, 0, 0);
    } finally {
      await db.query('ALTER TABLE local_ledger_entries DROP CONSTRAINT simulate_posting_failure');
    }
    const race = async (submit) => {
      const results = await Promise.allSettled([submit(), submit()]);
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    };
    await disputed(() => store.operate(group));
    await race(() => store.operate(group));
    await check(3, 447500, 52500, 0, 0, 0);
    // Rehearse inconsistent imported history without touching committed postings.
    // Even matching source rows and a balanced batch cannot prove each payment.
    async function verifyHold(write, expected) {
      await db.query('BEGIN');
      try {
        await write();
        const { rows } = await db.query(
          'SELECT posting_key FROM local_ledger_discrepancies WHERE batch_id=$1', [batch]);
        assert.deepEqual(rows.map(row => row.posting_key).sort(), expected.sort());
        const { rows: [balance] } = await db.query(
          'SELECT * FROM local_ledger_balances WHERE batch_id=$1', [batch]);
        assert.equal(balance.matched, false);
        for (const key of ['funded','available','reserved','in_flight','net_paid','returned'])
          assert.equal(balance[key], null, key);
      } finally {
        await db.query('ROLLBACK');
      }
    }
    await verifyHold(() => db.query(`
      INSERT INTO local_events(claim_id,revision,action,actor,amount)
      SELECT claim_id,revision+1,'INITIATE','local bank',52500-amount
      FROM local_events WHERE action='RESERVE' AND claim_id=ANY($1::uuid[])`,
      [items.map(item => item.id)]), items.map(item => 'PAYMENT_INITIATED:' + item.id));
    await verifyHold(() => db.query(`
      INSERT INTO local_events(claim_id,revision,action,actor,amount,bank_reference)
      SELECT claim_id,revision+1,'SETTLE','local bank',amount,gen_random_uuid()
      FROM local_events WHERE action='RESERVE' AND claim_id=$1`, [items[0].id]),
      ['PAYMENT_SETTLED:' + items[0].id]);
    await check(3, 447500, 52500, 0, 0, 0);
    for (const name of [a, b]) {
      const initiate = await command(name, 'initiate');
      await disputed(() => store.command(initiate, 'finance'));
      await race(() => store.command(initiate, 'finance'));
    }
    await check(5, 447500, 52500, 52500, 0, 0);
    await store.command(await command(a, 'settle', {
      confirmedCents: 12501, bankReference: randomUUID(),
    }), 'finance');
    await check(5, 447500, 52500, 52500, 0, 0);
    const settle = await command(a, 'settle', { confirmedCents: 12500, bankReference: randomUUID() });
    await disputed(() => store.command(settle, 'finance'));
    await Promise.all([store.command(settle, 'finance'), store.command(settle, 'finance')]);
    await check(6, 447500, 40000, 40000, 12500, 0);
    await assert.rejects(store.command(await command(b, 'settle', {
      confirmedCents: 40000, bankReference: settle.bankReference,
    }), 'finance'), /REFERENCE_CONFLICT/);
    await store.command(await command(b, 'settle', {
      confirmedCents: 40000, bankReference: randomUUID(),
    }), 'finance');
    await worker.tick();
    await check(7, 447500, 0, 0, 52500, 0);
    const facilityId = (await claim(b)).id;
    const addReturn = (amount, ref) => db.query(`
      INSERT INTO local_events(claim_id,revision,action,actor,amount,evidence_ref)
      SELECT id,version+1,'PAYMENT_RETURNED','simulated finance',$2,$3
      FROM local_claims WHERE id=$1`, [facilityId, amount, ref]);
    await verifyHold(() => addReturn(12500, randomUUID()), ['PAYMENT_RETURNED:' + facilityId]);
    await verifyHold(() => addReturn(40000, settle.bankReference),
      ['PAYMENT_SETTLED:' + settle.id, 'PAYMENT_RETURNED:' + facilityId]);
    await verifyHold(() => addReturn(40000, null), ['PAYMENT_RETURNED:' + facilityId]);
    await verifyHold(() => db.query(
      "UPDATE local_events SET revision=revision+100 WHERE claim_id=$1 AND action='INITIATE'",
      [facilityId]), ['PAYMENT_SETTLED:' + facilityId]);
    await check(7, 447500, 0, 0, 52500, 0);
    const remit = (await claim(a)).documents.find((d) => d.kind === '835');
    await store.command(await command(a, 'acknowledge', {
      documentId: remit.id, response: '999_ACCEPTED',
    }), 'admin');
    const reconcile = await command(a, 'reconcile');
    await disputed(() => store.command(reconcile, 'finance'));
    await store.command(reconcile, 'finance');
    await check(7, 447500, 0, 0, 52500, 0);
    const otherRemit = (await claim(b)).documents.find(d => d.kind === '835');
    await store.command(await command(b, 'acknowledge', {
      documentId: otherRemit.id, response: '999_ACCEPTED',
    }), 'admin');
    await store.command(await command(b, 'reconcile'), 'finance');
    const reconciled = await snapshot();
    const paidClaim = reconciled.claims.find(c => c.id === settle.id);
    const exportRequest = c => ({
      action:'EXPORT_REVIEW_HISTORY',confirmed:true,batch,claim:c.id,version:c.version,
      updates:c.updates.length, investigations:c.investigationSteps?.length??0,
      lifecycle:{events:c.events.length,serviceReviews:c.serviceReviews?.length??0},
    });
    const request = exportRequest(paidClaim);
    const history = () => store.reviewTimeline(request,'sandbox');
    await assert.rejects(store.reviewTimeline(request,'finance'),/SERVICE_DENIED/);
    await assert.rejects(store.reviewTimeline({...request,lifecycle:{...request.lifecycle,events:1}},'sandbox'),/REFRESH_CLAIM/);
    await disputed(history);
    const collision = randomUUID();
    await db.query("INSERT INTO audit_events(id,actor,action,entity,entity_id) VALUES($1,'worker','REVIEW_REQUIRED','local_claim',$2)",[collision,paidClaim.id]);
    try {
      await assert.rejects(history(),/INVALID_HISTORY/);
    } finally {
      await db.query('DELETE FROM audit_events WHERE id=$1',[collision]);
    }
    const paidHistory = await history();
    assert.ok(matchesTimeline(paidHistory, paidClaim, true));
    const archive = paidClaim.receiptEvidence.record;
    assert.ok(archive && paidHistory.includes(archive.id));
    assert.equal(matchesTimeline(paidHistory.replace(archive.id, randomUUID()), paidClaim, true), false);
    assert.equal(matchesTimeline(paidHistory.replaceAll(archive.at, '2020-01-01T00:00:00.000Z'), paidClaim, true), false);
    const conflicting = randomUUID();
    await db.query("INSERT INTO audit_events(id, actor, action, entity, entity_id) VALUES($1,'worker','DUPLICATE_RECEIVED','local_claim',$2)", [conflicting,paidClaim.receipt]);
    try {
      assert.equal((await claim(a)).receiptEvidence.record, undefined);
      assert.ok((await claim(b)).receiptEvidence.record);
      await assert.rejects(history(), /INVALID_HISTORY/);
    } finally {
      await db.query('DELETE FROM audit_events WHERE id=$1', [conflicting]);
    }
    assert.deepEqual((await claim(a)).receiptEvidence.record, archive);
    for (const kind of ['PAYMENT_RESERVED', 'PAYMENT_INITIATED', 'PAYMENT_SETTLED']) {
      assert.ok(paidHistory.includes(kind));
      assert.equal(matchesTimeline(paidHistory.replace(kind, 'PAYMENT_RETURNED'), paidClaim, true), false);
    }
    assert.equal(matchesTimeline(paidHistory.replace('"12500"', '"12501"'), paidClaim, true), false);
    assert.equal(matchesTimeline(paidHistory.replaceAll(remit.sha256, 'b'.repeat(64)), paidClaim, true), false);
    for(const term of ['FILE_ARCHIVED','APPROVE','RESERVE','INITIATE','SETTLE','REMITTANCE_SENT',
      '999_ACCEPTED','RECONCILE',remit.sha256,'"12500"']) assert.ok(paidHistory.includes(term),term);
    for(const value of [settle.bankReference,(await claim(b)).id,'"40000"']) assert.ok(!paidHistory.includes(value));
    assert.equal(paidHistory.trim().split('\n').length,paidClaim.events.length+2);
    const grant = {
      enabled: true, role: 'finance', employee: randomUUID(),
      batch, claim: settle.id, version: paidClaim.version, reviewedAt: new Date().toISOString(),
    };
    const posting = {
      batch, trace: settle.id, claimReference: paidClaim.submission.claimReference,
      billing: 'PB', bankReference: settle.bankReference, document: remit.id,
      epicImport: { reference: randomUUID(), at: remit.sentAt, status: 'ACCEPTED' },
      cashRelease: { reference: randomUUID(), at: grant.reviewedAt },
      digest: remit.sha256, source: randomUUID(), observedAt: grant.reviewedAt,
      confirmed: true, lines: [{ event: randomUUID(), line: 1, posted: 12500, adjustment: 17500 }],
    };
    const compare = (patch) => compareLocalClose(reconciled, grant, { ...posting, ...patch });
    assert.throws(() => compareLocalClose(reconciled), /CLOSE_DISABLED/);
    for (const patch of [{ role: 'reviewer' }, { batch: randomUUID() }, { version: 0 }])
      assert.throws(() => compareLocalClose(reconciled, { ...grant, ...patch }), /CLOSE_DISABLED|REFRESH_CLAIM/);
    assert.equal(compareLocalClose(reconciled, grant).route, 'REQUEST_POSTING');
    // Finance cannot sign off on evidence recorded after review, even in the same millisecond.
    assert.throws(() => compare({ observedAt: grant.reviewedAt.replace('Z', '1Z') }), /POSTING_MISMATCH/);
    const position=(patch={})=>postingPosition(reconciled,[{grant,posting:{...posting,...patch}}]);
    assert.deepEqual(position().totals,{billed:30000,allowed:12500,adjusted:17500,paid:12500,returned:0,remitted:12500,outstanding:0,unknown:0,posted:12500,postingDifference:0,variances:{below:0,above:0,adjustmentBelow:0,adjustmentAbove:0},discrepancies:0});
    assert.equal(postingPosition(reconciled,[{grant}]).totals.posted,null);
    assert.equal(postingPosition(reconciled,[{grant}]).rows[0].status,'Posting pending');
    assert.throws(()=>postingPosition(reconciled,[{grant},{grant}]),/DUPLICATE_SELECTION/);
    assert.throws(()=>postingPosition(reconciled,[{grant:{...grant,role:'reviewer'}}]),/CLOSE_DISABLED/);
    const partial=position({lines:[{...posting.lines[0],posted:12499}]});
    assert.equal(partial.totals.postingDifference,1);
    assert.equal(partial.totals.outstanding,0);
    assert.equal(partial.totals.discrepancies,1);
    assert.equal(position({lines:[{...posting.lines[0],posted:0}]}).totals.posted,0);
    assert.equal(position({lines:[{...posting.lines[0],line:2}]}).totals.posted,null);
    assert.equal(position({lines:[{...posting.lines[0],adjustment:17501}]}).totals.discrepancies,1);
    const other=reconciled.claims.find(c=>c.id!==grant.claim && c.claim==='APPROVED');
    assert.throws(()=>postingPosition(reconciled,[{grant,posting},{grant:{...grant,employee:randomUUID(),claim:other.id,version:other.version}}]),/CLOSE_DISABLED/);
    const all=postingPosition(reconciled,[{grant,posting},{grant:{...grant,claim:other.id,version:other.version}}]);
    assert.equal(all.totals.paid,(await databaseBalances(db,batch))[4]);
    assert.equal(all.totals.remitted,52500);
    assert.equal(all.totals.posted,null);
    assert.equal(all.totals.unknown,1);
    assert.equal(all.totals.variances,null);
    assert.deepEqual(all.followUp, {
      matched: 1, postingPending: 1, settlementOrRemittancePending: 0, returned: 0,
      discrepancies: 0, comparableLines: 1, comparableVariances: position().totals.variances,
    });
    const incomplete = postingPosition(reconciled, [
      {grant, posting:{...posting, lines:[{...posting.lines[0],posted:12499}]}},
      {grant:{...grant,claim:other.id,version:other.version}},
    ]);
    assert.equal(incomplete.totals.posted, null);
    assert.equal(incomplete.followUp.comparableVariances.below, 1);
    assert.equal(incomplete.followUp.postingPending, 1);
    assert.equal(incomplete.followUp.discrepancies, 1);
    assert.equal(position({lines:[{...posting.lines[0],line:2}]}).followUp.comparableVariances, null);
    const otherDoc = other.documents.find(d => d.kind === '835');
    const otherBank = other.events.find(e => e.bank_reference).bank_reference;
    // Corrupt only the read model. A matching posted amount and document
    // status cannot replace the bank, release and reconciliation history.
    function disputedClose(mutate) {
      const view = structuredClone(reconciled);
      const current = view.claims.find(c => c.id === grant.claim);
      const sibling = view.claims.find(c => c.id === other.id);
      mutate(current, sibling);
      const check = compareLocalClose(view, grant, posting);
      assert.equal(check.route, 'FINANCE_DISPUTE');
      assert.equal(check.ticket, 'RP-1802');
      assert.throws(() => postingPosition(view, [{grant, posting}]), /VERIFY_REGISTER/);
    }
    const step = (claim, action) => claim.events.find(e => e.action === action);
    const file = claim => claim.documents.find(d => d.kind === '835');
    for (const action of ['999_ACCEPTED', 'REMITTANCE_SENT']) {
      disputedClose(c => { c.events = c.events.filter(e => e.action !== action); });
      disputedClose(c => c.events.push({ ...step(c, action) }));
    }
    disputedClose(c => { step(c, 'RECONCILE').revision = step(c, '999_ACCEPTED').revision; });
    disputedClose(c => { step(c, 'APPROVE').consumedAt = null; });
    disputedClose(c => { step(c, 'APPROVE').amount = null; });
    disputedClose(c => { step(c, 'RESERVE').actor_id = step(c, 'APPROVE').actor_id; });
    disputedClose(c => {
      const a = step(c, 'APPROVE'), r = step(c, 'RESERVE');
      [a.actor_id, r.actor_id] = [r.actor_id, a.actor_id];
    });
    for (const action of ['APPROVE', 'RESERVE'])
      disputedClose(c => { step(c, action).actor_id = randomUUID(); });
    disputedClose(c => { c.bankDispatch = { state: 'ACCEPTED', authorizedAt: grant.reviewedAt, reference: randomUUID() }; });
    disputedClose(c => { step(c, '999_ACCEPTED').actor = 'local bank'; });
    disputedClose(c => { file(c).respondedAt = '2020-01-01T00:00:00Z'; });
    disputedClose(c => { step(c, 'RECONCILE').at = '2999-01-01T00:00:00Z'; });
    disputedClose((c, sibling) => { step(sibling, 'SETTLE').bank_reference = settle.bankReference.toUpperCase(); });
    disputedClose((c, sibling) => { sibling.id = c.id.toUpperCase(); });
    disputedClose((c, sibling) => { sibling.id = settle.bankReference.toUpperCase(); });
    disputedClose((c, sibling) => { file(sibling).id = file(c).id; });
    disputedClose((c, sibling) => { file(sibling).sha256 = file(c).sha256; });
    const early = structuredClone(reconciled);
    const subject = early.claims.find(c => c.id === grant.claim);
    const sent = step(subject, 'REMITTANCE_SENT');
    const settled = step(subject, 'SETTLE');
    [sent.revision, settled.revision] = [settled.revision, sent.revision];
    assert.ok(sent.revision < settled.revision);
    assert.equal(compareLocalClose({ ...early, trigger: 'INITIATION' }, grant, posting).route, 'FINANCE_SIGN_OFF');
    for (const trigger of ['SETTLEMENT', 'UNKNOWN']) {
      assert.equal(compareLocalClose({ ...early, trigger }, grant, posting).route, 'FINANCE_DISPUTE');
    }
    const first = { grant, posting };
    const second = {
      grant: { ...grant, claim: other.id, version: other.version },
      posting: {
        ...posting, trace: other.id,
        epicImport: { reference: randomUUID(), at: otherDoc.sentAt, status: 'ACCEPTED' },
        cashRelease: { reference: randomUUID(), at: grant.reviewedAt }, bankReference: otherBank, document: otherDoc.id,
        claimReference: other.submission.claimReference, digest: otherDoc.sha256,
        billing: other.submission.type === '837P' ? 'PB' : 'HB',
        lines: [{ ...posting.lines[0], event: randomUUID(), posted: 40000, adjustment: otherDoc.summary.lines[0].adjustment }],
      },
    };
    // Two claims may share a report, but a line event cannot identify that report.
    assert.equal(postingPosition(reconciled, [first, second]).totals.posted, 52500);
    // Report slices for two claims must describe one observation. A queue
    // entry can be shared but cannot serve as independent report evidence.
    const equivalent = { ...second, posting: { ...second.posting, observedAt: posting.observedAt.replace('Z', '0Z') } };
    assert.equal(postingPosition(reconciled, [first, equivalent]).totals.discrepancies, 0);
    const later = new Date(Date.parse(posting.observedAt) + 1).toISOString();
    const inconsistent = {
      grant: { ...second.grant, reviewedAt: later },
      posting: { ...second.posting, observedAt: later },
    };
    for (const picks of [[first, inconsistent], [inconsistent, first]])
      assert.throws(() => postingPosition(reconciled, picks), /POSTING_MISMATCH/);
    const queue = randomUUID();
    const queued = (pick, workqueue) => ({
      ...pick, posting: { ...pick.posting, lines: [{ ...pick.posting.lines[0], workqueue }] },
    });
    assert.equal(postingPosition(reconciled, [queued(first, queue), queued(second, queue)]).totals.discrepancies, 2);
    const conflict = queued(second, first.posting.lines[0].event.toUpperCase());
    for (const picks of [[first, conflict], [conflict, first]])
      assert.throws(() => postingPosition(reconciled, picks), /DUPLICATE_POSTING_EVENT/);
    const offset = (pick, delta) => {
      const { lines: [line] } = pick.posting;
      return { ...pick, posting: { ...pick.posting, lines: [{ ...line,
        posted: line.posted + delta, adjustment: line.adjustment - delta }] } };
    };
    const balanced = postingPosition(reconciled, [offset(first, -100), offset(second, 100)]);
    assert.equal(balanced.followUp.discrepancies, 2);
    assert.deepEqual(balanced.followUp.comparableVariances, balanced.totals.variances);
    assert.equal(balanced.totals.postingDifference, 0);
    assert.equal(balanced.totals.outstanding, 0);
    assert.equal(balanced.totals.discrepancies, 2);
    assert.deepEqual(balanced.totals.variances, { below:100, above:100, adjustmentBelow:100, adjustmentAbove:100 });
    const mixed = { ...second, posting: { ...second.posting, source: posting.lines[0].event.toUpperCase() } };
    for (const picks of [[first, mixed], [mixed, first]])
      assert.throws(() => postingPosition(reconciled, picks), /DUPLICATE_POSTING_EVENT/);
    // Matching amounts cannot turn a bank or remittance identifier into posting evidence.
    const reservation = step(paidClaim, 'RESERVE').evidence_ref;
    assert.ok(reservation && reconciled.reservationGroups.some(g => g.trace === reservation));
    for (const id of [reservation, batch, settle.id, settle.bankReference, remit.id, other.id, otherDoc.id, otherBank,
      grant.employee, paidClaim.receipt, other.receipt, paidClaim.personId, other.personId]) {
      assert.throws(() => compare({ source: id.toUpperCase() }), /POSTING_MISMATCH/);
      assert.throws(() => compare({ lines: [{ ...posting.lines[0], workqueue: id.toUpperCase() }] }), /INVALID_POSTING/);
      assert.throws(() => compare({ lines: [{ ...posting.lines[0], event: id.toUpperCase() }] }), /INVALID_POSTING/);
      assert.throws(() => compare({ lines: [{ ...posting.lines[0], posted: 0, reversalOf: id, workqueue: randomUUID() }] }), /INVALID_POSTING/);
    }
    assert.throws(() => compare({ lines: [{ ...posting.lines[0], event: posting.source.toUpperCase() }] }), /INVALID_POSTING/);
    assert.equal(compare({}).route, 'FINANCE_SIGN_OFF');
    assert.equal(compare({}).lines[0].outstanding, 0);
    for (const patch of [{ billing: 'HB' }, { bankReference: randomUUID() },
      { digest: '0'.repeat(64) }, { observedAt: '2999-01-01T00:00:00Z' }, { observedAt: '2020-01-01T00:00:00Z' }])
      assert.throws(() => compare(patch), /POSTING_MISMATCH/);
    assert.throws(() => compare({ lines: [...posting.lines, ...posting.lines] }), /INVALID_POSTING/);
    for (const patch of [{ posted: 12499 }, { adjustment: 17501 }, { line: 2 },
      { posted: 0, reversalOf: randomUUID(), workqueue: randomUUID() }]) {
      const discrepancy = compare({ lines: [{ ...posting.lines[0], ...patch }] });
      assert.equal(discrepancy.route, 'FINANCE_DISPUTE');
      assert.equal(discrepancy.ticket, 'RP-1802');
    }
    // A queue entry or reversal is evidence to investigate, not a new shortfall.
    const zero = { ...posting.lines[0], posted: 0 };
    assert.equal(position({ lines: [zero] }).totals.postingDifference, 12500);
    for (const event of [{ ...zero, reversalOf: randomUUID() }, { ...zero, posted: 10000 }]) {
      const evidence = { lines: [{ ...event, workqueue: randomUUID() }] };
      assert.equal(compare(evidence).lines[0].outstanding, null);
      const { totals } = position(evidence);
      assert.equal(totals.posted, null);
      assert.equal(totals.postingDifference, null);
      assert.equal(totals.variances, null);
      assert.equal(totals.discrepancies, 1);
      assert.equal(totals.outstanding, 0);
      assert.equal(totals.paid, 12500);
    }
    await verifyPostingCase(lab, store, snapshot, grant, posting);
    assert.deepEqual(await snapshot(), reconciled);
    const before = await postings(db, batch);
    const ret = await command(a, 'return_payment', { reference: randomUUID() });
    await assert.rejects(store.operate(ret, undefined, async () => false), /SERVICE_DENIED/);
    await disputed(() => store.operate(ret));
    await Promise.all([store.operate(ret), store.operate(ret)]);
    await assert.rejects(store.operate({ ...ret, reference: randomUUID() }));
    await check(8, 447500, 0, 0, 40000, 12500);
    await assert.rejects(history(),/REFRESH_CLAIM/);
    const returnedHistory = await store.reviewTimeline(exportRequest(await claim(a)),'sandbox');
    assert.ok(matchesTimeline(returnedHistory, await claim(a), true));
    const returnedClaim = await claim(a);
    const changed = returnedHistory.replace(',"PAYMENT_RETURNED","","', ',"PAYMENT_SETTLED","","');
    assert.notEqual(changed, returnedHistory);
    assert.equal(matchesTimeline(changed, returnedClaim, true), false);
    assert.ok(returnedHistory.indexOf('PAYMENT_RETURNED')>returnedHistory.indexOf('RECONCILE'));
    const afterReturn = await snapshot();
    assert.throws(() => compareLocalClose(afterReturn, grant, posting), /REFRESH_CLAIM/);
    const current = { ...grant, version: (await claim(a)).version };
    const returned=postingPosition(afterReturn,[{grant:current}]).totals;
    assert.equal(returned.remitted, null);
    assert.deepEqual([returned.returned,returned.paid,returned.outstanding,returned.posted],[12500,0,12500,null]);
    assert.match(compareLocalClose(afterReturn, current, posting).reason, /bank return/);
    const saved = await postings(db, batch);
    assert.deepEqual(saved.filter((r) => r.kind !== 'PAYMENT_RETURNED'), before);
    assert.equal(saved.find((r) => r.kind === 'PAYMENT_RETURNED').bank_ref, ret.reference);
    assert.equal(saved.find((r) => r.bank_ref === settle.bankReference).amount_cents, 12500);
    // PostgreSQL checks the referencing table before running truncate triggers.
    await assert.rejects(db.query('TRUNCATE local_ledger_entries'),
      err => err.code === '0A000' && err.detail.includes('local_transaction_owners'));
    await assert.rejects(db.query('TRUNCATE local_transaction_owners'), /Payment setup history is immutable/);
    for (const sql of ['UPDATE local_ledger_entries SET amount_cents=1', 'DELETE FROM local_ledger_entries',
      'TRUNCATE local_ledger_entries, local_transaction_owners'])
      await assert.rejects(db.query(sql), /append-only/);
    await assert.rejects(db.query('INSERT INTO local_ledger_entries SELECT * FROM local_ledger_entries LIMIT 1'),
      (err) => err.code === '23505');
    await db.query('BEGIN');
    try {
      await db.query("UPDATE local_events SET amount=1 WHERE claim_id=$1 AND action='SETTLE'", [ret.id]);
      const { rows: [held] } = await db.query(
        'SELECT matched, available, reserved, in_flight, net_paid, returned FROM local_ledger_balances WHERE batch_id=$1',
        [batch]);
      assert.deepEqual(Object.values(held), [false, null, null, null, null, null]);
    } finally {
      await db.query('ROLLBACK');
    }
    const dump = archiveDatabase('pg_dump', lab.name, ['-Fc', '--no-owner', '--no-acl']);
    await sandbox(async (target) => {
      archiveDatabase('pg_restore', target.name,
        ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'], dump);
      assert.deepEqual(await postings(target.db, batch), saved);
      assert.deepEqual(await databaseBalances(target.db, batch), [8, 447500, 0, 0, 40000, 12500]);
      await assert.rejects(target.db.query('DELETE FROM local_ledger_entries'), /append-only/);
    }, { migrate: false });
    console.log('One reservation group, two payouts and one return survived retries and restore.');
  });
});

// Upgrade a database at the previous schema without relying on the current
// application to write older fixtures. Prove existing events remain unchanged.
await sandbox(async ({ db }) => {
  const migrations = new URL('../packages/db/prisma/migrations/', import.meta.url);
  const ledger = '20261218000200_local_ledger';
  const apply = async (name) =>
    db.query(await readFile(new URL(name + '/migration.sql', migrations), 'utf8'));
  for (const name of (await readdir(migrations)).sort()) {
    if (name >= ledger) break;
    if (/^\d{14}_/.test(name)) await apply(name);
  }
  const batch = randomUUID();
  const id = randomUUID();
  await db.query("INSERT INTO local_batches(id,trigger_at) VALUES ($1,'INITIATION')", [batch]);
  await db.query(`WITH receipt AS (
    INSERT INTO inbound_files(source_hash,sha256,size,archive_ref)
    VALUES (repeat('a',64),repeat('b',64),0,repeat('b',64)||'.bin') RETURNING receipt_id
  ), job AS (
    INSERT INTO claim_jobs(idempotency_key,max_attempts,status)
    VALUES (repeat('c',64),3,'DONE') RETURNING id
  )
  INSERT INTO local_claims(id,batch_id,scenario,receipt_id,job_id,claim_state,payment_state,reasons)
  SELECT $1,$2,'professional',receipt_id,job.id,'APPROVED','SETTLED','{}' FROM receipt,job`, [id, batch]);
  await db.query(`INSERT INTO local_events(claim_id,revision,action,actor,amount,bank_reference,evidence_ref)
    VALUES ($1,1,'RESERVE','simulated approver',12500,null,null),
           ($1,2,'INITIATE','local bank',12500,null,null),
           ($1,3,'SETTLE','local bank',12500,gen_random_uuid(),null),
           ($1,4,'PAYMENT_RETURNED','simulated finance',12500,null,gen_random_uuid())`, [id]);
  const events = async () => (await db.query('SELECT * FROM local_events ORDER BY revision')).rows;
  const before = await events();
  await apply(ledger);
  assert.deepEqual(await events(), before);
  const restored = await postings(db, batch);
  assert.equal(restored.length, 5);
  assert.ok(restored.every((entry) => entry.reconstructed));
  assert.deepEqual(new Set(restored.map((p) => p.source_event)), new Set([null, ...before.map((e) => e.id)]));
  const result = await db.query('SELECT * FROM local_ledger_balances WHERE batch_id=$1', [batch]);
  assert.deepEqual(result.rows[0], {
    batch_id: batch, entries: '5', reconstructed: '5', matched: true,
    funded: '500000', available: '487500', reserved: '0', in_flight: '0', net_paid: '0', returned: '12500',
  });
  const continuity = '20261224000100_ledger_continuity';
  for (const name of (await readdir(migrations)).sort()) {
    if (name > ledger && name <= continuity && /^\d{14}_/.test(name)) await apply(name);
  }
  assert.deepEqual(await postings(db, batch), restored);
  assert.deepEqual(await events(), before);
  assert.deepEqual((await db.query(
    'SELECT posting_key FROM local_payment_discrepancies WHERE batch_id=$1', [batch])).rows, []);
  console.log('Upgrade preserved source events and marked all five historical postings reconstructed.');
}, { migrate: false });
