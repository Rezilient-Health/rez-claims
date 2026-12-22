import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { interruptInsert } from './interrupt-insert.mjs';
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
    const response = await interruptInsert(
      db,
      table,
      () =>
        fetch(url, {
          method: 'POST',
          body: JSON.stringify(command),
          headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
        }),
      () => {
        employee = site ? null : { ...employee, workspaceKey: randomUUID() };
      },
    );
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
