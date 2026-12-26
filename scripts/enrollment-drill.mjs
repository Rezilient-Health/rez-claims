import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { createEnrollmentHistory } from '@rez-claims/db';
import { compareEnrollment, checkEnrolledFunding, compareFundingBatch } from '@rez-claims/domain';

export async function checkEnrollment({ url, db }) {
  const user = () => ({
    role: 'finance',
    employeeId: randomUUID(),
    workspaceKey: randomUUID(),
    expiresAt: Date.now() + 60000,
  });
  const first = user(),
    second = user();
  let employee = first;
  const scope = {
    organization: 'SYN-ORG',
    group: 'SYN-A',
    location: 'SYN-SITE',
    plan: 'SYN-PLAN',
    contract: 'SYN-C',
    revision: 'SYN-R1',
    enabled: true,
  };
  const dates = { start: '2026-01-01', end: '2026-12-31' };
  const mapping = 'SYN-MAP';
  const row = {
    ...dates,
    form: '837P',
    payee: 'SYN-P',
    mapping,
    billingNpi: '0000000006',
    tin: '123456789',
    status: 'approved',
    approvalRevision: scope.revision,
  };
  const directory = { scope, rows: [row] };
  const open = () => createEnrollmentHistory(url, async () => ({ employee, directory }));
  let store = open();
  const review = (command) => store.review(mapping, command);
  const command = (step, base, revision = 'SYN-V1') => ({
    step,
    base,
    revision,
    evidence: 'SYN-REF',
    confirmed: true,
    ...(step === 'prepare' && dates),
  });
  const employerId = randomUUID();
  const claim = {
    id: randomUUID(),
    employerId,
    accountId: randomUUID(),
    payeeId: row.payee,
    batchId: randomUUID(),
    held: false,
    dueCents: 1100,
  };
  const run = {
    ...claim,
    scope,
    asOf: '2026-06-02',
    preparedBy: first.employeeId,
    totalCents: 1100,
    claims: [claim],
    mapping,
    enrollmentRevision: 'SYN-V1',
    directoryRevision: scope.revision,
  };
  async function funding() {
    const item = {
      form: '837P',
      group: scope.group,
      billingNpi: row.billingNpi,
      billingTaxId: row.tin,
      issues: [],
      lines: [{ dates: ['20260601'] }],
    };
    const enrollment = compareEnrollment(
      item,
      scope,
      directory,
      { revision: run.enrollmentRevision, date: '2026-06-02' },
      (await review()).current,
    );
    const port = {
      verifyBearer: async () => second.employeeId,
      grant: async (actorId) => ({ actorId, employerId, role: 'payment_approver' }),
    };
    const balance = { id: claim.accountId, employerId, availableCents: 1100 };
    const approvals = new Map([
      [
        claim.id,
        {
          ...claim,
          scope,
          claimId: claim.id,
          approvedCents: 1100,
          preparedBy: first.employeeId,
          consumed: false,
          enrollment,
        },
      ],
    ]);
    const batch = await compareFundingBatch(port, 'Bearer fixture', {
      employerId,
      batchId: run.batchId,
      groups: [run],
      balances: [balance],
      approvals,
    });
    assert.deepEqual(batch, {
      result: 'FUNDS_AVAILABLE',
      paymentAllowed: false,
      positions: [
        {
          accountId: claim.accountId,
          availableCents: 1100,
          requiredCents: 1100,
          shortfallCents: 0,
        },
      ],
    });
    return checkEnrolledFunding(port, 'Bearer fixture', run, balance, approvals);
  }
  try {
    await assert.rejects(review({ ...command('prepare', 0), confirmed: false }));
    await review(command('prepare', 0));
    await assert.rejects(review(command('approve', 1)), /INDEPENDENT/);
    employee = second;
    row.tin = '123456788';
    await assert.rejects(review(command('approve', 1)), /DIRECTORY_CHANGED/);
    row.tin = '123456789';
    const results = await Promise.allSettled([
      review(command('approve', 1)),
      review(command('approve', 1)),
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    await store.close();
    store = open();
    assert.deepEqual(await funding(), {
      result: 'FUNDS_AVAILABLE',
      shortfallCents: 0,
      paymentAllowed: false,
    });
    const approval = (await db.query(
      "SELECT id FROM local_payee_history WHERE sequence=2 AND entry->'record'->>'mapping'=$1", [mapping],
    )).rows[0].id;
    await assert.rejects(db.query("UPDATE audit_events SET actor='unknown' WHERE id=$1", [approval]), /append only/);
    await assert.rejects(db.query('DELETE FROM audit_events WHERE id=$1', [approval]), /append only/);
    assert.equal((await funding()).result, 'FUNDS_AVAILABLE');
    scope.group = 'SYN-B';
    assert.equal((await review()).current, null);
    scope.group = 'SYN-A';
    employee = { ...second, role: 'reviewer' };
    await assert.rejects(review(), /FINANCE_REQUIRED/);
    employee = first;
    await review(command('prepare', 2, 'SYN-V2'));
    await assert.rejects(funding(), /ENROLLMENT_RECHECK/);
    employee = second;
    await review(command('approve', 3, 'SYN-V2'));
    await assert.rejects(funding(), /ENROLLMENT_RECHECK/);
    run.enrollmentRevision = 'SYN-V2';
    assert.equal((await funding()).paymentAllowed, false);
    await review(command('revoke', 4, 'SYN-V2'));
    await assert.rejects(funding(), /ENROLLMENT_RECHECK/);
    // A partial restore can lose the last revocation while retaining its
    // audit event. Do not fall back to the earlier approved revision.
    await db.query('ALTER TABLE local_payee_history DISABLE TRIGGER immutable_payee_history');
    try {
      const removed = await db.query(
        "DELETE FROM local_payee_history WHERE sequence=5 AND entry->'record'->>'mapping'=$1 RETURNING *",
        [mapping],
      );
      assert.equal(removed.rowCount, 1);
      const saved = removed.rows[0];
      try {
        await assert.rejects(funding(), /INVALID_ENROLLMENT_HISTORY/);
        await assert.rejects(review(command('prepare', 4, 'SYN-V3')), /INVALID_ENROLLMENT_HISTORY/);
        scope.group = 'SYN-B';
        assert.equal((await review()).current, null);
        // Older backups lack the scope field. Never guess which mapping
        // an unmatched signature belongs to, even in a different group.
        await db.query('ALTER TABLE audit_events DISABLE TRIGGER immutable_payee_audit');
        try {
          const clear = value => db.query('UPDATE audit_events SET enrollment_scope=$1 WHERE id=$2',
            [value, saved.id]);
          await clear(null);
          await assert.rejects(review(), /INVALID_ENROLLMENT_HISTORY/);
          await clear(createHash('sha256').update(saved.stream).digest('hex'));
        } finally {
          await db.query('ALTER TABLE audit_events ENABLE TRIGGER immutable_payee_audit');
        }
      } finally {
        scope.group = 'SYN-A';
        await db.query('INSERT INTO local_payee_history (id,stream,sequence,entry) VALUES ($1,$2,$3,$4)',
          [saved.id, saved.stream, saved.sequence, saved.entry]);
      }
    } finally {
      await db.query('ALTER TABLE local_payee_history ENABLE TRIGGER immutable_payee_history');
    }
    await assert.rejects(funding(), /ENROLLMENT_RECHECK/);
    await assert.rejects(review(command('prepare', 5)), /INVALID_ENROLLMENT_VERSION/);
    assert.deepEqual(
      (await review()).history.map((x) => x.status),
      ['pending', 'approved', 'pending', 'approved', 'revoked'],
    );
    await assert.rejects(db.query('DELETE FROM local_payee_history'), /append only/);
    console.log(
      'Independent enrollment approval, competing updates, stale funding, revocation and immutable history passed.',
    );
  } finally {
    await store.close();
  }
}

// Independent of the dump checksum. Include unmatched audit and enrollment rows.
export async function enrollmentDigest(db) {
  const { rows } = await db.query(`
    SELECT jsonb_build_array(l.id,l.stream,l.sequence,l.entry,a.id,a.actor,a.action,
      a.entity_id,a.employee_id,a.employee_role,a.at AT TIME ZONE 'UTC')::text || coalesce(to_jsonb(a)->>'enrollment_scope','') AS entry
    FROM local_payee_history l FULL JOIN
      (SELECT * FROM audit_events WHERE entity='payee_history') a ON l.id=a.id
    ORDER BY coalesce(l.id,a.id)`);
  const digest = createHash('sha256');
  for (const row of rows) digest.update(row.entry + '\n');
  return digest.digest('hex');
}
