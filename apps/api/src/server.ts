import { createPreview } from './preview.js';
import { createReceiptStore, createLocalClaims } from '@rez-claims/db';
import { Operator, parseLocalConfiguration, parseLocalDatabaseUrl } from '@rez-claims/contracts';
import { createApiServer } from './createApiServer.js';

try {
  const config = parseLocalConfiguration(process.env);
  const url = parseLocalDatabaseUrl(process.env.DATABASE_URL);
  const preview = createPreview('.local/review');
  const intake = url ? createReceiptStore(url) : undefined;
  const local = url ? createLocalClaims(url) : undefined;
  const server = createApiServer(
    preview,
    intake,
    local,
    Operator.parse(process.env.CLAIMS_LOCAL_ROLE ?? 'sandbox'),
  );
  server.once('close', () => {
    void local?.close().catch(() => {
      process.exitCode = 1;
    });
    void intake?.close().catch(() => {
      console.error('{"event":"intake_close_failed"}');
      process.exitCode = 1;
    });
  });
  server.on('error', () => {
    console.error('{"event":"api_failed"}');
    process.exitCode = 1;
  });
  server.listen(config.port, config.host, () =>
    console.info('{"event":"api_started","mode":"synthetic"}'),
  );
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => server.close());
  }
} catch {
  console.error('{"event":"api_configuration_invalid"}');
  process.exitCode = 1;
}
