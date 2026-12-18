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
    const result = await loadMixedSample(config.root, receipts);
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
