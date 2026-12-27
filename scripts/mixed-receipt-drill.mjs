import { referenceTemplate } from '@rez-claims/contracts';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createLocalClaims, createReceiptStore, familyExample, mixedFixture } from '@rez-claims/db';
import { InboundReceiptPoller } from '@rez-claims/domain';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { decodeSyntheticBatch, indexMixedReceipt, inspectMixedResponses, previewMixedReceipt } from '@rez-claims/worker';
import { loadMixedSample } from '../apps/worker/dist/mixedSample.js';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { browserSandbox } from './lab-db.mjs';

const bytes = mixedFixture();
const { companions } = JSON.parse(bytes.toString());
const period = { start: '2026-01-01', end: '2026-12-31' };
const enrollments = companions.map(({ companion }, i) => ({
  patientToken: companion.memberId,
  ...period,
  issuer: 'SYN-I',
  group: i === 1 ? 'SYN-B' : 'SYN-A',
  eligibilityId: 'SYN-FAMILY',
  individual: 'SYN-I' + i,
  person: 'SYN-P' + i,
  plan: 'SYN-BASIC',
  enrollment: 'SYN-E' + i,
}));
const routes = enrollments.map(({ group, plan }, i) => ({
  ...period,
  group,
  plan,
  system: 'SYN-X' + i,
  location: 'SYN-L' + i,
  contract: 'SYN-C' + i,
  schedule: 'SYN-V' + i,
  funding: 'SYN-F' + group.slice(-1),
}));
await browserSandbox(async ({ url, root: base, db }) => {
  const root = join(base, 'rehearsal');
  const archive = await LocalFolderExchangeAdapter.create(root);
  const receipts = createReceiptStore(url);
  try {
    const poll = async (name, content = bytes) => {
      await writeFile(join(root, 'inbound', name), content, { flag: 'wx' });
      const poller = new InboundReceiptPoller(archive, receipts);
      await poller.poll(Date.now());
      assert.equal((await poller.poll(Date.now())).failed, 0);
    };
    await poll('first.json');
    const [original] = await receipts.list();
    const inputs = companions.map(({ claimSegment, claimReference, companion }, i) => {
      const { issuer, group, eligibilityId, individual } = enrollments[i];
      const { system, location } = routes[i];
      return {
        receiptId: original.id,
        claimSegment,
        claimReference,
        memberId: companion.memberId,
        encounter: { issuer, group, eligibilityId, individual, system, location },
      };
    });
    const review = (evidence, directory = { enrollments, routes }) =>
      previewMixedReceipt(receipts, archive, original.id, directory, evidence);
    const baseline = await review([...inputs].reverse());
    assert.deepEqual(
      baseline.claims.map((c) => [
        c.group,
        c.lines[0].schedule,
        c.lines[0].funding,
        c.lines.length,
      ]),
      [
        ['SYN-A', 'SYN-V0', 'SYN-FA', 1],
        ['SYN-B', 'SYN-V1', 'SYN-FB', 2],
        ['SYN-A', 'SYN-V2', 'SYN-FA', 1],
      ],
    );
    const swapped = structuredClone(inputs);
    swapped[0].encounter = inputs[2].encounter;
    const mismatched = await review(swapped);
    assert.equal(mismatched.claims[0].reason, 'IDENTITY_CONFLICT');
    assert.deepEqual(mismatched.claims.slice(1), baseline.claims.slice(1));
    const missing = structuredClone(inputs);
    delete missing[0].encounter.individual;
    const held = await review(missing);
    assert.deepEqual(
      [held.claims[0].reason, held.claims[0].owner, held.claims[0].evidence[0].rosterMatches],
      ['IDENTITY_INCOMPLETE', 'Benefits', 2],
    );
    assert.deepEqual(held.claims.slice(1), baseline.claims.slice(1));
    const conflict = await review([...inputs, inputs[1]]);
    assert.equal(conflict.claims[1].reason, 'IDENTITY_CONFLICT');
    const gap = await review(inputs, { enrollments, routes: routes.slice(0, 2) });
    assert.equal(gap.claims[2].owner, 'Pricing');
    assert.deepEqual(gap.claims.slice(0, 2), baseline.claims.slice(0, 2));
    await poll('second.json');
    const all = await receipts.list();
    assert.equal(all.length, 2);
    const duplicate = all.find((r) => r.id !== original.id);
    assert.deepEqual(
      await previewMixedReceipt(receipts, archive, duplicate.id, { enrollments, routes }, inputs),
      { status: 'duplicate', original: original.id, claims: [] },
    );
    assert.deepEqual(await review(inputs), baseline);
    const altered = { readVerifiedArchive: async () => Buffer.alloc(bytes.length) };
    await assert.rejects(
      previewMixedReceipt(receipts, altered, original.id, { enrollments, routes }, inputs),
      /ARCHIVE_MISMATCH/,
    );
    const index = () => indexMixedReceipt(receipts, archive, original.id);
    const count = async () =>
      (await db.query('SELECT count(*)::int n FROM local_mixed_claims')).rows[0].n;
    await assert.rejects(indexMixedReceipt(receipts, altered, original.id), /ARCHIVE_MISMATCH/);
    assert.deepEqual(await indexMixedReceipt(receipts, archive, duplicate.id), {
      status: 'duplicate',
      original: original.id,
      claims: [],
    });
    await assert.rejects(indexMixedReceipt(receipts, altered, duplicate.id), /ARCHIVE_MISMATCH/);
    await assert.rejects(inspectMixedResponses(receipts, archive, original.id), /MIXED_INDEX_MISMATCH/);
    for (const patch of [null, { duplicate_of: duplicate.id }, { size: 0n },
      { archive_ref: 'other.bin' }, { receipt_id: duplicate.id }, { sha256: 'a'.repeat(64) }]) {
      const source = await receipts.archiveMetadata(original.id);
      const wrong = {
        archiveMetadata: async id => id === original.id
          ? patch && { ...source, ...patch } : receipts.archiveMetadata(id),
      };
      await assert.rejects(indexMixedReceipt(wrong, archive, duplicate.id), /INVALID_DUPLICATE_RECEIPT/);
    }
    // Inject an audit write failure in this disposable database, after the claims insert.
    await db.query(`CREATE FUNCTION fail_index() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'INDEX_INTERRUPTED'; END; $$;
      CREATE TRIGGER interrupt_index BEFORE INSERT ON audit_events
      FOR EACH ROW WHEN (NEW.action='MIXED_CLAIMS_INDEXED') EXECUTE FUNCTION fail_index()`);
    await assert.rejects(index(), /INDEX_INTERRUPTED/);
    assert.equal(await count(), 0);
    await db.query('DROP TRIGGER interrupt_index ON audit_events');
    const priorPerson = (
      await db.query(
        "INSERT INTO local_claim_people(namespace,person_token) VALUES ('synthetic-v1',$1) RETURNING id",
        [inputs[0].memberId],
      )
    ).rows[0].id;
    const people = async () =>
      (await db.query('SELECT count(*)::int n FROM local_claim_people')).rows[0].n;
    await db.query(
      'CREATE TRIGGER interrupt_link BEFORE INSERT ON local_mixed_people FOR EACH ROW EXECUTE FUNCTION fail_index()',
    );
    await assert.rejects(index(), /INDEX_INTERRUPTED/);
    assert.equal(await count(), 0);
    assert.equal(await people(), 1);
    await db.query('DROP TRIGGER interrupt_link ON local_mixed_people');
    const metadata = await receipts.archiveMetadata(original.id);
    await assert.rejects(
      receipts.verifyMixed(
        original.id,
        metadata.sha256,
        bytes.length,
        baseline.claims.map((r) => r.claim),
      ),
      /MIXED_INDEX_MISMATCH/,
    );
    assert.equal(await count(), 0);
    const attempts = await Promise.all([index(), index()]);
    assert.deepEqual(attempts.map((r) => r.status).sort(), ['indexed', 'replayed']);
    const expected = attempts[0].claims;
    assert.deepEqual(expected, attempts[1].claims);
    assert.deepEqual(
      expected.map((c) => c.segment),
      [4, 6, 11],
    );
    assert.equal(new Set(expected.map((c) => c.id)).size, 3);
    assert.equal(expected[0].personId, priorPerson);
    assert.equal(new Set(expected.map((c) => c.personId)).size, 3);
    assert.equal(await people(), 3);
    await assert.rejects(
      db.query('UPDATE local_mixed_people SET person_id=$1', [priorPerson]),
      /immutable/,
    );
    const child = fork(new URL('./mixed-index-restart.mjs', import.meta.url), [], {
      timeout: 30000,
    });
    const ended = once(child, 'exit');
    child.send({ url, root, receiptId: original.id, expected });
    assert.deepEqual(await ended, [0, null]);
    assert.equal(await count(), 3);
    const stored = (await db.query('SELECT canonical FROM local_mixed_claims ORDER BY segment'))
      .rows;
    assert.deepEqual(
      stored.map((r) => r.canonical),
      baseline.claims.map((r) => r.claim),
    );
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int n FROM audit_events WHERE action='MIXED_CLAIMS_INDEXED'",
        )
      ).rows[0].n,
      1,
    );
    const meta = await receipts.archiveMetadata(original.id);
    const ambiguous = structuredClone(stored.map(r=>r.canonical));
    ambiguous[0].syntheticParties=familyExample().companions[0].companion.syntheticParties;
    await assert.rejects(receipts.indexMixed(original.id,meta.sha256,bytes.length,ambiguous),/INVALID_FAMILY_EVIDENCE/);
    assert.equal(await people(),3);
    const changed = structuredClone(stored.map((r) => r.canonical));
    changed[1].lines[0].units = '9';
    await assert.rejects(
      receipts.indexMixed(original.id, meta.sha256, bytes.length, changed),
      /MIXED_INDEX_MISMATCH/,
    );
    await assert.rejects(
      db.query('UPDATE local_mixed_claims SET segment=100 WHERE segment=4'),
      /immutable/,
    );
    assert.deepEqual(await index(), { status: 'replayed', claims: expected });
    // Two claims on a second receipt for the same synthetic individual must share the
    // registry identity without merging either claim or assigning an employer.
    const next = JSON.parse(bytes.toString());
    next.envelope = next.envelope.replaceAll('000000001', '000000099');
    next.companions[1].companion.memberId = inputs[0].memberId;
    await poll('related.json', Buffer.from(JSON.stringify(next)));
    const related = (await receipts.list()).find((r) => !all.some((a) => a.id === r.id));
    const linked = await indexMixedReceipt(receipts, archive, related.id);
    assert.equal(linked.status, 'indexed');
    assert.deepEqual(
      linked.claims.map((c) => c.personId),
      [priorPerson, priorPerson, expected[2].personId],
    );
    assert.equal(await people(), 3);
    assert.equal(await count(), 6);
    assert.equal(
      (await db.query('SELECT count(*)::int n FROM local_employer_history')).rows[0].n,
      0,
    );
    console.log(
      'Registry reuse, separate family identities, link rollback and repeated individual claims passed.',
    );
    console.log(
      'Atomic rollback, concurrent index, restart and changed evidence rejection passed.',
    );
    for (const table of ['claim_jobs', 'local_claims', 'local_documents', 'local_bank_dispatch'])
      assert.equal((await db.query('SELECT count(*)::int n FROM ' + table)).rows[0].n, 0);
    const detail = await receipts.detail(original.id);
    assert.equal(detail.format, 'MIXED_837');
    assert.deepEqual(
      detail.claims.map((c) => c.billedCents),
      [30000, 35000, 60000],
    );
    assert.deepEqual(await receipts.detail(duplicate.id), detail);
    const nextDetail = await receipts.detail(related.id);
    assert.notEqual(nextDetail.claims[0].claimId, detail.claims[0].claimId);
    assert.equal(nextDetail.claims[0].claimsPatientId, detail.claims[0].claimsPatientId);
    assert.equal(nextDetail.claims[0].claimsPatientId, nextDetail.claims[1].claimsPatientId);
    assert.doesNotMatch(
      JSON.stringify(detail),
      /memberId|payerId|sha256|personId|receiptId|billingNpi|archive_ref|job_key/,
    );
    const directory = createLocalClaims(url);
    try {
      const compare = async () => (await receipts.detail(original.id, true)).claims.map(c => c.eligibility);
      assert.deepEqual((await compare()).map(c => c.outcome), Array(3).fill('No coverage'));
      for (const [i, group] of ['SYN-E', 'SYN-B'].entries()) {
        const roster = 'SYN-LAB-' + (i + 1);
        const plan = 'SYN-PLAN-' + i;
        await directory.operate({ action:'register_employer', revision:0, group, issuer:'SYN-ISS', roster });
        await directory.operate({ action:'add_route', revision:1, group, plan, ...period,
          system:'SYN-X', location:'SYN-LOC', schedule:roster, contract:'SYN-C', funding:'SYN-F' });
        await directory.operate({ action:'add_coverage', revision:2, group, plan, ...period,
          eligibilityId:'SYN-FAMILY', individual:'SYN-IND-' + i, personId:detail.claims[i].claimsPatientId });
        assert.equal((await compare())[i].outcome, 'Roster unavailable');
        const unavailable = await receipts.mixedQueue('admin');
        assert.deepEqual(unavailable.rows.map(r=>r.claim), i ? [detail.claims[1].claimId] :
          [detail.claims[0], nextDetail.claims[0], nextDetail.claims[1]].map(c=>c.claimId));
        assert.ok(unavailable.rows.every(r=>r.outcome==='Roster unavailable'));
        const draft = structuredClone(referenceTemplate);
        draft.version = roster;
        draft.roster.members = draft.roster.members.replaceAll('SYN-E', group);
        draft.roster.employers = draft.roster.employers.replaceAll('SYN-E', group);
        if (i && process.argv.includes('--stale')) draft.roster.verifiedThrough = '2026-04-09';
        if (i) draft.roster.providers = draft.roster.providers.replace('2026-12-31','2026-04-09');
        await directory.importReference(draft);
      }
      await directory.operate({action:'add_route', group:'SYN-E', plan:'SYN-PLAN-0', revision:3, ...period,
        system:'SYN-Y', location:'SYN-SOUTH', schedule:'SYN-LAB-SOUTH', contract:'SYN-C2', funding:'SYN-F'});
      const south = structuredClone(referenceTemplate);
      south.version = 'SYN-LAB-SOUTH';
      south.entries[0].rateCents = 13500;
      await directory.importReference(south);
      await directory.operate({action:'add_coverage', group:'SYN-E', plan:'SYN-PLAN-0', revision:4,
        ...period, end:'2026-04-09', eligibilityId:'SYN-FAMILY', individual:'SYN-IND-2',
        personId:detail.claims[2].claimsPatientId});
      const comparisons = await compare();
      assert.deepEqual(comparisons[2].lines[0].enrollmentGap, {matches:0, previousEnd:'2026-04-09'});
      assert.deepEqual(comparisons.map(c => c.outcome), ['Site required',process.argv.includes('--stale') ? 'Roster update required' : 'Eligibility check failed','No coverage']);
      const assignments = async role => (await receipts.mixedQueue(role)).rows.map(r => [r.claim, r.outcome]);
      assert.deepEqual(await assignments('benefits'), [
        [detail.claims[1].claimId, comparisons[1].outcome], [detail.claims[2].claimId, 'No coverage'],
        [nextDetail.claims[2].claimId, 'No coverage'],
      ]);
      assert.deepEqual(await assignments('reviewer'), [detail.claims[0],nextDetail.claims[0],nextDetail.claims[1]].map(c=>[c.claimId,'Site required']));
      if (process.argv.includes('--browser')) {
        const { reviewMixedFiles } = await import('./mixed-receipt-browser.mjs');
        for (const specialist of ['reviewer','benefits'])
          await reviewMixedFiles(base,receipts,original,duplicate,null,directory,{specialist,assignments:true});
      }
      const duplicateAudit = await db.query(`
        INSERT INTO audit_events(actor,entity,entity_id,action)
        SELECT 'simulated admin','local_operations',id,'ADD_ROUTE' FROM local_employer_history
        WHERE group_code='SYN-B' AND revision=1 RETURNING id`);
      assert.equal(duplicateAudit.rowCount, 1);
      const damaged = await compare();
      assert.deepEqual(damaged[0], comparisons[0]);
      assert.deepEqual(damaged[2], comparisons[2]);
      assert.equal(damaged[1].outcome, 'History unavailable');
      assert.equal(damaged[1].owner, 'Admin');
      assert.ok(damaged[1].lines.every(l => !l.group && !l.plan && !l.evidence));
      assert.deepEqual((await receipts.mixedQueue('admin')).rows.map(r => r.claim), [detail.claims[1].claimId]);
      if (process.argv.includes('--browser')) {
        const { reviewMixedFiles } = await import('./mixed-receipt-browser.mjs');
        await reviewMixedFiles(base,receipts,original,duplicate,null,directory,{specialist:'admin',isolated:'employer'});
      }
      await db.query('DELETE FROM audit_events WHERE id=$1', [duplicateAudit.rows[0].id]);
      const orphanAudit = await db.query(`
        INSERT INTO audit_events(actor,entity,entity_id,action)
        VALUES ('simulated admin','local_operations',gen_random_uuid(),'ADD_COVERAGE') RETURNING id`);
      assert.deepEqual((await compare()).map(c => c.outcome), Array(3).fill('History unavailable'));
      await db.query('DELETE FROM audit_events WHERE id=$1', [orphanAudit.rows[0].id]);
      assert.deepEqual(await compare(), comparisons);
      if (process.argv.includes('--stale')) {
        assert.deepEqual(comparisons[1].lines.map(l => l.providerReview), [true,true]);
        assert.equal((await assignments('benefits'))[0][1], 'Roster update required');
        if (process.argv.includes('--browser')) {
          const { reviewMixedFiles } = await import('./mixed-receipt-browser.mjs');
          await reviewMixedFiles(base,receipts,original,duplicate,null,directory,{specialist:'benefits',isolated:'roster'});
        }
      } else assert.deepEqual(comparisons[1].lines.map(l => l.evidence.providerListed), [false,false]);
      assert.deepEqual(comparisons.map(c => c.owner), ['Claims Review','Benefits','Benefits']);
      assert.deepEqual(await receipts.detail(original.id, true), await receipts.detail(duplicate.id, true));
      assert.deepEqual(await receipts.detail(original.id), detail);
      assert.equal((await db.query('SELECT count(*)::int n FROM claim_jobs')).rows[0].n,0);
      console.log('Registered coverage, dated roster isolation, missing site and no postings verified.');
    } finally {
      await directory.close();
    }
    if (process.argv.includes('--browser')) {
      const { reviewMixedFiles } = await import('./mixed-receipt-browser.mjs');
      await reviewMixedFiles(base, receipts, original, duplicate);
    }
    const readSite = async () => (await receipts.detail(original.id, true, 'reviewer')).claims[0].eligibility.lines[0].site;
    const currentSite = await readSite();
    const command = {action:currentSite.history.length ? 'correct_site' : 'confirm_site',
      receipt: original.id, claim:detail.claims[0].claimId, lineNo:1, date:'2026-04-10',
      system:'SYN-Y', location:'SYN-SOUTH', source:'SYN-DOC-2', confirmed:true,
      revision:currentSite.history.length, context:currentSite.context};
    for (const patch of [{receipt:duplicate.id}, {date:'2026-04-11'}, {lineNo:2}, {location:'SYN-OTHER'},
      {claim:detail.claims[1].claimId}, {context:'a'.repeat(64)}, {confirmed:false}, {source:'free text'}])
      await assert.rejects(receipts.confirmSite({...command,...patch},'reviewer'));
    for (const role of ['pricing','finance','admin','observer'])
      await assert.rejects(receipts.confirmSite(command,role),/FORBIDDEN/);
    // A changed schedule on a candidate route invalidates a pending site
    // confirmation. Its sibling claims retain their own evidence.
    const scheduleSiblings = async () => (await receipts.detail(original.id,true,'reviewer')).claims.slice(1);
    const untouched = await scheduleSiblings();
    const scheduleQuery = "UPDATE local_references SET digest=$1 WHERE version='SYN-LAB-SOUTH'";
    const scheduleDigest = (await db.query("SELECT digest FROM local_references WHERE version='SYN-LAB-SOUTH'")).rows[0].digest;
    await db.query(scheduleQuery,['a'.repeat(64)]);
    try {
      await assert.rejects(receipts.confirmSite(command,'reviewer'), /STALE/);
      assert.deepEqual((await readSite()).history,currentSite.history);
      assert.deepEqual(await scheduleSiblings(), untouched);
    } finally {
      await db.query(scheduleQuery,[scheduleDigest]);
    }
    assert.deepEqual(await readSite(), currentSite);
    const writes = await Promise.allSettled([receipts.confirmSite(command,'reviewer'), receipts.confirmSite(command,'benefits')]);
    assert.equal(writes.filter(r => r.status === 'fulfilled').length,1);
    await assert.rejects(receipts.confirmSite(command,'reviewer'));
    const corrected = await readSite();
    assert.equal(corrected.history.length,command.revision+1);
    assert.equal(corrected.comparison.amount,13500);
    assert.deepEqual((await receipts.mixedQueue('reviewer')).rows.map(r=>r.claim), nextDetail.claims.slice(0,2).map(c=>c.claimId));
    assert.equal(corrected.comparison.contract,'SYN-C2');
    assert.equal(corrected.comparison.schedule,'SYN-LAB-SOUTH');
    const duplicateSite = (await receipts.detail(duplicate.id,true,'reviewer')).claims[0].eligibility.lines[0].site;
    assert.equal(duplicateSite.canConfirm,false);
    assert.deepEqual(duplicateSite.history,corrected.history);
    const rosterQuery = "UPDATE local_references SET digest=$1 WHERE version='SYN-LAB-1'";
    const digest = (await db.query("SELECT digest FROM local_references WHERE version='SYN-LAB-1'")).rows[0].digest;
    await db.query(rosterQuery,['a'.repeat(64)]);
    try {
      const blocked = await readSite();
      assert.equal(blocked.comparison,undefined);
      assert.equal(blocked.canConfirm,false);
      assert.deepEqual(blocked.history,corrected.history);
      await assert.rejects(receipts.confirmSite({...command,action:'correct_site',revision:corrected.history.length,
        source:'SYN-NEW',context:blocked.context},'benefits'),/STALE/);
    } finally {
      await db.query(rosterQuery,[digest]);
    }
    assert.deepEqual(await readSite(),corrected);
    await assert.rejects(db.query('DELETE FROM local_service_sites WHERE claim_id=$1',[command.claim]),/immutable/);
    await assert.rejects(db.query("DELETE FROM audit_events WHERE entity='service_site'"),/immutable/);
    assert.equal((await db.query('SELECT count(*)::int n FROM claim_jobs')).rows[0].n,0);
    console.log('Service date, two site-specific allowances, immutable corrections, duplicate and concurrent submission checks passed.');
    const startup = async (path = base) => {
      const worker = await localRuns(url, path);
      await worker.close();
    };
    await startup();
    await assert.rejects(startup(join(base, 'missing')), /LOCAL_ARCHIVE_PREFLIGHT_FAILED/);
    await db.query("UPDATE local_claim_people SET person_token='SYN-M99999' WHERE id=$1", [
      priorPerson,
    ]);
    await assert.rejects(startup(), /LOCAL_ARCHIVE_PREFLIGHT_FAILED/);
    await assert.rejects(receipts.detail(duplicate.id), /MIXED_PERSON_MISMATCH/);
    await db.query('UPDATE local_claim_people SET person_token=$1 WHERE id=$2', [
      inputs[0].memberId,
      priorPerson,
    ]);
    await startup();
    const siblings = async () => (await receipts.detail(original.id,true,'reviewer')).claims.slice(1);
    const beforeDamage = await siblings();
    await db.query("INSERT INTO audit_events(entity,entity_id,actor,action) VALUES ('service_site',$1,'reviewer','CONFIRM_SITE')",[command.claim]);
    assert.deepEqual(await siblings(),beforeDamage);
    assert.equal(await readSite(),undefined);
    await assert.rejects(receipts.confirmSite(command,'reviewer'),/SITE_HISTORY/);
    const isolated = (await receipts.mixedQueue('admin')).rows;
    assert.deepEqual(isolated.map(r=>[r.claim,r.outcome]),[[command.claim,'Site history unavailable']]);
    for (const role of ['finance','pricing','benefits'])
      assert.ok(!(await receipts.mixedQueue(role)).rows.some(r=>r.claim===command.claim));
    if (process.argv.includes('--browser')) {
      const local = createLocalClaims(url);
      try {
        const { reviewMixedFiles } = await import('./mixed-receipt-browser.mjs');
        await reviewMixedFiles(base,receipts,original,duplicate,null,local,{specialist:'admin',isolated:true});
      } finally { await local.close(); }
    }
    await db.query(
      "INSERT INTO audit_events(entity,entity_id,actor,action) VALUES ('inbound_file',$1,'system','MIXED_CLAIMS_INDEXED')",
      [duplicate.id],
    );
    await assert.rejects(startup(), /LOCAL_ARCHIVE_PREFLIGHT_FAILED/);
    assert.equal(await count(), 6);
    console.log(
      'Startup verified all mixed receipts. Missing archive, incorrect identity and orphaned audit prevented startup.',
    );
    // The UI replays only sanitized generated evidence. Exercise both holds together
    // and each independently so changing one row cannot mask another hold.
    const combined = await review(missing, { enrollments, routes: routes.slice(0, 2) });
    assert.deepEqual(combined.claims, [held.claims[0], baseline.claims[1], gap.claims[2]]);
    // Re-run the archived receipt with each independent source change. Export
    // only the dated match counts and disposition, never the identity inputs.
    const overlap = await review(inputs, {
      enrollments: [
        ...enrollments,
        { ...enrollments[0], enrollment: 'SYN-ALT', person: 'SYN-OTHER' },
      ],
      routes: [...routes, { ...routes[2], contract: 'SYN-ALT', schedule: 'SYN-ALT' }],
    });
    const expired = await review(inputs, {
      enrollments: enrollments.map((e, i) => i === 0 ? { ...e, end: '2026-04-09' } : e),
      routes: routes.map((r, i) => i === 2 ? { ...r, end: '2026-04-09' } : r),
    });
    for (const [result, first, third] of [
      [overlap, 'ENROLLMENT_AMBIGUOUS', 'ROUTE_AMBIGUOUS'],
      [expired, 'PERSON_UNVERIFIED', 'ROUTE_MISSING'],
    ]) {
      assert.deepEqual(result.claims[1], baseline.claims[1]);
      for (const [index, owner, reason] of [[0, 'Benefits', first], [2, 'Pricing', third]]) {
        const row = result.claims[index];
        assert.deepEqual([row.status, row.owner, row.reason], ['held', owner, reason]);
        assert.equal(row.lines, undefined);
        assert.equal(row.evidence[0].date, '2026-04-10');
      }
    }
    const example = baseline.claims.map(({ claim, group, lines }, i) => {
      const initial = combined.claims[i];
      const { contract, schedule, funding, plan } = lines[0];
      const { system, location } = inputs[i].encounter;
      return {
        reference: claim.claimReference,
        type: claim.type,
        transaction: claim.source.transaction,
        segment: claim.source.claimSegment,
        billed: claim.billedCents,
        services: claim.lines.map((l) => ({
          line: l.lineNo,
          segment: l.sourceSegment,
          date: l.serviceDate,
          billed: l.billedCents,
          code: l.code,
        })),
        group,
        system,
        location,
        contract,
        schedule,
        funding,
        plan,
        hold:
          initial.status === 'held'
            ? {
                owner: initial.owner,
                reason: initial.reason,
                rosterMatches: initial.evidence[0].rosterMatches,
                checks: [expired, overlap, baseline].map((result, index) => {
                  const outcome = result.claims[i];
                  const matched = outcome.status === 'matched';
                  const evidence = matched ? outcome.lines : outcome.evidence;
                  assert.equal(evidence.length, claim.lines.length);
                  assert.equal(matched, index === 2);
                  return {
                    sample: ['expired', 'overlap', 'verified'][index],
                    end: index === 0 ? '2026-04-09' : period.end,
                    status: outcome.status,
                    reason: outcome.reason ?? null,
                    dates: evidence.map(({ date, individualMatches }) => ({ date, individualMatches })),
                  };
                }),
              }
            : null,
      };
    });
    // Add eight unrelated pairs and one recurring person per receipt.
    const local = createLocalClaims(url);
    try {
      const addVisits = async (i) => {
        const sample = JSON.parse(bytes.toString());
        sample.envelope = sample.envelope.replaceAll('000000001', '00000002' + i);
        sample.companions[1].companion.memberId = 'SYN-M6000' + i;
        sample.companions[2].companion.memberId = 'SYN-M7000' + i;
        const seen = new Set((await receipts.list()).map((row) => row.id));
        await poll('page-' + i + '.json', Buffer.from(JSON.stringify(sample)));
        const added = (await receipts.list()).find((r) => !seen.has(r.id));
        assert.equal((await indexMixedReceipt(receipts, archive, added.id)).status, 'indexed');
      };
      for (let i = 0; i < 8; i++) await addVisits(i);
      const browse = {
        mode: 'browse',
        search: '',
        directoryPage: 0,
        selected: null,
        historyPage: 0,
      };
      const firstPage = await local.registryPage(browse);
      const secondPage = await local.registryPage({
        ...browse,
        revision: firstPage.revision,
        directoryPage: 1,
      });
      assert.equal(firstPage.total, 19);
      assert.equal(firstPage.people.length, 10);
      assert.equal(secondPage.people.length, 9);
      assert.equal(new Set([...firstPage.people, ...secondPage.people].map((p) => p.id)).size, 19);
      assert.ok(firstPage.people.every((p) => !('claims' in p) && !('coverage' in p)));
      const start = { mode: 'claim', claim: detail.claims[0].claimId, historyPage: 0 };
      const one = await local.registryPage(start);
      const two = await local.registryPage({ ...start, revision: one.revision, historyPage: 1 });
      assert.equal(one.historyTotal, 11);
      assert.equal(one.profile.claims[0].id, start.claim);
      assert.equal(one.profile.claims.length, 10);
      assert.equal(two.profile.claims.length, 1);
      assert.equal(
        new Set([...one.profile.claims, ...two.profile.claims].map((c) => c.id)).size,
        11,
      );
      assert.equal((await local.registryPage({ ...browse, search: start.claim })).historyTotal, 1);
      assert.equal((await local.registryPage({ ...browse, search: '%' })).total, 0);
      await assert.rejects(
        local.registryPage({ ...browse, selected: secondPage.people[0].id }),
        /PATIENT_SELECTION_CHANGED/,
      );
      const independent = { ...browse, search: 'SYN-M60000' };
      const before = await local.registryPage(independent);
      assert.equal(before.total, 1);
      const enroll = async () => {
        const group = 'SYN-RENEW', plan = 'SYN-NEXT';
        const term = { group, plan, start: '2027-01-01', end: '2027-12-31' };
        await local.operate({action:'register_employer', revision:0, group, issuer:'SYN-ISS', roster:'SYN-LAB-1'});
        await local.operate({action:'add_route', revision:1, ...term,
          system:'SYN-X', location:'SYN-LOC', schedule:'SYN-LAB-1', contract:'SYN-C', funding:'SYN-F'});
        assert.deepEqual(await local.registryPage({...start, revision:one.revision}), one);
        await local.operate({action:'add_coverage', revision:2, ...term,
          eligibilityId:'SYN-FAMILY', individual:'SYN-IND-0', personId:one.profile.id});
        await assert.rejects(local.registryPage({...start, revision:one.revision, historyPage:1}), /REGISTRY_CHANGED/);
        await assert.rejects(local.registryPage({...browse, revision:firstPage.revision, directoryPage:1}), /REGISTRY_CHANGED/);
        assert.deepEqual(await local.registryPage({...independent, revision:before.revision}), before);
        const updated = await local.registryPage(start);
        assert.equal(updated.profile.id,one.profile.id);
        assert.deepEqual(updated.profile.claims,one.profile.claims);
        assert.equal(updated.profile.coverage.length,one.profile.coverage.length + 1);
        return { ...updated, directoryRevision: (await local.registryPage(browse)).revision };
      };
      let renewed;
      if (process.argv.includes('--browser')) {
        const { reviewMixedFiles } = await import('./mixed-receipt-browser.mjs');
        await reviewMixedFiles(base, receipts, original, duplicate, null, local, {
          enroll: async () => { renewed = await enroll(); },
          receive: () => addVisits(8),
          claim: start.claim,
          token: one.profile.token,
        });
      } else {
        renewed = await enroll();
        await addVisits(8);
      }
      assert.ok(renewed);
      await assert.rejects(local.registryPage({...browse,directoryPage:1,revision:renewed.directoryRevision}),/REGISTRY_CHANGED/);
      await assert.rejects(local.registryPage({...start,revision:renewed.revision,historyPage:1}),/REGISTRY_CHANGED/);
      await assert.rejects(
        local.registryPage({ ...browse, directoryPage: 1, revision: firstPage.revision }),
        /REGISTRY_CHANGED/,
      );
      await assert.rejects(
        local.registryPage({ ...start, historyPage: 1, revision: one.revision }),
        /REGISTRY_CHANGED/,
      );
      assert.deepEqual(
        await local.registryPage({ ...independent, revision: before.revision }),
        before,
      );
      const byToken = { ...browse, search: one.profile.token };
      const latest = await local.registryPage(byToken);
      assert.ok(latest.profile.claims.every((c) => c.receipt !== original.id));
      // An incorrect restored receipt size must invalidate even an off-page visit.
      await db.query('UPDATE inbound_files SET size=size+1 WHERE receipt_id=$1', [original.id]);
      await assert.rejects(local.registryPage(byToken), /PATIENT_LINK_MISMATCH/);
      await assert.rejects(local.patients(start.claim), /PATIENT_LINK_MISMATCH/);
      assert.deepEqual(await local.registryPage(independent), before);
      await db.query('UPDATE inbound_files SET size=size-1 WHERE receipt_id=$1', [original.id]);
      assert.deepEqual(await local.registryPage(byToken), latest);
      // The oldest encounter is outside this history page. Change its
      // receipt metadata in this disposable database, leaving archive bytes intact.
      await db.query(
        "UPDATE inbound_files SET sha256=repeat('0',64),archive_ref=repeat('0',64)||'.bin' WHERE receipt_id=$1",
        [original.id],
      );
      await assert.rejects(local.registryPage(byToken), /PATIENT_LINK_MISMATCH/);
      assert.deepEqual(await local.registryPage(independent), before);
      // Model a partial restore in this disposable database. The indexed
      // encounter exists, but its immutable patient link was never restored.
      const visit = before.profile.claims[0];
      const inserted = await db.query(`
        INSERT INTO local_mixed_claims(receipt_id,segment,job_key,canonical)
        SELECT receipt_id,100,repeat('a',64),jsonb_set(canonical,'{source,claimSegment}','100')
        FROM local_mixed_claims WHERE id=$1 RETURNING id`, [visit.id]);
      assert.equal(inserted.rowCount, 1);
      await assert.rejects(local.registryPage(independent), /PATIENT_LINK_MISMATCH/);
      await assert.rejects(local.patients(visit.id), /PATIENT_LINK_MISMATCH/);
      await assert.rejects(local.registryPage({ ...start, claim: visit.id }), /PATIENT_LINK_MISMATCH/);
      assert.equal((await local.registryPage({ ...browse, search: 'SYN-M70000' })).historyTotal, 1);
      const missing = await db.query('SELECT * FROM local_mixed_people WHERE claim_id=$1',
        [inserted.rows[0].id]);
      assert.equal(missing.rowCount, 0);
      console.log(
        'Registry paging verified 19 people and 11 visits, including a pinned older claim.',
      );
    } finally {
      await local.close();
    }
    const path = new URL('../apps/web/src/mixedReceipt.json', import.meta.url);
    if (process.argv.includes('--write-example'))
      await writeFile(path, JSON.stringify(example, null, 2) + '\n');
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), example);
    console.log(
      'Initial receipt, one duplicate, three claims, two employers, three schedules. Benefits and Pricing holds isolated. No postings.',
    );
  } finally {
    await receipts.close();
  }
});

await browserSandbox(async ({ url, root, db }) => {
  const receipts = createReceiptStore(url);
  try {
    // Force a revision change between the first two observations. Retries
    // must establish stability again before indexing either copy.
    const proto = LocalFolderExchangeAdapter.prototype;
    const list = proto.listExpectedInbound;
    let observations = 0;
    proto.listExpectedInbound = async function (keys) {
      const entries = await list.call(this, keys);
      if (++observations === 1) entries[0].revision = 'staging-link-present';
      return entries;
    };
    let first;
    try {
      first = await loadMixedSample(root, receipts);
      assert.ok(observations >= 5);
    } finally {
      proto.listExpectedInbound = list;
    }
    assert.equal(first.status, 'indexed');
    assert.deepEqual(await loadMixedSample(root, receipts), { ...first, status: 'replayed' });
    assert.equal((await receipts.list()).length, 2);
    assert.equal((await db.query('SELECT count(*)::int n FROM local_mixed_claims')).rows[0].n, 3);
    assert.equal((await db.query('SELECT count(*)::int n FROM claim_jobs')).rows[0].n, 0);
    const { checkMixedRates } = await import('./mixed-rate-holds.mjs');
    await checkMixedRates(root,url,db,receipts,first);
    const bad = join(root, 'conflict');
    await LocalFolderExchangeAdapter.create(join(bad, 'rehearsal'));
    const path = join(bad, 'rehearsal', 'inbound', 'mixed-837-example-v1.json');
    await writeFile(path, 'different', { flag: 'wx' });
    await assert.rejects(loadMixedSample(bad, receipts), /SAMPLE_NOT_VERIFIED/);
    assert.equal(await readFile(path, 'utf8'), 'different');
    assert.equal((await receipts.list()).length, 2);
    const peer = createReceiptStore(url);
    const importFamily = () => [receipts, peer].map((store) => loadMixedSample(root, store, 'family'));
    const rows = async (sql) => (await db.query(sql)).rowCount;
    let family;
    try {
      const before = await rows('SELECT id FROM local_claim_people');
      await db.query(`
        CREATE FUNCTION interrupt_family() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'FAMILY_LINK_INTERRUPTED'; END $$;
        CREATE TRIGGER fail_family_link AFTER INSERT ON local_mixed_people
        FOR EACH ROW EXECUTE FUNCTION interrupt_family();
      `);
      const failed = await Promise.allSettled(importFamily());
      for (const result of failed) {
        assert.equal(result.status, 'rejected');
        assert.match(result.reason.message, /FAMILY_LINK_INTERRUPTED/);
      }
      assert.equal(await rows('SELECT id FROM local_claim_people'), before);
      assert.equal(await rows('SELECT id FROM local_mixed_claims'), 3);
      assert.equal(await rows('SELECT claim_id FROM local_mixed_people'), 3);
      assert.equal(await rows("SELECT id FROM audit_events WHERE action='MIXED_CLAIMS_INDEXED'"), 1);
      const pending = (await receipts.list()).filter((row) =>
        ![first.original, first.duplicate].includes(row.id));
      assert.equal(pending.length, 1);
      await db.query('DROP TRIGGER fail_family_link ON local_mixed_people');
      const archived = familyExample().bytes;
      const receiptId = pending[0].id;
      const { sha256 } = await receipts.archiveMetadata(receiptId);
      const decoded = decodeSyntheticBatch(archived, {receiptId, sha256});
      // Two encounters share the same child and reference but belong to different transactions.
      for(const mutate of [
        claim => { claim.source.transaction = '03'; },
        claim => { claim.claimReference = 'OTHER'; },
        claim => { claim.lines[0].serviceDate = '2026-04-21'; },
      ]){
        const changed = structuredClone(decoded);
        mutate(changed[0]);
        await assert.rejects(receipts.indexMixed(receiptId,sha256,archived.length,changed),/INVALID_FAMILY_EVIDENCE/);
        assert.equal(await rows('SELECT id FROM local_claim_people'),before);
        assert.equal(await rows('SELECT claim_id FROM local_mixed_people'),3);
        assert.equal(await rows("SELECT id FROM audit_events WHERE action='MIXED_CLAIMS_INDEXED'"),1);
      }
      const recovered = await Promise.all(importFamily());
      assert.deepEqual(recovered.map((r) => r.status).sort(), ['indexed', 'replayed']);
      family = recovered.find((r) => r.status === 'indexed');
      assert.equal(family.original, pending[0].id);
      const replay = { ...family, status: 'replayed' };
      assert.deepEqual(recovered.find((r) => r.status === 'replayed'), replay);
      const snapshot = await receipts.detail(family.original);
      const familyChecks = await receipts.detail(family.original, true);
      for (const c of familyChecks.claims)
        assert.equal(!!c.eligibility, c.intake.status === 'passed');
      assert.deepEqual(await Promise.all(importFamily()), [replay, replay]);
      assert.deepEqual(await peer.detail(family.duplicate), snapshot);
      assert.equal((await receipts.list()).length, 4);
      assert.equal(await rows('SELECT id FROM local_mixed_claims'), 9);
      assert.equal(await rows('SELECT claim_id FROM local_mixed_people'), 9);
      assert.equal(await rows("SELECT id FROM audit_events WHERE action='MIXED_CLAIMS_INDEXED'"), 2);
      console.log('Concurrent family retries reused one receipt after link rollback and preserved all IDs.');
    } finally {
      await peer.close();
    }
    const detail = await receipts.detail(family.original);
    assert.deepEqual(await receipts.detail(family.duplicate), detail);
    assert.equal(new Set(detail.claims.map((c) => c.claimId)).size, 6);
    assert.equal(new Set(detail.claims.map((c) => c.claimsPatientId)).size, 2);
    assert.equal(new Set(detail.claims.slice(0, 5).map((c) => c.claimsPatientId)).size, 1);
    assert.equal(new Set(detail.claims.map((c) => c.syntheticParties.subscriberId)).size, 1);
    assert.deepEqual(
      detail.claims.map((c) => c.intake.status),
      ['passed', 'held', 'rejected', 'rejected', 'passed', 'passed'],
    );
    assert.deepEqual(
      detail.claims.map((c) => c.intake.matchedSegment),
      [null, 4, 4, null, null, null],
    );
    assert.deepEqual(
      detail.claims.flatMap((c) => c.intake.reasons),
      ['POTENTIAL_DUPLICATE', 'EXACT_DUPLICATE', 'INVALID_NPI_CHECKSUM'],
    );
    const archive = await LocalFolderExchangeAdapter.create(join(root, 'rehearsal'));
    const compare = () => inspectMixedResponses(receipts, archive, family.original);
    const response = await compare();
    assert.equal(response.releaseAllowed, false);
    assert.deepEqual(response.transactions.map(t => [t.interchange, t.group, t.transaction, t.syntax]), [
      ['000000201', '9', '01', '999'],
      ['000000201', '9', '02', '999'],
      ['000000201', '9', '03', '999'],
    ]);
    const lines = response.transactions.flatMap(t => t.claims);
    assert.deepEqual(lines.map(c => [c.segment, c.response]), [
      [4, '277CA'], [6, null], [10, '277CA'], [12, '277CA'], [14, '277CA'], [18, '277CA'],
    ]);
    assert.deepEqual(lines.map(c => c.id), detail.claims.map(c => c.claimId));
    assert.deepEqual(lines.map(c => c.intake.status), detail.claims.map(c => c.intake.status));
    assert.deepEqual(await compare(), response);
    assert.deepEqual(await inspectMixedResponses(receipts, archive, family.duplicate),
      { status: 'duplicate', original: family.original, claims: [] });
    assert.equal(await rows("SELECT id FROM audit_events WHERE action='MIXED_CLAIMS_INDEXED'"), 2);
    assert.equal(await rows('SELECT id FROM local_documents'), 0);
    console.log('Three transaction controls and six distinct claim results verified without publication.');
    const shadow = await previewMixedReceipt(
      receipts,
      archive,
      family.original,
      { enrollments, routes },
      [],
    );
    assert.deepEqual(
      shadow.claims.map((c) => c.owner ?? c.status),
      ['Benefits', 'Reviewer', 'rejected', 'rejected', 'Benefits', 'Benefits'],
    );
    assert.equal((await db.query('SELECT count(*)::int n FROM claim_jobs')).rows[0].n, 0);
    const restarted = await localRuns(url, root);
    await restarted.close();
    assert.deepEqual(await receipts.detail(family.original), detail);
    const local = createLocalClaims(url);
    try {
      const registry = await local.patients();
      const patient = registry.find((p) => p.id === detail.claims[0].claimsPatientId);
      assert.equal(patient.name, 'Riley Example');
      assert.equal(patient.claims.length, 5);
      assert.equal(patient.coverage.length, 0);
      const subscriber = registry.find((p) => p.id === detail.claims[5].claimsPatientId);
      assert.equal(subscriber.name, 'Avery Example');
      assert.ok(patient.claims.every(c=>c.relationship==='Child'));
      assert.equal(subscriber.claims[0].relationship,'Self');
      for(const profile of [patient,subscriber]){
        const scoped=await local.registryPage({mode:'claim',claim:profile.claims[0].id,historyPage:0});
        assert.equal(scoped.profile.id,profile.id);
        assert.ok(scoped.profile.claims.every(c=>c.relationship===profile.claims[0].relationship));
        assert.ok(!JSON.stringify(scoped).includes('SYN-SUB-'));
      }
      assert.deepEqual(await local.patients(patient.claims[3].id), [patient]);
      assert.deepEqual(await local.patients(subscriber.claims[0].id), [subscriber]);
      assert.deepEqual(await local.patients(patient.id), []);
      assert.ok(!JSON.stringify(registry).includes('SYN-SUB-'));
      if (process.argv.includes('--browser')) {
        const { reviewMixedFiles } = await import('./mixed-receipt-browser.mjs');
        await reviewMixedFiles(
          root,
          receipts,
          { id: first.original },
          { id: first.duplicate, duplicateOf: first.original },
          family.original,
          local,
        );
      }
      await db.query("UPDATE local_claim_people SET person_token='SYN-M99999' WHERE id=$1", [
        patient.id,
      ]);
      await assert.rejects(local.patients(), /PATIENT_LINK_MISMATCH/);
      await assert.rejects(local.patients(patient.claims[3].id), /PATIENT_LINK_MISMATCH/);
      assert.deepEqual(await local.patients(subscriber.claims[0].id), [subscriber]);
      await db.query('UPDATE local_claim_people SET person_token=$1 WHERE id=$2', [patient.token, patient.id]);
      assert.deepEqual(await local.patients(patient.claims[0].id), [patient]);
      // A restored extra visit with the right person and receipt still needs
      // a matching segment. No update to the immutable source rows is allowed.
      await db.query(`
        WITH extra AS (
          INSERT INTO local_mixed_claims(receipt_id,segment,job_key,canonical)
          SELECT receipt_id,999,repeat('b',64),jsonb_set(canonical,'{source,claimSegment}','999')
          FROM local_mixed_claims WHERE id=$1 RETURNING id
        )
        INSERT INTO local_mixed_people(claim_id,person_id) SELECT id,$2 FROM extra`,
        [patient.claims[0].id, patient.id]);
      await assert.rejects(local.patients(patient.claims[0].id), /PATIENT_LINK_MISMATCH/);
      await assert.rejects(local.registryPage({mode:'claim',claim:patient.claims[0].id,historyPage:0}),
        /PATIENT_LINK_MISMATCH/);
      assert.deepEqual(await local.patients(subscriber.claims[0].id), [subscriber]);
    } finally {
      await local.close();
    }
    console.log(
      'Two family patient IDs, one coverage ID, six claim IDs and isolated duplicate checks passed.',
    );
    console.log('Repeat sample import and no-overwrite conflict passed.');
  } finally {
    await receipts.close();
  }
});

// Simulate a partial restore where an encounter and its link are both absent.
// An intact sibling claim must not make the dependent's shorter history look valid.
await browserSandbox(async ({ url, root, db }) => {
  const receipts = createReceiptStore(url);
  const local = createLocalClaims(url);
  try {
    const family = await loadMixedSample(root, receipts, 'family');
    const { claims } = await receipts.detail(family.original);
    const history = (index) => local.registryPage({ mode: 'claim', claim: claims[index].claimId, historyPage: 0 });
    const child = await history(1);
    const subscriber = await history(5);
    assert.equal(child.historyTotal, 5);
    await db.query('BEGIN');
    try {
      await db.query('ALTER TABLE local_mixed_people DISABLE TRIGGER preserve_mixed_person');
      await db.query('ALTER TABLE local_mixed_claims DISABLE TRIGGER preserve_mixed_claim');
      await db.query('DELETE FROM local_mixed_people WHERE claim_id=$1', [claims[0].claimId]);
      await db.query('DELETE FROM local_mixed_claims WHERE id=$1', [claims[0].claimId]);
      await db.query('ALTER TABLE local_mixed_claims ENABLE TRIGGER preserve_mixed_claim');
      await db.query('ALTER TABLE local_mixed_people ENABLE TRIGGER preserve_mixed_person');
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
    await assert.rejects(history(1), /PATIENT_LINK_MISMATCH/);
    await assert.rejects(local.patients(claims[1].claimId), /PATIENT_LINK_MISMATCH/);
    assert.deepEqual(await history(5), subscriber);
    assert.equal((await db.query('SELECT count(*)::int n FROM local_mixed_claims')).rows[0].n, 5);
  } finally {
    await local.close();
    await receipts.close();
  }
});

// A verified digest proves what arrived, including ambiguous evidence.
// Retrying these receipts must never assign a person or queue a partial batch.
await browserSandbox(async ({ url, root, db }) => {
  const folder = join(root, 'conflicts');
  const archive = await LocalFolderExchangeAdapter.create(folder);
  const receipts = createReceiptStore(url);
  try {
    const text = bytes.toString();
    const variants = [
      [
        text.replace('"memberId"', '"member\\u0049d":"SYN-OTHER","memberId"'),
        /INVALID_FIXTURE_PAYLOAD/,
      ],
      [text.replace('"billedCents":60000', '"billedCents":60000.000000000001'), /INVALID_FIXTURE_PAYLOAD/],
      [text.replace('"claimSegment":11', '"claimSegment":11.0000000000000001'), /INVALID_FIXTURE_PAYLOAD/],
      [text.replace('ZZ*SYN ', 'ZZ*BAD '), /UNSUPPORTED_FIXTURE_837/],
      [text.replaceAll('000000001', 'ABC000001'), /UNSUPPORTED_FIXTURE_837/],
      [text.replace('ST*837*02', 'ST*837*A2').replace('SE*4*02', 'SE*4*A2'), /UNSUPPORTED_FIXTURE_837/],
      [text.replace('CLM*C*', 'CLM*C:A*'), /UNSUPPORTED_FIXTURE_837/],
      [text.replace('IEA*1*000000001', 'IEA*1*000000001*EXTRA'), /UNSUPPORTED_FIXTURE_837/],
      [text.replace('"companion":{', '"companion":{"source":{},'), /INVALID_FIXTURE_COMPANION/],
    ];
    const seen = new Set();
    for (const [i, [content, reason]] of variants.entries()) {
      assert.notEqual(content, text);
      await writeFile(join(folder, 'inbound', 'conflict-' + i + '.json'), content, { flag: 'wx' });
      const poller = new InboundReceiptPoller(archive, receipts);
      await poller.poll(Date.now());
      assert.equal((await poller.poll(Date.now())).failed, 0);
      const added = (await receipts.list()).filter((row) => !seen.has(row.id));
      assert.equal(added.length, 1);
      const id = added[0].id;
      seen.add(id);
      const metadata = await receipts.archiveMetadata(id);
      await assert.rejects(
        previewMixedReceipt(receipts, archive, id, { enrollments, routes }, []),
        reason,
      );
      for (let attempt = 0; attempt < 2; attempt++)
        await assert.rejects(indexMixedReceipt(receipts, archive, id), reason);
      assert.deepEqual(await receipts.archiveMetadata(id), metadata);
      assert.deepEqual(await archive.readVerifiedArchive(metadata.sha256), Buffer.from(content));
    }
    for (const table of ['local_claim_people', 'local_mixed_claims', 'claim_jobs'])
      assert.equal((await db.query('SELECT count(*)::int n FROM ' + table)).rows[0].n, 0);
    console.log(
      'Conflicting 837s retained exact archives and receipts with no people, claims or jobs.',
    );
  } finally {
    await receipts.close();
  }
});
