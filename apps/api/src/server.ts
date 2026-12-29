import { configuredLab } from './connect.js';
import { importSPKI } from 'jose';
import { scopedEmployeeAccess } from './employeeAccess.js';
import { managedRuntime, paymentRuntime } from '@rez-claims/db';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { readFileSync } from 'node:fs';
import { stripeOperations, stripeSandbox } from '@rez-claims/integrations';
import { paymentRehearsal } from './paymentRehearsal.js';
import { createPreview } from './preview.js';
import { createReceiptStore, createLocalClaims } from '@rez-claims/db';
import { Operator, parseLocalConfiguration, parseLocalDatabaseUrl } from '@rez-claims/contracts';
import { createApiServer } from './createApiServer.js';

try {
  const config = parseLocalConfiguration(process.env);
  const url = parseLocalDatabaseUrl(process.env.DATABASE_URL);
  const preview = createPreview('.local/review');
  const intake = url ? createReceiptStore(url) : undefined;
  const enabled = process.env.CLAIMS_STRIPE_REHEARSAL;
  if (
    enabled &&
    (enabled !== 'test' ||
      config.environment !== 'local' ||
      (process.env.CLAIMS_LOCAL_ROLE ?? 'sandbox') !== 'sandbox')
  )
    throw Error('INVALID_TEST_CONFIGURATION');
  const provider = enabled
    ? stripeSandbox(JSON.parse(readFileSync('/run/secrets/stripe_rehearsal', 'utf8')))
    : undefined;
  const mode = process.env.CLAIMS_MANAGED_TEST;
  if (
    mode !== undefined &&
    (mode !== 'on' ||
      enabled ||
      !url ||
      config.environment !== 'local' ||
      process.env.CLAIMS_LOCAL_ROLE)
  )
    throw Error('INVALID_MANAGED_CONFIGURATION');
  const archive = mode ? await LocalFolderExchangeAdapter.create(config.root) : undefined;
  const managed =
    archive && url
      ? managedRuntime(
          url,
          JSON.parse(readFileSync('/run/secrets/claims_workspace', 'utf8')),
          (hash) => archive.readVerifiedArchive(hash),
        )
      : undefined;
  const verify = managed
    ? scopedEmployeeAccess(
        await importSPKI(readFileSync('/run/secrets/claims_public_key', 'utf8'), 'ES256'),
        () => JSON.parse(readFileSync('/run/secrets/claims_sessions', 'utf8')),
        managed,
        () => JSON.parse(readFileSync('/run/secrets/claims_grants', 'utf8')),
        managed.sessions,
      )
    : undefined;
  const registry = await paymentRuntime(process.env, url, verify ? managed : undefined,
    () => JSON.parse(readFileSync('/run/secrets/claims_payment_registry', 'utf8')), undefined, {
      read: () => JSON.parse(readFileSync('/run/secrets/claims_operations_stripe', 'utf8')),
      open: stripeOperations,
    });
  const local = url ? createLocalClaims(url, undefined, false, registry) : undefined;
  const direct = configuredLab(process.env, url);
  const server = createApiServer(
    preview,
    intake,
    local,
    verify ?? Operator.parse(process.env.CLAIMS_LOCAL_ROLE ?? 'sandbox'),
    paymentRehearsal(provider, Date.now, '.local/review/stripe-attempts'),
    undefined,
    undefined,
    managed ? () => managed.workspace : undefined,
    undefined,
    direct,
  );
  server.once('close', () => {
    void registry?.close().catch(() => { process.exitCode = 1; });
    void direct?.close().catch(() => { process.exitCode = 1; });
    void managed?.close().catch(() => {
      process.exitCode = 1;
    });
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
