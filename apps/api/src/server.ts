import { createPreview } from './preview.js';
import { parseLocalConfiguration } from '@rez-claims/contracts';
import { createApiServer } from './createApiServer.js';

try {
  const config = parseLocalConfiguration(process.env);
  const server = createApiServer(createPreview('.local/review'));
  server.on('error', () => { console.error('{"event":"api_failed"}'); process.exitCode = 1; });
  server.listen(config.port, config.host, () => console.info('{"event":"api_started","mode":"synthetic"}'));
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => server.close());
  }
} catch {
  console.error('{"event":"api_configuration_invalid"}');
  process.exitCode = 1;
}
