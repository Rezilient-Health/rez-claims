import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile, lstat, cp, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { createLocalClaims } from '@rez-claims/db';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { stage } from './contention.mjs';
import { archiveDatabase, sandbox, stageTransfer } from './recovery-lab.mjs';
import { employerDigest, verifyEmployerDigest } from './employer-backup.mjs';

const digest = (data) => createHash('sha256').update(data).digest('hex');
const storage = '.local/recovery';
const evidence = '.local/recovery-manifests';
const exclusive = { flag: 'wx', mode: 0o600, flush: true };
async function directory(path) {
  if (!(await lstat(path)).isDirectory()) throw Error('Invalid directory');
}
async function inventory(root) {
  await directory(root);
  const files = [];
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    if (!entry.isFile()) throw Error('Unexpected archive entry');
    const path = join(entry.parentPath, entry.name);
    const data = await readFile(path);
    files.push([relative(root, path), data.length, digest(data)]);
  }
  return files.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

async function prepare() {
  const id = randomUUID();
  for (const path of ['.local', storage, evidence]) {
    await mkdir(path, { recursive: true, mode: 0o700 });
    await directory(path);
  }
  const folder = join(storage, id);
  await mkdir(folder, { mode: 0o700 });
  try {
    const manifest = await sandbox(async (source) => {
      const batch = await stage(source, 1, async ({ store, rows, ids }) => {
        await stageTransfer(store, rows[0].personId);
        return ids[0];
      });
      const members = await employerDigest(source.db);
      const files = await inventory(source.root);
      assert.equal(files.filter(([path]) => path.includes('/archive/')).length, 14);
      const dump = archiveDatabase('pg_dump', source.name, ['-Fc', '--no-owner', '--no-acl']);
      await writeFile(join(folder, 'claims.dump'), dump, exclusive);
      const exchange = join(folder, 'exchange');
      await cp(source.root, exchange, { recursive: true });
      assert.deepEqual(await inventory(exchange), files);
      return { version: 1, id, batch, members, files, dump: digest(dump) };
    });
    const bytes = JSON.stringify(manifest) + '\n';
    const fingerprint = digest(bytes);
    // Publish the separate manifest only after the source database has closed.
    await writeFile(join(evidence, fingerprint + '.json'), bytes, exclusive);
    console.log('Synthetic handoff prepared. Retain this verification command separately.');
    console.log('npm run recovery:verify -- ' + fingerprint);
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
}
async function verify(fingerprint) {
  assert.match(fingerprint, /^[a-f0-9]{64}$/);
  await directory('.local');
  await directory(evidence);
  await directory(storage);
  const path = join(evidence, fingerprint + '.json');
  assert.ok((await lstat(path)).isFile());
  const bytes = await readFile(path);
  assert.equal(digest(bytes), fingerprint);
  const manifest = JSON.parse(bytes);
  assert.equal(manifest.version, 1);
  assert.match(manifest.id, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
  const folder = join(storage, manifest.id);
  await directory(folder);
  const exchange = join(folder, 'exchange');
  const dumpPath = join(folder, 'claims.dump');
  assert.ok((await lstat(dumpPath)).isFile());
  const dump = await readFile(dumpPath);
  assert.equal(digest(dump), manifest.dump);
  assert.deepEqual(await inventory(exchange), manifest.files);
  await sandbox(
    async (target) => {
      // Recheck the isolated copy before restoring anything. Never start work on
      // the retained files or use an existing application database.
      await cp(exchange, target.root, { recursive: true });
      assert.deepEqual(await inventory(target.root), manifest.files);
      archiveDatabase(
        'pg_restore',
        target.name,
        ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'],
        dump,
      );
      await verifyEmployerDigest(target.db, manifest.members);
      const store = createLocalClaims(target.url);
      try {
        const { history } = await store.employers();
        assert.equal(history.length, 6);
        const [run] = await store.list(undefined, manifest.batch, true);
        assert.equal(run.claims.length, 14);
        assert.equal(
          run.claims.find((c) => c.scenario === 'professional').coverageLabel,
          'SYN-G2026',
        );
        const worker = await localRuns(target.url, target.root);
        await worker.close();
        assert.deepEqual(await inventory(target.root), manifest.files);
      } finally {
        await store.close();
      }
    },
    { migrate: false },
  );
  console.log(
    'Verified synthetic restore · 14 submissions · 6 employer revisions · archive and membership matched.',
  );
}

try {
  const [action, fingerprint, ...extra] = process.argv.slice(2);
  if (action === 'prepare' && fingerprint === undefined) await prepare();
  else if (action === 'verify' && fingerprint && !extra.length) await verify(fingerprint);
  else throw Error('Invalid arguments');
} catch {
  console.error(
    'Recovery check failed. Preserve the original backup and verify the retained fingerprint, archive and local PostgreSQL service.',
  );
  process.exitCode = 1;
}
