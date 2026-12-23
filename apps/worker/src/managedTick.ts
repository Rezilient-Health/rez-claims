import { managedTestRoute, type managedRuntime, type createReceiptStore } from '@rez-claims/db';
import type { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { register837 } from './claimArchive.js';

// Run in the serial intake loop. Re-reading the configured subset after restart
// is safe because unchanged evidence reuses its existing task and finding.
export function managedTick(
  runtime: ReturnType<typeof managedRuntime>,
  receipts: ReturnType<typeof createReceiptStore>,
  archive: Pick<LocalFolderExchangeAdapter, 'readVerifiedArchive'> &
    (Pick<LocalFolderExchangeAdapter, 'recordIntakeStage' | 'intakeQuarantined'> |
      { recordIntakeStage?: never; intakeQuarantined?: never }),
) {
  let revision = 0;
  const held = new Set<string>();
  const done = new Set<string>();
  return async () => {
    const current = await runtime.workspace.activeRevision();
    if (!current) return;
    if (revision !== current) {
      revision = current;
      done.clear();
      held.clear();
    }
    let failures = 0;
    for (const row of runtime.receipts) {
      const key = row.id + '/' + row.ordinal;
      if (done.has(key)) continue;
      if (held.has(key)) {
        failures++;
        continue;
      }
      const mark = (stage: Parameters<LocalFolderExchangeAdapter['recordIntakeStage']>[4]) =>
        archive.recordIntakeStage?.(row.id, row.ordinal, current, row.sha256, stage);
      let quarantine = false;
      try {
        if (archive.recordIntakeStage && await archive.intakeQuarantined(row.id, row.ordinal, current, row.sha256)) {
          held.add(key);
          failures++;
          continue;
        }
        await mark('STARTED');
        const metadata = await receipts.archiveMetadata(row.id);
        if (metadata?.sha256 !== row.sha256) {
          await mark('SOURCE_CHANGED');
          quarantine = true;
          throw Error('SOURCE_CHANGED');
        }
        const registered = await register837(receipts, archive, row.id, managedTestRoute);
        if (registered.status !== 'indexed' || registered.index.sha256 !== row.sha256) {
          await mark(
            registered.status === 'duplicate'
              ? 'DUPLICATE'
              : registered.status === 'conflict'
                ? 'REUSED_CONTROL'
                : 'SOURCE_CHANGED',
          );
          quarantine = true;
          throw Error('SOURCE_CHANGED');
        }
        await runtime.workspace.process(row.id, row.ordinal, current);
        await mark('PROCESSED');
        done.add(key);
      } catch {
        if (quarantine) held.add(key);
        else await mark('RETRY')?.catch(() => undefined);
        failures++;
      }
    }
    if (failures) throw Error('SCHEDULE_RECHECK_PENDING');
  };
}
