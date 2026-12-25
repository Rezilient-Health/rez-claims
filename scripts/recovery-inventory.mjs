import { createHash } from 'node:crypto';
import { readFile, readdir, lstat } from 'node:fs/promises';
import { join, relative } from 'node:path';

const digest = (data) => createHash('sha256').update(data).digest('hex');

export async function directory(path) {
  if (!(await lstat(path)).isDirectory()) throw Error('Invalid directory');
}
export async function inventory(root) {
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
