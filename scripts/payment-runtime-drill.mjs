import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createLocalClaims, paymentRuntime } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';

const env = {
  CLAIMS_PAYMENT_REGISTRY: 'sandbox', CLAIMS_MANAGED_TEST: 'on',
  CLAIMS_ENV: 'local', CLAIMS_DATA_MODE: 'synthetic',
};
const scope = { organization: 'SYN-TEST', group: 'SYN-GROUP' };
assert.equal(await paymentRuntime({}, undefined, undefined, () => assert.fail()), undefined);
for (const invalid of [
  { CLAIMS_PAYMENT_REGISTRY: 'live' }, { CLAIMS_MANAGED_TEST: '' },
  { CLAIMS_ENV: 'production' }, { CLAIMS_DATA_MODE: 'live' },
  { CLAIMS_LOCAL_ROLE: 'sandbox' }, { CLAIMS_DIRECT_TEST: 'on' }, { CLAIMS_STRIPE_REHEARSAL: 'test' },
]) {
  await assert.rejects(paymentRuntime({ ...env, ...invalid }, 'unused', scope, () => assert.fail()),
    /INVALID_PAYMENT_CONFIGURATION/);
}

await browserSandbox(lab => stage(lab, 1, async ({ ids: [account], rows: [professional], store }) => {
  const config = { ...scope, accounts: [account] };
  const open = () => paymentRuntime(env, lab.url, scope, () => config);
  for (const override of [
    { group: 'SYN-OTHER' }, { organization: 'SYN-OTHER' }, { accounts: [randomUUID()] },
    { accounts: [account, account] }, { endpoint: 'unsupported' },
  ]) await assert.rejects(paymentRuntime(env, lab.url, scope, () => ({ ...config, ...override })));
  const admin = { role: 'admin', employeeId: randomUUID(), workspaceKey: randomUUID(), expiresAt: Date.now()+180000 };
  const finance = { ...admin, role: 'finance', employeeId: randomUUID(), workspaceKey: randomUUID() };
  let registry = await open();
  let local = createLocalClaims(lab.url, undefined, false, registry);
  let api = await operatorLab(local);
  const close = async () => { api.close(); await local.close(); await registry.close(); };
  const list = () => registry.access(admin, async () => true);
  async function setup(index) {
    for (const action of ['connect', 'test', 'verify', 'select']) {
      const row = (await list())[index];
      const actor = action === 'verify' ? finance : admin;
      await registry.access(actor, async () => true, {
        action, account, connection: row.id, profileRevision: row.profileRevision,
        revision: row.revision, confirmed: true,
        ...(action === 'verify' && { fundingVerified: true, payeeVerified: true, payoutVerified: true }),
      });
    }
    return (await list())[index].id;
  }
  const claims = async () => (await store.list(undefined, account))[0].claims;
  const reserve = async ({id, version}) => {
    await api.run('reviewer', { id, version, action: 'approve' });
    await api.run('finance', { id, version: version + 1, action: 'reserve' });
  };
  try {
    const facility = (await claims()).find(c => c.scenario === 'facility');
    const original = await setup(0);
    await reserve(professional);
    const alternate = await setup(1);
    const different = { ...config, group: 'SYN-OTHER' };
    await assert.rejects(paymentRuntime(env, lab.url, different, () => different), /BANK_MISMATCH/);
    await reserve(facility);
    for (const { id, version } of [professional, facility]) {
      await api.run('finance', { action: 'initiate', id, version: version + 2 });
      await assert.rejects(api.run('finance', { action: 'initiate', id, version: version + 2 }));
    }
    await close();
    registry = await open();
    local = createLocalClaims(lab.url, undefined, false, registry);
    api = await operatorLab(local);
    assert.deepEqual((await list()).map(row => row.current), [false, true]);
    const receipts = await lab.db.query('SELECT * FROM sandbox_bank_receipts ORDER BY amount');
    assert.deepEqual(receipts.rows.map(r => [r.connection, r.amount]), [[original,12500],[alternate,40000]]);
    for (const r of receipts.rows) {
      const claim = (await claims()).find(c => c.id === r.claim_id);
      assert.equal(claim.payment, 'INITIATED');
      assert.equal(claim.bankDispatch.reference, r.reference);
      await api.run('finance', {
        action: 'settle', id: claim.id, version: claim.version,
        confirmedCents: r.amount, bankReference: r.reference,
      });
    }
    assert.equal(await registry.resolve(account, alternate, 'payout').availableCents(), 447500);
    const { rows: [returned] } = await lab.db.query(
      'INSERT INTO sandbox_bank_returns(claim_id) VALUES ($1) RETURNING reference', [professional.id],
    );
    const claim = (await claims()).find(c => c.id === professional.id);
    const reversal = { action: 'return_payment', id: claim.id, version: claim.version, reference: returned.reference };
    await local.operate(reversal, finance);
    await local.operate(reversal, finance);
    assert.equal(await registry.resolve(account, original, 'payout').availableCents(), 460000);
    assert.equal((await claims()).find(c => c.id === claim.id).events.filter(e => e.action === 'PAYMENT_RETURNED').length, 1);
    await assert.rejects(lab.db.query('DELETE FROM sandbox_bank_receipts'), /immutable/);
    console.log('Managed sandbox gates, scope binding, two providers, lost reply, restart, settlement and return passed.');
  } finally { await close(); }
}, 'INITIATION'));
