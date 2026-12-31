import { employeeGateway } from './employeeGateway.js';
import { oktaTestProvider } from './employeeProvider.js';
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
  const oidc = process.env.CLAIMS_EMPLOYEE_OIDC;
  if (
    oidc !== undefined &&
    (oidc !== 'okta-test' ||
      !managed ||
      process.env.CLAIMS_DATA_MODE !== 'synthetic' ||
      process.env.CLAIMS_PAYMENT_REGISTRY !== undefined)
  )
    throw Error('INVALID_EMPLOYEE_TEST');
  const registration = oidc
    ? JSON.parse(readFileSync('/run/secrets/claims_registration', 'utf8'))
    : undefined;
  const mapping = oidc
    ? JSON.parse(readFileSync('/run/secrets/claims_employee_groups', 'utf8'))
    : undefined;
  if (
    oidc &&
    (mapping.issuer !== registration.expected.issuer ||
      mapping.clientId !== registration.expected.clientId ||
      mapping.revision !== registration.expected.revision ||
      mapping.assignmentRef !== registration.expected.assignmentRef ||
      mapping.organization !== managed?.organization ||
      mapping.group !== managed?.group)
  )
    throw Error('EMPLOYEE_SCOPE_MISMATCH');
  const gateway =
    oidc && managed
      ? employeeGateway(
          oktaTestProvider(
            registration,
            readFileSync('/run/secrets/claims_oidc_secret', 'utf8').trim(),
          ),
          {
            organization: managed.organization,
            group: managed.group,
            ledger: managed.sessions,
            grants: () => JSON.parse(readFileSync('/run/secrets/claims_grants', 'utf8')),
            assignments: mapping.assignments,
          },
        )
      : undefined;
  const verify =
    gateway?.access ??
    (managed
      ? scopedEmployeeAccess(
          await importSPKI(readFileSync('/run/secrets/claims_public_key', 'utf8'), 'ES256'),
          () => JSON.parse(readFileSync('/run/secrets/claims_sessions', 'utf8')),
          managed,
          () => JSON.parse(readFileSync('/run/secrets/claims_grants', 'utf8')),
          managed.sessions,
        )
      : undefined);
  const registry = await paymentRuntime(
    process.env,
    url,
    verify ? managed : undefined,
    () => JSON.parse(readFileSync('/run/secrets/claims_payment_registry', 'utf8')),
    undefined,
    {
      read: () => JSON.parse(readFileSync('/run/secrets/claims_operations_stripe', 'utf8')),
      open: stripeOperations,
    },
  );
  const local = url ? createLocalClaims(url, undefined, false, registry) : undefined;
  const advisor = process.env.CLAIMS_APPROVAL_ADVISOR;
  if (advisor !== undefined) {
    if (advisor !== 'codex' || config.environment !== 'local' ||
        process.env.CLAIMS_DATA_MODE !== 'synthetic' || !local || oidc)
      throw Error('INVALID_ADVISOR_CONFIGURATION');
    // Fixed adapter location in a local checkout only. Never interpret a caller-provided module path.
    const adapter = new URL('../../../scripts/analysis/codex.mjs', import.meta.url);
    const { codex } = await import(adapter.href);
    Object.assign(local, { approvalAdvisor: codex });
  }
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
    gateway,
  );
  server.once('close', () => {
    void registry?.close().catch(() => {
      process.exitCode = 1;
    });
    void direct?.close().catch(() => {
      process.exitCode = 1;
    });
    void (async () => {
      try {
        await gateway?.stop();
      } finally {
        await managed?.close();
      }
    })().catch(() => {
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
