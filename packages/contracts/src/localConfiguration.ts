import { z } from 'zod';

// A1 supports only explicit local/test/CI synthetic execution. S3/live gates land later.
const LocalConfigurationSchema = z.object({
  environment: z.enum(['local', 'test', 'ci']),
  dataMode: z.literal('synthetic'),
  storage: z.literal('local'),
  aiMode: z.literal('off'),
  root: z.string().min(1),
  host: z.enum(['127.0.0.1', '0.0.0.0']).default('127.0.0.1'),
  port: z.string().regex(/^[0-9]+$/).transform(Number).pipe(z.number().int().min(1).max(65535)).prefault('4310'),
});
export type LocalConfiguration = z.infer<typeof LocalConfigurationSchema>;

export function parseLocalConfiguration(env: NodeJS.ProcessEnv): LocalConfiguration {
  const result = LocalConfigurationSchema.safeParse({
    environment: env.CLAIMS_ENV,
    dataMode: env.CLAIMS_DATA_MODE,
    storage: env.CLAIMS_STORAGE,
    aiMode: env.AI_ASSIST_MODE ?? 'off',
    root: env.CLAIMS_LOCAL_ROOT,
    host: env.CLAIMS_API_HOST,
    port: env.CLAIMS_API_PORT,
  });
  // Do not propagate Zod errors: configuration input may contain credentials.
  if (!result.success) throw new Error('INVALID_LOCAL_CONFIGURATION');
  return result.data;
}

// Never send a driver an option such as ?host=... that can override the checked endpoint.
export function parseLocalDatabaseUrl(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const url = URL.parse(value);
  if (
    !url ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['postgres', '127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) ||
    url.pathname !== '/claims_local' ||
    url.search || url.hash || url.port === '0'
  ) {
    throw new Error('INVALID_LOCAL_DATABASE_URL');
  }
  return url.href;
}
