import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { createServiceDesk } from '@rez-claims/db';
import { serviceFixture } from './service-clock-drill.mjs';

// Capture both halves, including unmatched rows. Keep this digest outside the dump.
export async function serviceDigest(db) {
  const { rows } = await db.query(`
 SELECT jsonb_build_array(l.id,l.employer,l.case_key,l.sequence,l.entry,a.id,a.actor,a.action,
 a.entity_id,a.employee_id,a.employee_role,a.at AT TIME ZONE 'UTC')::text AS entry
 FROM local_service_log l FULL JOIN (SELECT * FROM audit_events WHERE entity='service_case') a ON l.id=a.id
 ORDER BY coalesce(l.id,a.id)`);
  const hash = createHash('sha256');
  for (const { entry } of rows) hash.update(entry + '\n');
  return hash.digest('hex');
}

export async function prepareServiceRecovery(source) {
  const { primary, backup, policy, item } = serviceFixture();
  const original = createServiceDesk(source.url, async () => primary);
  const command = (step, base) => ({ step, base, confirmed: true, evidence: 'SYN-RESTORE' });
  let before;
  try {
    await original.apply(item, policy, command('acknowledge', 0));
    before = await original.apply(item, policy, command('transfer', 1));
  } finally {
    await original.close();
  }
  const digest = await serviceDigest(source.db);
  return async (target) => {
    assert.equal(await serviceDigest(target.db), digest);
    // Inject failures only in a transaction on a generated restore target.
    assert.match(target.name, /^claims_drill_[a-f0-9]{32}$/);
    for (const sql of [
      "UPDATE audit_events SET employee_id=gen_random_uuid() WHERE entity='service_case'",
      "UPDATE audit_events SET at=at+interval '1 second' WHERE entity='service_case'",
      'ALTER TABLE local_service_log DISABLE TRIGGER immutable_service_log',
    ]) {
      await target.db.query('BEGIN');
      try {
        await target.db.query(sql);
        if (sql.startsWith('ALTER')) {
          await target.db.query('DELETE FROM local_service_log WHERE sequence=2');
          await target.db.query(
            "DELETE FROM audit_events WHERE entity='service_case' AND action='SERVICE_transfer'",
          );
        }
        assert.notEqual(await serviceDigest(target.db), digest);
      } finally {
        await target.db.query('ROLLBACK');
      }
      assert.equal(await serviceDigest(target.db), digest);
    }
    const grant = {
      ...backup,
      employee: { ...backup.employee, workspaceKey: randomUUID(), expiresAt: Date.now() + 60000 },
    };
    const restored = createServiceDesk(target.url, async () => grant);
    try {
      const current = await restored.apply(item, policy);
      assert.deepEqual(current.history, before.history);
      assert.equal(current.clock.primary, 'Engineering');
      assert.equal(current.clock.acknowledged, false);
      assert.equal(current.clock.dueAt, before.clock.dueAt);
      await assert.rejects(restored.apply(item, policy, command('transfer', 1)), /SERVICE_CHANGED/);
      const next = await restored.apply(item, policy, command('acknowledge', 2));
      assert.equal(next.history[2].actor, backup.employee.employeeId);
      await assert.rejects(
        restored.apply(item, policy, command('acknowledge', 2)),
        /SERVICE_CHANGED/,
      );
    } finally {
      await restored.close();
    }
    console.log(
      'Restored service deadline and pending handoff. Detected employee, timestamp and paired event loss. Accepted one fresh acknowledgment.',
    );
  };
}
