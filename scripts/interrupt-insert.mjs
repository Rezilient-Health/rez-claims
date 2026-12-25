import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

// Run only against the isolated drill database. Wait for the insert itself,
// so revocation occurs after the server has already dispatched the write.
export async function interruptInsert(db, table, submit, interrupt) {
  assert.ok(
    [
      'local_schedule_policies',
      'local_schedule_steps',
      'local_schedule_reviews',
      'local_coding_events',
      'local_service_log',
      'local_service_sites',
      'local_mixed_requests',
      'local_mixed_replies',
      'local_references',
      'local_investigation_steps',
      'local_review_actions',
      'local_review_confirmations',
      'local_events',
      'local_plan_events',
      'local_plan_rechecks',
    ].includes(table),
  );
  let pending;
  await db.query('BEGIN');
  try {
    await db.query(`LOCK TABLE ${table} IN SHARE MODE`);
    pending = submit();
    let blocked = false;
    for (let i = 0; i < 120; i++) {
      const wait = await db.query(
        `SELECT 1 FROM pg_locks WHERE relation=$1::regclass
          AND database=(SELECT oid FROM pg_database WHERE datname=current_database())
          AND mode='RowExclusiveLock' AND NOT granted`,
        [table],
      );
      if (wait.rowCount) {
        blocked = true;
        break;
      }
      await delay(20);
    }
    assert.ok(blocked, 'Expected pending insert into ' + table);
    await interrupt();
  } finally {
    await db.query('ROLLBACK');
  }
  return pending;
}
