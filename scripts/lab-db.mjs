import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Client } from 'pg';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// No URL, database name or SQL accepted from the caller. Only remove a database we created.
const server = 'postgresql://claims_local:claims_local_only@127.0.0.1:54329/';
export async function sandbox(task, { migrate = true } = {}) {
  const name = 'claims_drill_' + randomUUID().replaceAll('-', '');
  const admin = new Client({ connectionString: server + 'postgres' });
  const root = await mkdtemp(join(tmpdir(), 'claims-drill-'));
  let created = false;
  const url = server + name;
  const db = new Client({ connectionString: url });
  try {
    await admin.connect();
    await admin.query('CREATE DATABASE ' + name);
    created = true;
    if (migrate)
      execFileSync('npm', ['run', 'migrate', '-w', '@rez-claims/db'], {
        env: { ...process.env, DATABASE_URL: url },
        stdio: 'pipe',
      });
    await db.connect();
    return await task({ name, url, db, root });
  } finally {
    try {
      await db.end();
      if (created) await admin.query('DROP DATABASE ' + name);
    } finally {
      await admin.end();
      await rm(root, { recursive: true, force: true });
    }
  }
}
