const url = new URL(process.env.DATABASE_URL ?? 'file:///');
if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', 'postgres'].includes(url.hostname) ||
    url.pathname !== '/claims_integration_test' || url.search || url.hash) {
  throw new Error('An isolated local claims_integration_test database is required');
}
