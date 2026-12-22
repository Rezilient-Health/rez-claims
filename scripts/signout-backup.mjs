import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createScheduleTasks } from '@rez-claims/db';
import { library } from './schedule-task-fixtures.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');

async function records({ db }) {
  const result = await db.query(`
    SELECT session_digest, employee_id, employee_role,
           (signed_out_at AT TIME ZONE 'UTC')::text AS signed_out
    FROM local_employee_signouts ORDER BY session_digest`);
  assert.ok(result.rowCount > 0, 'Missing sign-out history');
  return result.rows;
}

// Only the fingerprint goes into the handoff. Exercise the same persistent
// revocation lookup used by the managed verifier after each restart.
export async function verifySignouts(lab, expected) {
  const rows = await records(lab);
  assert.equal(digest(JSON.stringify(rows)), expected);
  const tasks = createScheduleTasks(lab.url, library);
  try {
    for (const row of rows) assert.equal(await tasks.sessions.revoked(row.session_digest), true);
    assert.equal(await tasks.sessions.revoked(digest(randomUUID())), false);
  } finally {
    await tasks.close();
  }
}

export async function stageSignouts(lab) {
  assert.match(lab.name, /^claims_drill_[a-f0-9]{32}$/);
  const tasks = createScheduleTasks(lab.url, library);
  try {
    for (const role of ['reviewer', 'finance']) {
      const id = digest(randomUUID());
      assert.equal(await tasks.sessions.revoked(id), false);
      await tasks.sessions.end(id, { employeeId: randomUUID(), role });
    }
  } finally {
    await tasks.close();
  }
  const fingerprint = digest(JSON.stringify(await records(lab)));
  await verifySignouts(lab, fingerprint);
  return fingerprint;
}
