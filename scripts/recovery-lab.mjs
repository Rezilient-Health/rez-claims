import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { sandbox as databaseSandbox } from './lab-db.mjs';
const localPort = process.env.CLAIMS_RESTORE_LOCAL_PORT;
export const sandbox = (task, options = {}) =>
  databaseSandbox(task, { ...options, port: localPort === undefined ? 54329 : Number(localPort) });

export function archiveDatabase(command, name, flags, input) {
  assert.match(name, /^claims_drill_[a-f0-9]{32}$/);
  if (localPort !== undefined) {
    return execFileSync(
      command,
      [
        '-h',
        '127.0.0.1',
        '-p',
        String(Number(localPort)),
        '-U',
        'claims_local',
        '-d',
        name,
        ...flags,
      ],
      {
        input,
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, PGPASSWORD: 'claims_local_only' },
      },
    );
  }
  return execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'postgres', command, '-U', 'claims_local', '-d', name, ...flags],
    { input, maxBuffer: 64 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] },
  );
}

export async function stageTransfer(store, personId) {
  for (const year of [2025, 2026]) {
    const group = 'SYN-G' + year;
    const period = { group, start: year + '-01-01', end: year + '-12-31', plan: 'SYN-PLAN' };
    await store.operate({
      action: 'register_employer',
      revision: 0,
      group,
      issuer: 'SYN-I',
      roster: 'SYN-R',
    });
    await store.operate({
      ...period,
      action: 'add_route',
      revision: 1,
      system: 'SYN-X',
      location: 'SYN-NORTH',
      contract: 'SYN-C',
      schedule: 'SYN-S',
      funding: 'SYN-F',
    });
    await store.operate({
      ...period,
      action: 'add_coverage',
      revision: 2,
      personId,
      eligibilityId: 'SYN-EL' + year,
      individual: 'SYN-1',
    });
  }
}
