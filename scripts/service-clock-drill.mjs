import { createServiceDesk } from '@rez-claims/db';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
export function serviceFixture() {
  const employer = 'SYN-OPS';
  const revision = 1;
  const scope = { employer, revision };
  const at = (m) => new Date(Date.now() + m * 60000).toISOString();
  const policy = {
    ...scope,
    calendar: 'SYN-LAB',
    shifts: [[at(-120), at(240)]],
    targetMinutes: 30,
    remindBefore: 5,
    pauseExternal: true,
    owners: Object.fromEntries(
      [
        'Reviewer',
        'Benefits',
        'Pricing',
        'Operations',
        'Engineering',
        'Finance',
        'Failed file',
        'Payment discrepancy',
        'External follow-up',
      ].map((q) => [q, { primary: 'Operations', backup: 'Engineering' }]),
    ),
  };
  const item = { ...scope, key: 'SYN-FILE', queue: 'Failed file', opened: at(-35) };
  const account = (team) => ({
    team,
    employer,
    employee: {
      role: 'admin',
      employeeId: randomUUID(),
      workspaceKey: randomUUID(),
      expiresAt: Date.now() + 60000,
    },
  });
  const primary = account('Operations'),
    backup = account('Engineering');
  return { primary, backup, policy, item };
}
export async function checkServiceDesk({ db, url }) {
  const { primary, backup, policy, item } = serviceFixture();
  let access = primary;
  const desk = createServiceDesk(url, async () => access);
  const apply = (step, base) =>
    desk.apply(item, policy, { step, base, confirmed: true, evidence: 'SYN-TEST' });
  try {
    assert.equal((await desk.apply(item, policy)).clock.notify, 'Engineering');
    const pair = await Promise.allSettled([apply('acknowledge', 0), apply('acknowledge', 0)]);
    assert.equal(pair.filter((x) => x.status === 'fulfilled').length, 1);
    assert.match(pair.find((x) => x.status === 'rejected').reason.message, /SERVICE_CHANGED/);
    await assert.rejects(desk.apply(item, { ...policy, targetMinutes: 90 }), /SERVICE_CHANGED/);
    await assert.rejects(desk.apply({ ...item, opened: new Date(Date.parse(item.opened) + 1000).toISOString() }, policy), /SERVICE_CHANGED/);
    await apply('wait', 1);
    await apply('transfer', 2);
    await assert.rejects(apply('resume', 3), /INVALID_SERVICE_HISTORY/);
    for (access of [
      null,
      { ...backup, employer: 'SYN-B' },
      { ...backup, employee: { ...backup.employee, role: 'observer' } },
      { ...backup, employee: { ...backup.employee, expiresAt: 1 } },
    ])
      await assert.rejects(apply('acknowledge', 3), /SERVICE_DENIED/);
    access = backup;
    await assert.rejects(apply('transfer', 3), /HANDOFF_PENDING/);
    const pending = await desk.apply(item, policy);
    assert.equal(pending.history.length, 3);
    assert.equal(pending.clock.waiting, true);
    assert.equal(pending.clock.notify, 'Operations');
    await apply('acknowledge', 3);
    await assert.rejects(apply('close', 4), /INVALID_CLOSURE/);
    await apply('resume', 4);
    await apply('close', 5);
    await assert.rejects(apply('transfer', 6), /INVALID_SERVICE_HISTORY/);
    const after = await desk.apply(item, policy);
    const board = await desk.inspect([item], policy, backup);
    assert.deepEqual(board.get(item.key),after);
    await assert.rejects(desk.inspect([{...item,employer:'SYN-B'}],policy,backup),/SERVICE_DENIED/);
    let checks=0;
    const revoked=createServiceDesk(url,async()=>++checks===1?backup:null);
    try {
      await assert.rejects(revoked.inspect([item],policy,backup),/SERVICE_DENIED/);
      assert.equal(checks,2);
    } finally { await revoked.close(); }
    assert.equal(after.clock.status, 'Closed');
    assert.equal(after.history.length, 6);
    assert.deepEqual(
      after.history.map((e) => e.actor),
      [primary, primary, primary, backup, backup, backup].map((a) => a.employee.employeeId),
    );
    await assert.rejects(
      db.query("DELETE FROM local_service_log WHERE employer='SYN-OPS'"),
      /append only/,
    );
    console.log(
      'Service desk · concurrent acknowledgment, transfer, revocation, audit and closure passed',
    );
  } finally {
    await desk.close();
  }
}
