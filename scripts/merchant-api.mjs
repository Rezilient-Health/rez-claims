import { merchantSecret } from './stripe-ssm.mjs';

if (
  process.env.CLAIMS_DIRECT_TEST !== 'on' ||
  process.env.CLAIMS_ENV !== 'local' ||
  process.env.CLAIMS_DATA_MODE !== 'synthetic' ||
  process.env.CLAIMS_API_HOST !== '127.0.0.1' ||
  process.env.CLAIMS_MANAGED_TEST ||
  process.env.CLAIMS_STRIPE_REHEARSAL
) {
  throw Error('Use the isolated local synthetic merchant sandbox.');
}
process.env.STRIPE_TEST_SECRET = merchantSecret();
try {
  await import('../apps/api/dist/server.js');
} finally {
  delete process.env.STRIPE_TEST_SECRET;
}
