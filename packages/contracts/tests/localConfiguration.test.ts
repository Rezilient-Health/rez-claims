import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLocalConfiguration } from '@rez-claims/contracts';

const valid = { CLAIMS_ENV: 'local', CLAIMS_DATA_MODE: 'synthetic', CLAIMS_STORAGE: 'local', CLAIMS_LOCAL_ROOT: '.local/exchange' };
test('explicit local configuration defaults AI off', () => {
  const config = parseLocalConfiguration(valid);
  assert.equal(config.aiMode, 'off');
  assert.equal(config.port, 4310);
});
test('missing environment, live modes and malformed ports fail closed without leaking input', () => {
  for (const env of [
    {}, { ...valid, CLAIMS_ENV: 'production' }, { ...valid, CLAIMS_DATA_MODE: 'live' },
    { ...valid, CLAIMS_STORAGE: 's3' }, { ...valid, AI_ASSIST_MODE: 'live' },
    { ...valid, CLAIMS_API_PORT: '12.5' }, { ...valid, CLAIMS_API_PORT: '65536' },
    { ...valid, CLAIMS_API_PORT: 'synthetic-secret-value' },
  ]) assert.throws(() => parseLocalConfiguration(env), { message: 'INVALID_LOCAL_CONFIGURATION' });
});
