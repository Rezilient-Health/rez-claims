import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Client } from 'pg';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
function migrateSandbox(url) {
  execFileSync('npm', ['run', 'migrate', '-w', '@rez-claims/db'], {
    cwd: join(import.meta.dirname, '..'),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
// No URL, database name or SQL accepted from the caller. Only remove a database we created.
export async function sandbox(task, { migrate = true, port = 54329 } = {}) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid lab port');
  const server = 'postgresql://claims_local:claims_local_only@127.0.0.1:' + port + '/';
  const name = 'claims_drill_' + randomUUID().replaceAll('-', '');
  const admin = new Client({ connectionString: server + 'postgres' });
  const root = await mkdtemp(join(tmpdir(), 'claims-drill-'));
  let created = false;
  const url = server + name;
  const db = new Client({ connectionString: url });
  try {
    await admin.connect();
    // Only use the sealed schema on the explicitly selected disposable runner.
    // Empty restore targets and tests of migration itself retain the original path.
    const clone = migrate && process.env.CLAIMS_CI_SCHEMA_PORT === String(port);
    if (clone) {
      const sealed = await admin.query(
        "SELECT 1 FROM pg_database WHERE datname='claims_ci_schema' AND NOT datallowconn",
      );
      if (!sealed.rowCount) throw Error('Missing sealed CI schema');
    }
    await admin.query('CREATE DATABASE ' + name + (clone ? ' TEMPLATE claims_ci_schema' : ''));
    created = true;
    if (migrate && !clone) migrateSandbox(url);
    await db.connect();
    return await task({ name, url, db, root, migrate: () => migrateSandbox(url) });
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

export function browserSandbox(task) {
  return sandbox(task, { port: Number(process.env.CLAIMS_BROWSER_POSTGRES_PORT ?? 54329) });
}
