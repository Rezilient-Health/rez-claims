import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm, rename, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const root = await mkdtemp(join(tmpdir(), 'claims-handoff-'));
const tool = resolve('scripts/recovery-handoff.mjs');
const run = (...args) => {
  const result = spawnSync(process.execPath, [tool, ...args], {
    encoding: 'utf8',
    cwd: root,
    env: { ...process.env, COMPOSE_FILE: resolve('compose.yaml') },
  });
  assert.ifError(result.error);
  return result;
};
try {
  const prepare = run('prepare');
  assert.equal(prepare.status, 0, prepare.stderr);
  const key = prepare.stdout.match(/-- ([a-f0-9]{64})/)[1];
  const status = () =>
    JSON.parse(readFileSync(join(root, '.local', 'recovery-status', 'latest.json'), 'utf8'));
  const verify = () => {
    const verified = run('verify', key);
    assert.equal(verified.status, 0, verified.stderr);
    assert.deepEqual(status(), { state: 'verified', version: 3, checkedAt: status().checkedAt });
    assert.match(verified.stdout, /12 mixed claims verified across pages/);
    assert.match(verified.stdout, /14 submissions · 6 employer revisions/);
    assert.match(verified.stdout, /one resumed 835 verified across worker restart/);
  };
  const blocked = (hash = key) => {
    const failed = run('verify', hash);
    assert.equal(failed.status, 1);
    assert.deepEqual(status(), { state: 'failed', checkedAt: status().checkedAt });
    assert.match(failed.stderr, /Recovery check failed/);
    assert.doesNotMatch(failed.stdout + failed.stderr, /SYN-|postgresql:|claims_drill_/);
  };
  verify();
  const manifest = join(root, '.local', 'recovery-manifests', key + '.json');
  const record = JSON.parse(await readFile(manifest, 'utf8'));
  assert.match(record.family, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(record), /Avery|Riley|SYN-M|SYN-SUB/);
  const folder = join(root, '.local', 'recovery', record.id);
  const archive = join(folder, 'exchange');
  const sample = join(archive, record.files.find(([name]) => name.includes('/archive/'))[0]);
  // A well-formed manifest can still describe the wrong register or pending file.
  for (const field of ['register', 'content', 'document', 'family', 'version']) {
    const mismatch = structuredClone(record);
    if (field === 'version') mismatch.version = 2;
    else if (field === 'family') mismatch.family = '0'.repeat(64);
    else mismatch.settlement[field] = field === 'document' ? crypto.randomUUID() : '0'.repeat(64);
    const bytes = JSON.stringify(mismatch);
    const hash = createHash('sha256').update(bytes).digest('hex');
    await writeFile(join(root, '.local', 'recovery-manifests', hash + '.json'), bytes, {
      flag: 'wx',
    });
    blocked(hash);
  }
  blocked('0'.repeat(64));
  blocked('../invalid');
  for (const path of [manifest, join(folder, 'claims.dump'), sample]) {
    const original = await readFile(path);
    const changed = Buffer.from(original);
    changed[changed.length - 1] ^= 1;
    await writeFile(path, changed);
    blocked();
    await writeFile(path, original);
  }
  const extra = join(archive, 'unexpected');
  await writeFile(extra, 'test', { flag: 'wx' });
  blocked();
  await rm(extra);
  const saved = join(root, 'outside');
  await rename(sample, saved);
  blocked();
  await symlink(saved, sample);
  blocked();
  await rm(sample);
  await rename(saved, sample);
  verify();
  console.log(
    'Fresh process verified twice. Wrong family digest, payment register, remittance content or ID, invalid fingerprint, changed manifest, dump and archive, extra file, missing file and symbolic link blocked.',
  );
} finally {
  await rm(root, { recursive: true, force: true });
}
