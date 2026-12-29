// Opt-in Docker rehearsal. Each invocation owns a fresh project, database and synthetic directory.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPair, exportSPKI, SignJWT } from 'jose';
import { createLocalClaims } from '@rez-claims/db';
import { setTimeout as delay } from 'node:timers/promises';
import { policy } from './schedule-task-fixtures.mjs';

const root = mkdtempSync(join(tmpdir(), 'claims-payment-'));
const project = 'claims-payment-' + randomUUID();
const config = join(root, 'isolated.yaml');
const compose = (...args) => execFileSync('docker', ['compose', '-p', project,
  '-f', 'compose.yaml', '-f', 'compose.managed-test.yaml', '-f', 'compose.payment-test.yaml',
  '-f', config, '--profile', 'app', ...args], { encoding: 'utf8', stdio: ['ignore','pipe','inherit'] });
const port = (service, internal) => {
  const endpoint = compose('port', service, String(internal)).trim();
  assert.match(endpoint, /^127\.0\.0\.1:\d+$/);
  return endpoint;
};
const files = ['claims_workspace','claims_sessions','claims_public_key','claims_grants','claims_payment_registry'];
const put = (name, data) => writeFileSync(join(root, name),
  typeof data === 'string' ? data : JSON.stringify(data));
const { organization, group } = policy;
const { publicKey, privateKey } = await generateKeyPair('ES256');
const sessions = [], grants = [];
for (const role of ['admin','finance','reviewer']) {
  const entry = { expectedRole: role, grantId: randomUUID(), tokenId: randomUUID(),
    sub: randomUUID(), employeeId: randomUUID(), workspaceKey: randomUUID() };
  sessions.push(entry);
  const { grantId, employeeId, sub } = entry;
  grants.push({ grantId, employeeId, sub, organization, group, role });
}
try {
  put('claims_public_key', await exportSPKI(publicKey));
  put('claims_workspace', { profiles: [policy], receipts: [] });
  put('claims_sessions', sessions);
  put('claims_grants', grants);
  put('claims_payment_registry', { organization, group, accounts: [] });
  writeFileSync(config, `services:
  postgres:
    ports: !override ["127.0.0.1::5432"]
  api:
    ports: !override ["127.0.0.1::4310"]
    restart: "no"
secrets:
${files.map(name => '  ' + name + ':\n    file: ' + JSON.stringify(join(root,name))).join('\n')}
`);
  compose('up','-d','--wait','--wait-timeout','90','postgres');
  const url = 'postgresql://claims_local:claims_local_only@' + port('postgres',5432) + '/claims_local';
  compose('build','migrate','worker','api');
  compose('up','-d','--no-build','--wait','--wait-timeout','120','worker');
  const store = createLocalClaims(url);
  const ids = [randomUUID()];
  try {
    await store.command({ action:'start', id:ids[0], trigger:'SETTLEMENT', empty:false });
    const deadline = Date.now() + 90000;
    while (true) {
      const [batch] = await store.list(undefined, ids[0]);
      assert.equal(batch.problem, null);
      if (batch.claims.length === 14 && !(await store.pending()).length) break;
      assert.ok(Date.now() < deadline, 'Managed worker did not complete the batch');
      await delay(500);
    }
    put('claims_payment_registry', { organization, group, accounts: ids });
    compose('up','-d','--no-build','--no-deps','--wait','--wait-timeout','90','api');
    const endpoint = () => 'http://' + port('api',4310) + '/api/';
    let api = endpoint();
    const call = async (role, command, expected = 200) => {
      const s = sessions.find(row => row.expectedRole === role);
      const jwt = await new SignJWT({ kind: 'employee' })
        .setProtectedHeader({ alg:'ES256', typ:'at+jwt' }).setIssuer('https://synthetic.invalid')
        .setAudience('rez-claims-demo').setSubject(s.sub).setJti(s.tokenId)
        .setIssuedAt().setExpirationTime('4m').sign(privateKey);
      const headers = { authorization:'Bearer ' + jwt, 'x-claims-workspace':role + ':' + s.workspaceKey,
        'x-synthetic-run':'1', 'content-type':'application/json' };
      const session = await fetch(api+'session',{headers});
      assert.equal(session.status,200);
      assert.equal((await session.json()).paymentIntegrations, role === 'reviewer' ? undefined : true);
      const reply = await fetch(api+'payment-integrations', {headers,
        ...(command && {method:'POST',body:JSON.stringify(command)})});
      assert.equal(reply.status,expected);
      const data = await reply.json();
      if (expected !== 200) return;
      assert.equal(data.length,2);
      assert.ok(data.every(row => row.account === ids[0] && row.organization === organization));
      return data.find(row => row.provider === 'sandbox-bank');
    };
    await call('reviewer',undefined,403);
    let row = await call('admin');
    for (const action of ['connect','test','verify','select']) {
      const command = {action,account:row.account,connection:row.id,revision:row.revision,
        profileRevision:row.profileRevision,confirmed:true,
        ...(action === 'verify' && {fundingVerified:true,payeeVerified:true,payoutVerified:true})};
      if (action === 'verify') await call('admin',command,403);
      row = await call(action === 'verify' ? 'finance' : 'admin', command);
    }
    assert.equal(row.current,true);
    compose('restart','api');
    compose('up','-d','--wait','--wait-timeout','60','--no-deps','--no-build','api');
    api = endpoint();
    assert.equal((await call('finance')).current,true);
    console.log('Managed employee payment setup, role separation and persistence passed.');
  } finally { await store.close(); }
} catch (err) {
  console.error(compose('logs','--tail','10','api','worker'));
  throw err;
} finally {
  try { compose('down','--volumes','--rmi','local'); }
  finally { rmSync(root,{recursive:true,force:true}); }
}
