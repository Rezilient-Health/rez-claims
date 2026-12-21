import { managedTestRoute, type managedRuntime, type createReceiptStore } from '@rez-claims/db';
import type { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { register837 } from './claimArchive.js';

// Run in the serial intake loop. Re-reading the configured subset after restart
// is safe because unchanged evidence reuses its existing task and finding.
export function managedTick(
  runtime: ReturnType<typeof managedRuntime>,
  receipts: ReturnType<typeof createReceiptStore>,
  archive: Pick<LocalFolderExchangeAdapter, 'readVerifiedArchive'>,
) {
  let revision = 0;
  const done = new Set<string>();
  return async () => {
    const current = await runtime.workspace.activeRevision();
    if (!current) return;
    if (revision !== current) {
      revision = current;
      done.clear();
    }
    let failures = 0;
    for (const row of runtime.receipts) {
      const key = row.id + '/' + row.ordinal;
      if (done.has(key)) continue;
      try {
        const metadata = await receipts.archiveMetadata(row.id);
        if (metadata?.sha256 !== row.sha256) throw Error('SOURCE_CHANGED');
        const registered = await register837(receipts, archive, row.id, managedTestRoute);
        if (registered.status !== 'indexed' || registered.index.sha256 !== row.sha256)
          throw Error('SOURCE_CHANGED');
        await runtime.workspace.process(row.id, row.ordinal);
        done.add(key);
      } catch {
        failures++;
      }
    }
    if (failures) throw Error('SCHEDULE_RECHECK_PENDING');
  };
}
