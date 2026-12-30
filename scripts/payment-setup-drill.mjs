import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createLocalClaims, paymentSetup } from '@rez-claims/db';
import { mockBank } from '@rez-claims/integrations';
import { browserSandbox } from './lab-db.mjs';
import { operatorLab } from './operator-lab.mjs';
import { stage } from './contention.mjs';

await browserSandbox(lab => stage(lab, 2, async ({ rows, ids }) => {
  const bank = await mockBank();
  let healthy = true;
  function definition(account, organization) {
    const id = randomUUID();
    return {
      profile: {
        id, account, organization, environment: 'sandbox', provider: 'sandbox-bank',
        destination: '•••• 0101', credentialRef: randomUUID(), endpointRef: randomUUID(),
      },
      bank: {
        id, account, adapter: bank.client, enabled: () => healthy,
        capabilities: ['funding', 'claimPayouts', 'lookup', 'settlement', 'returns'],
      },
    };
  }
  const profile = definition(ids[0], 'SYN-TEST');
  const hidden = definition(ids[1], 'SYN-OTHER');
  let calls = 0, output = { first: 'availability', finding: 'unconfirmed' };
  const assistant = { async complete({evidence}) {
    calls++;
    assert.deepEqual(evidence, { viewer: 'admin', owner: 'admin', status: 'failed', step: 'test',
      available: true, conflict: false, missing: [], recentTests:['failed'], action: 'test' });
    return JSON.stringify(output);
  } };
  const open = () => paymentSetup(lab.url, [profile, hidden], (_, organization) => organization === 'SYN-TEST', assistant);
  let setup = open();
  let store = createLocalClaims(lab.url, undefined, false, setup);
  let api = await operatorLab(store);
  const close = async () => {
    api.close();
    await store.close();
    await setup.close();
  };
  try {
    const call = async (person, body, expected = 200, diagnostic = false) => {
      const { jwt } = person;
      const session = await (await api.request(jwt, undefined, 'session')).json();
      const res = await fetch(api.endpoint + 'payment-integrations' + (diagnostic ? '/diagnostic' : ''), {
        method: body ? 'POST' : 'GET',
        headers: {
          authorization: 'Bearer ' + jwt,
          'x-claims-workspace': session.role + ':' + session.workspaceKey,
          'x-synthetic-run': '1', 'content-type': 'application/json',
        },
        ...(body && { body: JSON.stringify(body) }),
      });
      const data = await res.json();
      assert.equal(res.status, expected, JSON.stringify(data));
      if (expected !== 200) return;
      if (diagnostic) return data;
      assert.equal(data.length, 1);
      assert.equal(data[0].organization, 'SYN-TEST');
      for (const value of [profile.profile.credentialRef, profile.profile.endpointRef, hidden.profile.id])
        assert.ok(!JSON.stringify(data).includes(value));
      return data[0];
    };
    let admin = await api.issue('admin');
    const finance = await api.issue('finance');
    const duplicate = await api.issue('finance', {}, admin.employeeId);
    await call(await api.issue('reviewer'), undefined, 403);
    let row = await call(admin);
    const command = action => ({
      action, account: row.account, connection: row.id, revision: row.revision,
      profileRevision: row.profileRevision, confirmed: true,
      ...(action === 'verify' && { fundingVerified: true, payeeVerified: true, payoutVerified: true }),
    });
    const connect = command('connect');
    await call(admin, { ...connect, confirmed: false }, 400);
    await call(admin, { ...connect, account: ids[1], connection: hidden.profile.id }, 403);
    await call(finance, connect, 403);
    let checks = 0;
    await assert.rejects(setup.access({
      role: 'admin', workspaceKey: randomUUID(), employeeId: admin.employeeId, expiresAt: Date.now()+60000,
    }, async () => ++checks === 1, connect), /SERVICE_DENIED/);
    assert.equal((await call(admin)).revision, 0);
    assert.equal((await lab.db.query('SELECT * FROM sandbox_payment_bindings')).rowCount, 0);
    row = await call(admin, connect);
    await call(admin, connect, 409);
    healthy = false;
    row = await call(admin, command('test'));
    assert.equal(row.status, 'failed');
    await call(finance, command('verify'), 409);
    const question = { account:row.account, connection:row.id, revision:row.revision,
      profileRevision:row.profileRevision };
    await call(admin, question, 409, true);
    healthy = true;
    await call(finance, question, 403, true);
    await call(admin, { ...question, confirmed:true }, 400, true);
    await call(admin, { ...question, connection:hidden.profile.id }, 409, true);
    assert.equal(calls, 0);
    assert.deepEqual(await call(admin, question, 200, true), output);
    output = { ...output, action:'select' };
    await call(admin, question, 409, true);
    assert.equal((await call(admin)).revision, question.revision);
    assert.equal(calls, 2);
    row = await call(admin, command('test'));
    await call(admin, question, 409, true);
    assert.equal(calls, 2);
    const diagnosticAudit = await lab.db.query(
      "SELECT action FROM audit_events WHERE entity_id=$1 AND employee_id=$2 AND action LIKE 'PAYMENT_DIAGNOSTIC_%'",
      [row.id, admin.employeeId]);
    assert.deepEqual(diagnosticAudit.rows, [{action:'PAYMENT_DIAGNOSTIC_AVAILABILITY_REVISION_' + question.revision}]);
    assert.equal((await call(duplicate)).independent, false);
    await call(duplicate, command('verify'), 403);
    await call(admin, command('verify'), 403);
    await call(finance, { ...command('verify'), payeeVerified: false }, 400);
    row = await call(finance, command('verify'));
    await call(await api.issue('admin', {}, finance.employeeId), command('select'), 403);
    row = await call(admin, command('select'));
    assert.equal(row.current, true);
    const { id, version } = rows[0];
    await api.run('reviewer', { action: 'approve', id, version });
    // A registry refresh that loses this payer must preserve the approval
    // and never substitute the other organization's funding account.
    const incomplete = paymentSetup(lab.url, [hidden], () => true);
    const isolated = createLocalClaims(lab.url, undefined, false, incomplete);
    const restricted = await operatorLab(isolated);
    try {
      const read = async () => (await isolated.list(undefined, ids[0]))[0].claims.find(c => c.id === id);
      const before = await read();
      assert.equal(before.setupOwner, 'Integration');
      assert.equal(before.payment, 'NONE');
      await assert.rejects(restricted.run('finance', { action: 'reserve', id, version: version + 1 }), /command_conflict/);
      assert.deepEqual(await read(), before);
      assert.equal(bank.submissions(), 0);
    } finally {
      restricted.close();
      await isolated.close();
      await incomplete.close();
    }
    assert.equal((await store.list(undefined, ids[0]))[0].claims.find(c => c.id === id).setupOwner, undefined);
    await api.run('finance', { action: 'reserve', id, version: version + 1 });
    row = await call(admin, command('disable'));
    assert.equal(row.current, false);
    const send = { action: 'initiate', id, version: version + 2 };
    await assert.rejects(api.run('finance', send), /command_conflict/);
    assert.equal(bank.submissions(), 0);
    await close();
    setup = open();
    store = createLocalClaims(lab.url, undefined, false, setup);
    api = await operatorLab(store);
    admin = await api.issue('admin');
    assert.deepEqual(await call(admin), row);
    row = await call(admin, command('reconnect'));
    await assert.rejects(api.run('finance', send), /command_conflict/);
    row = await call(admin, command('test'));
    row = await call(await api.issue('finance'), command('verify'));
    await api.run('finance', send);
    assert.equal(bank.submissions(), 1);
    const records = await lab.db.query(`
      SELECT s.command FROM sandbox_payment_steps s JOIN audit_events a
      ON s.audit=a.id AND s.employee=a.employee_id AND s.role=a.employee_role
      WHERE a.entity_id=s.connection ORDER BY s.revision`);
    assert.deepEqual(records.rows.map(r => r.command), [
      'connect','test','test','verify','select','disable','reconnect','test','verify',
    ]);
    await assert.rejects(lab.db.query('DELETE FROM sandbox_payment_steps'), /immutable/);
    profile.profile.endpointRef = randomUUID();
    const drift = open();
    try {
      await assert.rejects(drift.access({
        role: 'admin', workspaceKey: randomUUID(), employeeId: admin.employeeId, expiresAt: Date.now()+60000,
      }, async () => true), /BANK_MISMATCH/);
    } finally { await drift.close(); }
    console.log('Payment setup permissions, scope, failure, independent verification, disable, restart, recovery, drift and audit passed.');
  } finally {
    await close();
    bank.close();
  }
}));
