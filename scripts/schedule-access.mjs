import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApiServer } from '@rez-claims/api';
import { commandWorkspace } from '@rez-claims/contracts';
import { interruptInsert } from './interrupt-insert.mjs';

// Block the actual write, then change authority after request validation.
// The same employee may be needed for the subsequent successful inspection.
export function scheduleInterruption(db, workspace, verify, grants) {
  return async (authorization, command, table, logout = false) => {
    const actor = await verify(authorization);
    const grant = grants.find((g) => g.employeeId === actor.employeeId);
    const group = grant.group;
    const state = async () =>
      (
        await db.query(`
      SELECT (SELECT count(*) FROM local_schedule_policies) AS policies,
        (SELECT count(*) FROM local_schedule_tasks) AS tasks,
        (SELECT count(*) FROM local_schedule_steps) AS steps,
        (SELECT count(*) FROM local_schedule_reviews) AS findings,
        (SELECT count(*) FROM local_coding_events) AS replies,
        (SELECT count(*) FROM audit_events WHERE entity IN ('schedule_task','schedule_policy')) AS audits
    `)
      ).rows[0];
    const before = await state();
    const api = createApiServer(
      undefined,
      undefined,
      undefined,
      verify,
      undefined,
      undefined,
      undefined,
      () => workspace,
    );
    api.listen(0, '127.0.0.1');
    await once(api, 'listening');
    try {
      const response = await interruptInsert(
        db,
        table,
        () =>
          fetch('http://127.0.0.1:' + api.address().port + '/api/schedule-inbox', {
            method: 'POST',
            headers: {
              authorization,
              'content-type': 'application/json',
              'x-synthetic-run': '1',
              'x-claims-workspace': commandWorkspace(actor.role, actor.workspaceKey),
            },
            body: JSON.stringify(command),
          }),
        async () => {
          if (logout) await verify.signOut(actor);
          else grant.group = 'OTHER';
          assert.equal(await verify(authorization), null);
        },
      );
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { error: 'unauthorized' });
      assert.deepEqual(await state(), before, command.action + ' must roll back with its audit');
    } finally {
      grant.group = group;
      api.close();
      api.closeAllConnections();
      await once(api, 'close');
    }
  };
}
