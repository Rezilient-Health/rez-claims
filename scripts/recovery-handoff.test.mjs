import { comparisonDigest } from './comparison-backup.mjs';
import { dispatchDigest } from './dispatch-backup.mjs';
import { createLocalClaims } from '@rez-claims/db';
import { archiveDatabase, sandbox } from './recovery-lab.mjs';
import { reviewDigest, followUpDigest } from './review-backup.mjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm, rename, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const root = await mkdtemp(join(tmpdir(), 'claims-handoff-'));
const tool = resolve('scripts/recovery-handoff.mjs');
const run = (...args) => {
  const result = spawnSync(process.execPath, [tool, ...args], {
    encoding: 'utf8',
    cwd: root,
    env: { ...process.env, COMPOSE_FILE: resolve('compose.yaml') },
  });
  assert.ifError(result.error);
  return result;
};
try {
  const prepare = run('prepare');
  assert.equal(prepare.status, 0, prepare.stderr);
  const key = prepare.stdout.match(/-- ([a-f0-9]{64})/)[1];
  const status = () =>
    JSON.parse(readFileSync(join(root, '.local', 'recovery-status', 'latest.json'), 'utf8'));
  const verify = () => {
    const verified = run('verify', key);
    assert.equal(verified.status, 0, verified.stderr);
    assert.deepEqual(status(), { state: 'verified', version: 15, checkedAt: status().checkedAt });
    assert.match(verified.stdout, /Employee sign-outs matched/);
    assert.match(verified.stdout, /Failed jobs and control counters/);
    assert.match(verified.stdout, /Pilot claim and payment records matched/);
    assert.match(verified.stdout, /Review event links/);
    assert.match(verified.stdout, /Payee enrollment/);
    assert.match(verified.stdout, /Service clock and ownership audit/);
    assert.match(verified.stdout, /835 review and audit/);
    assert.match(verified.stdout, /Linked reassessment and original finding/);
    assert.match(verified.stdout, /Signed comparison verified from both claims/);
    assert.match(verified.stdout, /Four bank instructions and Finance review/);
    assert.match(verified.stdout, /Open Pricing escalation/);
    assert.match(verified.stdout, /Benefits follow-up, transfers and duplicate prevention/);
    assert.match(verified.stdout, /12 mixed claims verified across pages/);
    assert.match(verified.stdout, /14 submissions · 6 employer revisions/);
    assert.match(verified.stdout, /one resumed 835 verified across worker restart/);
  };
  const blocked = (hash = key) => {
    const failed = run('verify', hash);
    assert.equal(failed.status, 1);
    assert.deepEqual(status(), { state: 'failed', checkedAt: status().checkedAt });
    assert.match(failed.stderr, /Recovery check failed/);
    assert.doesNotMatch(failed.stdout + failed.stderr, /SYN-|postgresql:|claims_drill_/);
  };
  verify();
  const manifest = join(root, '.local', 'recovery-manifests', key + '.json');
  const record = JSON.parse(await readFile(manifest, 'utf8'));
  assert.match(record.services, /^[a-f0-9]{64}$/);
  assert.match(record.comparison, /^[a-f0-9]{64}$/);
  assert.match(record.dispatch, /^[a-f0-9]{64}$/);
  assert.match(record.followUp, /^[a-f0-9]{64}$/);
  assert.match(record.review, /^[a-f0-9]{64}$/);
  assert.match(record.family, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(record), /Avery|Riley|SYN-M|SYN-SUB/);
  const folder = join(root, '.local', 'recovery', record.id);
  const archive = join(folder, 'exchange');
  // Change one fact at a time in a new restored copy. Never edit the source.
  const dump = await readFile(join(folder, 'claims.dump'));
  // Re-export a disposable restore with both halves of the review missing.
  // Its dump checksum matches, so only the independent evidence can catch this.
  const partial = await sandbox(async target => {
    archiveDatabase('pg_restore', target.name, ['--exit-on-error', '--no-owner', '--no-acl'], dump);
    return archiveDatabase('pg_dump', target.name, [
      '-Fc', '--no-owner', '--no-acl', '--exclude-table-data=public.local_service_reviews',
    ]);
  }, { migrate: false });
  const missing = await sandbox(async target => {
    archiveDatabase('pg_restore', target.name, ['--exit-on-error', '--no-owner', '--no-acl'], partial);
    const result = await target.db.query("DELETE FROM audit_events WHERE action='SERVICE_CORRECTION_NEEDED'");
    assert.equal(result.rowCount, 1);
    return archiveDatabase('pg_dump', target.name, ['-Fc', '--no-owner', '--no-acl']);
  }, { migrate: false });
  async function rejectReplacement(replacement) {
    const damaged = JSON.stringify({ ...record, dump: createHash('sha256').update(replacement).digest('hex') });
    const damagedKey = createHash('sha256').update(damaged).digest('hex');
    await writeFile(join(root, '.local', 'recovery-manifests', damagedKey + '.json'), damaged, { flag: 'wx' });
    try {
      await writeFile(join(folder, 'claims.dump'), replacement);
      blocked(damagedKey);
    } finally {
      await writeFile(join(folder, 'claims.dump'), dump);
    }
  }
  await rejectReplacement(missing);
  const omitted = await sandbox(async target => {
    archiveDatabase('pg_restore', target.name, ['--exit-on-error', '--no-owner', '--no-acl'], dump);
    return archiveDatabase('pg_dump', target.name, [
      '-Fc', '--no-owner', '--no-acl', '--exclude-table-data=public.local_employee_signouts',
    ]);
  }, { migrate: false });
  await rejectReplacement(omitted);
  for (const sql of [
    "INSERT INTO local_employee_signouts VALUES (repeat('a',64),gen_random_uuid(),'finance',now())",
    "DELETE FROM dead_letters",
    "UPDATE dead_letters SET alerted_at=now()",
    "UPDATE control_number_sequences SET last_value=1 WHERE scope='SYN-RECOVERY-835'",
    "INSERT INTO control_number_sequences VALUES ('SYN-EXTRA', 15)",
  ]) {
    const damaged = await sandbox(async target => {
      archiveDatabase('pg_restore', target.name, ['--exit-on-error', '--no-owner', '--no-acl'], dump);
      assert.equal((await target.db.query(sql)).rowCount, 1);
      return archiveDatabase('pg_dump', target.name, ['-Fc', '--no-owner', '--no-acl']);
    }, { migrate: false });
    await rejectReplacement(damaged);
  }
  console.log('Missing or prematurely acknowledged failures and changed controls blocked.');
  const alteredLink = await sandbox(async target => {
    archiveDatabase('pg_restore', target.name, ['--exit-on-error', '--no-owner', '--no-acl'], dump);
    await target.db.query('ALTER TABLE audit_events DISABLE TRIGGER preserve_review_link');
    const changed = await target.db.query(
      `UPDATE audit_events SET review_digest=repeat('0',64)
       WHERE id=(SELECT id FROM audit_events WHERE review_revision IS NOT NULL LIMIT 1)`);
    assert.equal(changed.rowCount, 1);
    await target.db.query('ALTER TABLE audit_events ENABLE TRIGGER preserve_review_link');
    return archiveDatabase('pg_dump', target.name, ['-Fc', '--no-owner', '--no-acl']);
  }, { migrate: false });
  await rejectReplacement(alteredLink);
  console.log('Restore rejected altered review links despite a matching dump checksum.');
  // Retain the archive and receipt digest, but alter a service on an unpaid claim.
  const wrongService = await sandbox(async target => {
    archiveDatabase('pg_restore', target.name, ['--exit-on-error', '--no-owner', '--no-acl'], dump);
    const changed = await target.db.query(
      `UPDATE local_claims SET canonical=jsonb_set(canonical,'{lines,0,units}','"9"')
       WHERE scenario='below-rate' AND claim_state='HELD' AND canonical #>> '{lines,0,units}' <> '9'`);
    assert.equal(changed.rowCount, 1);
    return archiveDatabase('pg_dump', target.name, ['-Fc', '--no-owner', '--no-acl']);
  }, { migrate: false });
  await rejectReplacement(wrongService);
  const reassigned = await sandbox(async target => {
    archiveDatabase('pg_restore', target.name, ['--exit-on-error', '--no-owner', '--no-acl'], dump);
    const changed = await target.db.query(
      `UPDATE local_claims SET owner=CASE WHEN owner='BENEFITS' THEN 'PRICING' ELSE 'BENEFITS' END
       WHERE scenario='below-rate' AND claim_state='HELD'`);
    assert.equal(changed.rowCount, 1);
    return archiveDatabase('pg_dump', target.name, ['-Fc', '--no-owner', '--no-acl']);
  }, { migrate: false });
  await rejectReplacement(reassigned);
  console.log('Restore rejected a reassigned unpaid hold with unchanged payment totals.');
  console.log('Restore rejected an unpaid service change despite a matching dump checksum.');
  const reviewFaults = [
    "UPDATE local_claims SET owner='BENEFITS' WHERE id=$1",
    "UPDATE local_review_actions SET investigation=NULL WHERE claim_id=$1 AND action='ESCALATE'",
    "UPDATE local_review_actions SET note='Changed finding.' WHERE claim_id=$1 AND action='NOTE'",
    "DELETE FROM audit_events WHERE entity_id=$1 AND action='REVIEW_NOTE'",
    "UPDATE audit_events SET at=at+interval '1 second' WHERE entity_id=$1 AND action='REVIEW_ESCALATE'",
  ].map((sql) => ['unlisted', sql]);
  for (const [scenario, sql] of [
    ...reviewFaults,
    ['possible-duplicate', "UPDATE local_review_actions SET comparison=NULL WHERE claim_id=$1 AND action='ASSIGN'"],
    ['possible-duplicate', "UPDATE audit_events SET employee_id=gen_random_uuid() WHERE entity_id=$1 AND action='REVIEW_NOTE'"],
    ['possible-duplicate', "UPDATE audit_events SET employee_id=gen_random_uuid() WHERE entity_id=$1 AND action='REVIEW_ASSIGN'"],
    ['possible-duplicate', "UPDATE local_review_actions SET note='Changed finding.' WHERE claim_id=$1 AND action='NOTE'"],
    ...[
      "DELETE FROM local_review_actions WHERE claim_id=$1 AND action='NOTE' AND investigation IS NULL",
      "UPDATE local_review_actions SET investigation=NULL WHERE claim_id=$1 AND action='NOTE' AND investigation IS NOT NULL",
      "UPDATE local_review_actions SET note='Different instructions.' WHERE claim_id=$1 AND action='ASSIGN' AND owner='PRICING'",
      "DELETE FROM audit_events WHERE entity_id=$1 AND action='ESCALATION_TRANSFERRED' AND actor='simulated benefits'",
      "UPDATE audit_events SET at=at+interval '1 second' WHERE entity_id=$1 AND action='ESCALATION_TRANSFERRED' AND actor='simulated pricing'",
    ].map((sql) => ['unknown-provider', sql]),
    [
      'facility',
      "UPDATE local_bank_dispatch SET authorized_at=authorized_at+interval '1 second' WHERE claim_id=$1",
    ],
    [
      'multi-line',
      'UPDATE local_bank_dispatch SET bank_reference=gen_random_uuid() WHERE claim_id=$1',
    ],
    [
      'multi-unit',
      "DELETE FROM audit_events WHERE entity_id=$1 AND action='BANK_DISPATCH_REJECTED'",
    ],
    [
      'modifier',
      "UPDATE audit_events SET employee_id=gen_random_uuid() WHERE entity_id=$1 AND action='PAYOUT_REVIEWED'",
    ],
    ['modifier', "DELETE FROM local_events WHERE claim_id=$1 AND action='PAYOUT_REVIEWED'"],
    [
      'facility',
      "UPDATE audit_events SET at=at+interval '1 second' WHERE entity_id=$1 AND action='BANK_DISPATCH_AUTHORIZED'",
    ],
    ['multi-line', "DELETE FROM audit_events WHERE entity_id=$1 AND action='INITIATE'"],
  ]) {
    await sandbox(
      async (target) => {
        archiveDatabase(
          'pg_restore',
          target.name,
          ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'],
          dump,
        );
        const store = createLocalClaims(target.url);
        try {
          await target.db.query("SET TIME ZONE 'America/Denver'");
          const [digest, expected] =
            scenario === 'possible-duplicate'
              ? [comparisonDigest, record.comparison]
              : scenario === 'unlisted'
              ? [reviewDigest, record.review]
              : scenario === 'unknown-provider'
                ? [followUpDigest, record.followUp]
                : [dispatchDigest, record.dispatch];
          const check = async () =>
            assert.equal(await digest(target.db, store, record.batch), expected);
          await check();
          const [batch] = await store.list(undefined, record.batch);
          const claim = batch.claims.find((c) => c.scenario === scenario);
          if (sql.startsWith('UPDATE local_bank_dispatch')) {
            await assert.rejects(target.db.query(sql, [claim.id]), /Bank dispatch is immutable/);
            await check();
          } else {
            assert.equal((await target.db.query(sql, [claim.id])).rowCount, 1);
            await assert.rejects(check, { code: 'ERR_ASSERTION' });
          }
        } finally {
          await store.close();
        }
      },
      { migrate: false },
    );
  }
  // Earlier manifests verify only their declared evidence.
  for (const version of [3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14]) {
    const legacy = { ...record, version };
    delete legacy.signouts;
    if (version < 14) delete legacy.queue;
    if (version < 13) delete legacy.pilot;
    if (version < 12) delete legacy.reviewLinks;
    if (version < 11) delete legacy.enrollments;
    if (version < 10) delete legacy.clocks;
    if (version < 9) delete legacy.services;
    if (version < 7) delete legacy.comparison;
    if (version < 6) delete legacy.followUp;
    if (version < 5) delete legacy.dispatch;
    if (version === 3) delete legacy.review;
    const legacyBytes = JSON.stringify(legacy);
    const legacyKey = createHash('sha256').update(legacyBytes).digest('hex');
    await writeFile(join(root, '.local', 'recovery-manifests', legacyKey + '.json'), legacyBytes, {
      flag: 'wx',
    });
    const previous = run('verify', legacyKey);
    assert.equal(previous.status, 0, previous.stderr);
    assert.equal(status().version, version);
    assert.equal(previous.stdout.includes('Open Pricing escalation'), version >= 4);
    assert.equal(previous.stdout.includes('Four bank instructions'), version >= 5);
    assert.equal(previous.stdout.includes('Benefits follow-up'), version >= 6);
    assert.equal(previous.stdout.includes('Signed comparison'), version >= 7);
    assert.equal(previous.stdout.includes('835 review and audit'), version >= 9);
    assert.equal(previous.stdout.includes('Service clock and ownership audit'), version >= 10);
    assert.equal(previous.stdout.includes('Payee enrollment'), version >= 11);
    assert.equal(previous.stdout.includes('Review event links'), version >= 12);
    assert.equal(previous.stdout.includes('Pilot claim and payment'), version >= 13);
    assert.equal(previous.stdout.includes('Failed jobs and control counters'), version >= 14);
    assert.doesNotMatch(previous.stdout, /Employee sign-outs matched/);
  }

  const sample = join(archive, record.files.find(([name]) => name.includes('/archive/'))[0]);
  // A well-formed manifest can still describe the wrong register or pending file.
  for (const field of [
    'register',
    'content',
    'document',
    'family',
    'review',
    'dispatch',
    'followUp',
    'pilot',
    'queue',
    'signouts',
    'reviewLinks',
    'enrollments',
    'clocks',
    'services',
    'comparison',
    'version',
  ]) {
    const mismatch = structuredClone(record);
    if (field === 'version') mismatch.version = 5;
    else if (
      field === 'signouts' ||
      field === 'queue' ||
      field === 'pilot' ||
      field === 'reviewLinks' ||
      field === 'enrollments' ||
      field === 'clocks' ||
      field === 'services' ||
      field === 'comparison' ||
      field === 'followUp' ||
      field === 'dispatch' ||
      field === 'family' ||
      field === 'review'
    )
      mismatch[field] = '0'.repeat(64);
    else mismatch.settlement[field] = field === 'document' ? crypto.randomUUID() : '0'.repeat(64);
    const bytes = JSON.stringify(mismatch);
    const hash = createHash('sha256').update(bytes).digest('hex');
    await writeFile(join(root, '.local', 'recovery-manifests', hash + '.json'), bytes, {
      flag: 'wx',
    });
    blocked(hash);
  }
  blocked('0'.repeat(64));
  blocked('../invalid');
  for (const path of [manifest, join(folder, 'claims.dump'), sample]) {
    const original = await readFile(path);
    const changed = Buffer.from(original);
    changed[changed.length - 1] ^= 1;
    await writeFile(path, changed);
    blocked();
    await writeFile(path, original);
  }
  const extra = join(archive, 'unexpected');
  await writeFile(extra, 'test', { flag: 'wx' });
  blocked();
  await rm(extra);
  const saved = join(root, 'outside');
  await rename(sample, saved);
  blocked();
  await symlink(saved, sample);
  blocked();
  await rm(sample);
  await rename(saved, sample);
  verify();
  console.log(
    'Fresh process verified twice. Bank evidence faults, wrong dispatch digest, review digest, family digest, payment register, remittance content or ID, invalid fingerprint, changed manifest, dump and archive, extra file, missing file and symbolic link blocked.',
  );
} finally {
  await rm(root, { recursive: true, force: true });
}
