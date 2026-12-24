import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Client } from 'pg';
import { createEnrollmentHistory } from '@rez-claims/db';

test('invalid restored enrollment decisions are isolated from live Finance command errors', async (t) => {
  const url = process.env.DATABASE_URL!;
  const target = new URL(url);
  assert.equal(target.pathname, '/claims_integration_test');
  assert.ok(['localhost', '127.0.0.1', 'postgres'].includes(target.hostname));
  assert.equal(target.search, '');
  const client = new Client({ connectionString: url });
  await client.connect();
  const employee = {
    employeeId: randomUUID(), workspaceKey: randomUUID(), expiresAt: Date.now() + 60000,
    role: 'finance' as const,
  };
  const scope = {
    organization: 'SYN-ORG', group: 'SYN-A', location: 'SYN-SITE', contract: 'SYN-C',
    plan: 'SYN-PLAN', revision: 'SYN-R1', enabled: true,
  };
  const dates = { start: '2026-01-01', end: '2026-12-31' };
  const row = {
    ...dates, form: '837P', payee: 'SYN-P', billingNpi: '0000000006', tin: '123456789',
    status: 'approved', approvalRevision: scope.revision, mapping: '',
  };
  const store = createEnrollmentHistory(url, async () => ({ employee, directory: { scope, rows: [row] } }));
  t.after(async () => {
    await store.close();
    await client.end();
  });
  const proof = { confirmed: true, evidence: 'SYN-DOC', revision: 'SYN-V1' };
  const approval = { ...proof, step: 'approve', base: 1 };
  for (const fault of ['same approver', 'stale base', 'missing confirmation', 'bad digest', 'bad context']) {
    const mapping = 'SYN-' + randomUUID().toUpperCase();
    row.mapping = mapping;
    await store.review(mapping, { ...proof, ...dates, step: 'prepare', base: 0 });
    await assert.rejects(store.review(mapping, approval), /INDEPENDENT_APPROVAL_REQUIRED/);
    const stream = ['SYN-ORG', 'SYN-A', 'SYN-C', 'SYN-PLAN', 'SYN-SITE', mapping].join('/');
    const { entry } = (await client.query('SELECT entry FROM local_payee_history WHERE stream=$1', [stream])).rows[0];
    const id = randomUUID();
    const reviewer = fault === 'same approver' ? employee.employeeId : randomUUID();
    entry.command = { ...approval, base: fault === 'stale base' ? 0 : 1, confirmed: fault !== 'missing confirmation' };
    entry.record.status = 'approved';
    entry.record.decision = { ...proof, reviewer, role: 'finance' };
    if (fault === 'bad digest') entry.fingerprint = 'invalid';
    if (fault === 'bad context') entry.context = { task: 'invalid' };
    await client.query(
      `WITH added AS (
        INSERT INTO audit_events(id,actor,action,entity,entity_id,employee_id,employee_role)
        VALUES ($1,'Finance','ENROLLMENT_approve','payee_history',$1,$2,'finance') RETURNING id
      )
      INSERT INTO local_payee_history(id,stream,sequence,entry)
      SELECT id,$3,2,$4 FROM added`,
      [id, reviewer, stream, entry],
    );
    await assert.rejects(store.review(mapping), /INVALID_ENROLLMENT_HISTORY/, fault);
    await assert.rejects(store.review(mapping, approval), /INVALID_ENROLLMENT_HISTORY/, fault);
  }
});
