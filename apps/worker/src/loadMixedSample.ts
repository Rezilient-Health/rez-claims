import { parseLocalConfiguration, parseLocalDatabaseUrl } from '@rez-claims/contracts';
import { createReceiptStore } from '@rez-claims/db';
import { loadMixedSample } from './mixedSample.js';

try {
  const config = parseLocalConfiguration(process.env);
  const url = parseLocalDatabaseUrl(process.env.DATABASE_URL);
  if (
    !url ||
    config.environment !== 'local' ||
    config.root !== '/app/.local/exchange' ||
    new URL(url).hostname !== 'postgres'
  )
    throw Error('LOCAL_PREVIEW_REQUIRED');
  const receipts = createReceiptStore(url);
  try {
    if (process.argv.length > 3 || (process.argv[2] && process.argv[2] !== '--family'))
      throw Error('UNKNOWN_SAMPLE');
    const result = await loadMixedSample(
      config.root,
      receipts,
      process.argv[2] ? 'family' : 'standard',
    );
    console.log(JSON.stringify(result));
  } finally {
    await receipts.close();
  }
} catch {
  console.error(
    'Synthetic mixed receipt import failed. Verify local configuration, migrations and generated file integrity.',
  );
  process.exitCode = 1;
}
