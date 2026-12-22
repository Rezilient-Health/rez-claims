import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { createApiServer } from '@rez-claims/api';

// Hold the insert in PostgreSQL until the employee loses the original workspace.
// A 401 alone is insufficient if the record and audit entry still commit.
export async function verifyMixedAccess(db, receipts, command, role) {
  let employee = {
    role,
    employeeId: randomUUID(),
    workspaceKey: randomUUID(),
    expiresAt: Date.now() + 60000,
  };
  const site = command.action === 'confirm_site';
  const table = site
    ? 'local_service_sites'
    : command.action === 'record_reply'
      ? 'local_mixed_replies'
      : 'local_mixed_requests';
  const counts = async () =>
    (
      await db.query(
        `SELECT (SELECT count(*) FROM ${table}) AS records, (SELECT count(*) FROM audit_events) AS events`,
      )
    ).rows[0];
  const before = await counts();
  const server = createApiServer(undefined, receipts, undefined, async () => employee);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url =
      'http://127.0.0.1:' +
      server.address().port +
      (site ? '/api/service-site' : '/api/mixed-queue');
    let pending;
    await db.query('BEGIN');
    try {
      await db.query(`LOCK TABLE ${table} IN SHARE MODE`);
      pending = fetch(url, {
        method: 'POST',
        body: JSON.stringify(command),
        headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
      });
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
      employee = site ? null : { ...employee, workspaceKey: randomUUID() };
    } finally {
      await db.query('ROLLBACK');
    }
    const response = await pending;
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'unauthorized' });
    assert.deepEqual(
      await counts(),
      before,
      table + ' must roll back together with the audit event',
    );
  } finally {
    server.close();
    server.closeAllConnections();
    await once(server, 'close');
  }
}
