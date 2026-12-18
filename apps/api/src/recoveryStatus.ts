import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { RecoveryStatus } from '@rez-claims/contracts';

export async function readRecoveryStatus(
  folder = join(import.meta.dirname, '../../../.local/recovery-status'),
): Promise<RecoveryStatus> {
  const file = await open(
    join(folder, 'latest.json'),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!file) return { state: 'empty' };
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 512) throw Error('INVALID_RECOVERY_STATUS');
    return RecoveryStatus.parse(JSON.parse(await file.readFile('utf8')));
  } finally {
    await file.close();
  }
}
