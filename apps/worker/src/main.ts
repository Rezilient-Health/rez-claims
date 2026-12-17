import { parseLocalConfiguration } from '@rez-claims/contracts';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';

try {
  const config = parseLocalConfiguration(process.env);
  await LocalFolderExchangeAdapter.create(config.root);
  console.info('{"event":"worker_started","mode":"synthetic","processingEnabled":false}');
  // Keep the process alive for container/lifecycle verification. B3 owns polling.
  const timer = setInterval(() => undefined, 60_000);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => clearInterval(timer));
  }
} catch {
  console.error('{"event":"worker_configuration_invalid"}');
  process.exitCode = 1;
}
