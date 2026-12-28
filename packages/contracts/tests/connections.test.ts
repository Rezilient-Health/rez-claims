import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Settings, defaults, template, flows, Connections } from '@rez-claims/contracts';

test('existing settings keep their original directories and acquire the other synthetic profiles', () => {
  const { connections, ...base } = defaults;
  const migrated = Settings.parse({
    ...base,
    inbound: 'rez-claims-demo/custom/inbound/',
    outbound: connections.outbound.path,
    archive: connections.archive.path,
  });
  assert.equal(migrated.connections.inbound.path, 'rez-claims-demo/custom/inbound/');
  assert.deepEqual(Object.keys(migrated.connections).sort(), Object.keys(flows).sort());
  assert.equal(migrated.connections.payout.transport, 'Bank API');
});
test('only valid offline connection profiles and disjoint paths can be saved', () => {
  const patch = (p: object) =>
    Settings.safeParse({
      ...defaults,
      connections: { ...defaults.connections, inbound: { ...defaults.connections.inbound, ...p } },
    }).success;
  assert.ok(patch(template('inbound', 'SFTP')));
  assert.ok(patch(template('inbound', 'HTTPS')));
  for (const p of [
    { authentication: 'password' },
    { endpoint: 'host.example.com' },
    { endpoint: 'user:password@host.invalid' },
    { credential: 'secret' },
    { password: 'abc' },
    { port: 0 },
    { transport: 'Bank API' },
    { path: 'rez-claims-demo/../' },
    { path: defaults.connections.outbound.path + 'other/' },
    { path: 'rez-claims-demo/exchange/' },
    { path: 'live/inbound/' },
  ])
    assert.equal(patch(p), false);
  assert.equal(
    Settings.safeParse({
      ...defaults,
      connections: {
        ...defaults.connections,
        payout: { ...defaults.connections.payout, authentication: 'Signed webhook' },
      },
    }).success,
    false,
  );
});

test('equal and nested prefixes identify both routes on a shared endpoint', () => {
  const { archive, inbound } = defaults.connections;
  for (const path of [archive.path, archive.path + 'inbox/', 'rez-claims-demo/shared/']) {
    const archivePath = path.endsWith('/shared/') ? path + 'private/' : archive.path;
    const profiles = {
      ...defaults.connections,
      archive: { ...archive, path: archivePath },
      inbound: { ...inbound, path },
    };
    const result = Connections.safeParse(profiles);
    assert.ok(!result.success);
    assert.deepEqual(result.error.issues.map(issue => issue.path), [['inbound', 'path'], ['archive', 'path']]);
    assert.ok(result.error.issues[0]!.message.includes(flows.archive));
    assert.ok(result.error.issues[1]!.message.includes(flows.inbound));
    assert.ok(Connections.safeParse({
      ...profiles, inbound: { ...profiles.inbound, endpoint: 'separate.invalid' },
    }).success);
  }
});
