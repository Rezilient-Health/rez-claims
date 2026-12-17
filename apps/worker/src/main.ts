import { writeFile } from 'node:fs/promises';
import { parseLocalConfiguration, parseLocalDatabaseUrl } from '@rez-claims/contracts';
import { createReceiptStore } from '@rez-claims/db';
import { InboundReceiptPoller } from '@rez-claims/domain';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { runIntake } from './index.js';

try {
  const config = parseLocalConfiguration(process.env);
  const url = parseLocalDatabaseUrl(process.env.DATABASE_URL);
  const files = await LocalFolderExchangeAdapter.create(config.root);
  const shutdown = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => shutdown.abort());
  }
  if (url) {
    const receipts = createReceiptStore(url);
    try {
      console.info('{"event":"worker_started","mode":"synthetic","intakeEnabled":true}');
      await runIntake(
        new InboundReceiptPoller(files, receipts),
        shutdown.signal,
        config.root === '/app/.local/exchange'
          ? () => writeFile('/app/.local/poll-ok', '', { mode: 0o600 })
          : undefined,
      );
    } finally {
      await receipts.close();
    }
  } else {
    console.info('{"event":"worker_started","mode":"synthetic","intakeEnabled":false}');
    const timer = setInterval(() => undefined, 60_000);
    shutdown.signal.addEventListener('abort', () => clearInterval(timer), { once: true });
  }
} catch {
  console.error('{"event":"worker_startup_or_shutdown_failed"}');
  process.exitCode = 1;
}
