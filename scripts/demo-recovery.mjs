import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPreview, replayPreview } from '@rez-claims/api';
import { readSaved, verifyDemoHistory } from './demo-history.mjs';

const hash = (data) => createHash('sha256').update(data).digest('hex');
const valid = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const folder = '.local/demo-backups';

export async function backupDemo(fingerprint, directory = folder, read = readSaved, active) {
  if (!valid(fingerprint)) throw Error('Invalid journal fingerprint');
  const bytes = await read();
  let first = true;
  const verified = await verifyDemoHistory(
    fingerprint,
    () => {
      if (!first) return read();
      first = false;
      return bytes;
    },
    active,
  );
  if (!verified.verified) throw Error('Unverified journal');
  const history = bytes.toString('utf8');
  const queueDigest = hash(JSON.stringify(replayPreview(history)));
  const snapshot = JSON.stringify({ version: 1, history, queueDigest });
  const digest = hash(snapshot);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if (!(await lstat(directory)).isDirectory()) throw Error('Invalid backup directory');
  const path = join(directory, digest + '.json');
  await writeFile(path, snapshot, { mode: 0o600, flag: 'wx', flush: true });
  if (hash(await readFile(path)) !== digest) throw Error('Backup verification failed');
  return digest;
}

// Never accept a restore destination. Only the disposable copy can receive commands.
export async function rehearseDemo(digest, directory = folder, exercise) {
  if (!valid(digest)) throw Error('Invalid snapshot fingerprint');
  const path = join(directory, digest + '.json');
  if (!(await lstat(directory)).isDirectory() || !(await lstat(path)).isFile())
    throw Error('Invalid snapshot');
  const bytes = await readFile(path);
  if (hash(bytes) !== digest) throw Error('Changed snapshot');
  const { version, history, queueDigest } = JSON.parse(bytes);
  if (version !== 1 || typeof history !== 'string' || !valid(queueDigest))
    throw Error('Invalid snapshot');
  const root = await mkdtemp(join(tmpdir(), 'claims-demo-recovery-'));
  try {
    const file = join(root, 'review-history.json');
    await writeFile(file, history, { flag: 'wx', mode: 0o600 });
    const demo = createPreview(root);
    const before = demo.list();
    if (hash(JSON.stringify(before)) !== queueDigest) throw Error('Preview changed');
    const replayed = await verifyDemoHistory(hash(history), () => readFile(file), demo.list);
    if (!replayed.verified) throw Error('Journal verification failed');
    let staleRejected = 0;
    for (const claim of before) {
      const last = claim.history.at(-1);
      if (!last) continue;
      const { id, revision, action, assisted, replyDelivery } = last;
      if (demo.update({ id, revision, action, assisted, replyDelivery }))
        throw Error('Stale decision accepted');
      staleRejected++;
    }
    if (
      hash(await readFile(file)) !== hash(history) ||
      hash(JSON.stringify(demo.list())) !== queueDigest
    )
      throw Error('Replay changed history');
    if (exercise) await exercise(demo, root);
    if (hash(await readFile(path)) !== digest) throw Error('Changed snapshot');
    return { verified: true, claims: before.length, staleRejected };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [, , action, digest] = process.argv;
  try {
    if (process.argv.length !== 4) throw Error();
    if (action === 'backup') console.log(JSON.stringify({ snapshot: await backupDemo(digest) }));
    else if (action === 'restore') console.log(JSON.stringify(await rehearseDemo(digest)));
    else throw Error();
  } catch {
    console.error(
      action === 'backup'
        ? 'Demo backup failed. Check the journal fingerprint, preview and existing backup.'
        : 'Demo restore check failed. Check the saved snapshot fingerprint and build.',
    );
    process.exitCode = 1;
  }
}
