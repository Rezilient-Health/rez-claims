import { z } from 'zod';

export const flows = {
  inbound: '837 claims · inbound',
  outbound: '999, TA1 and 277CA · outbound',
  remit: '835 remittances · outbound',
  response: '835 acknowledgments · inbound',
  archive: 'Original files · archive',
  roster: 'Eligibility and provider rosters · inbound',
  rates: 'Fee schedules · inbound',
  funding: 'Account funding and balances · inbound',
  payout: 'ACH instructions · outbound',
  status: 'Settlement and returns · inbound',
} as const;
export type Flow = keyof typeof flows;
export const routes = Object.keys(flows) as Flow[];
export const transports = {
  S3: ['IAM role'],
  SFTP: ['SSH key + pinned host key'],
  HTTPS: ['OAuth 2.0 client credentials', 'Mutual TLS', 'Signed webhook'],
  'Bank API': ['OAuth 2.0 client credentials', 'Mutual TLS', 'Signed webhook'],
} as const;
export type Transport = keyof typeof transports;
export function available(flow: Flow): Transport[] {
  if (flow === 'archive') return ['S3'];
  if (['payout', 'funding', 'status'].includes(flow)) return ['Bank API', 'SFTP'];
  return ['S3', 'SFTP', 'HTTPS'];
}
export function methods(flow: Flow, transport: Transport): readonly string[] {
  return transports[transport].filter(
    (x) => x !== 'Signed webhook' || ['status', 'response', 'inbound'].includes(flow),
  );
}
const Connection = z.strictObject({
  transport: z.enum(['S3', 'SFTP', 'HTTPS', 'Bank API']),
  endpoint: z
    .string()
    .max(96)
    .regex(/^([a-z][a-z0-9-]{0,30}\.){1,3}invalid$/),
  port: z.int().min(1).max(65535),
  authentication: z.string().max(48),
  credential: z.string().regex(/^SYN-[A-Z][A-Z0-9_-]{0,39}$/),
  path: z
    .string()
    .max(140)
    .regex(/^rez-claims-demo\/(?:[a-z0-9_-]+\/){1,8}$/),
});
export type Connection = z.infer<typeof Connection>;
export function template(flow: Flow, transport: Transport = available(flow)[0]!): Connection {
  const name = transport === 'Bank API' ? 'bank' : transport.toLowerCase();
  return {
    transport,
    endpoint: name + '.invalid',
    port: transport === 'SFTP' ? 22 : 443,
    authentication: methods(flow, transport)[0]!,
    credential: 'SYN-' + flow.toUpperCase(),
    path:
      'rez-claims-demo/' +
      (['funding', 'payout', 'status'].includes(flow) ? 'bank' : 'exchange') +
      '/' +
      flow +
      '/',
  };
}
export const Connections = z.record(z.enum(routes), Connection).superRefine((profiles, ctx) => {
  for (const flow of routes) {
    const c = profiles[flow];
    if (
      !available(flow).includes(c.transport) ||
      !methods(flow, c.transport).includes(c.authentication) ||
      (c.transport !== 'SFTP' && c.port !== 443)
    )
      ctx.addIssue({
        code: 'custom',
        path: [flow],
        message: 'Check transport, authentication and port.',
      });
    for (const other of routes) {
      if (flow === other) continue;
      const d = profiles[other];
      if (c.endpoint === d.endpoint && c.port === d.port &&
          (c.path.startsWith(d.path) || d.path.startsWith(c.path)))
        ctx.addIssue({
          code: 'custom',
          path: [flow, 'path'],
          message: 'This path overlaps ' + flows[other] + '. Choose separate paths on this endpoint.',
        });
    }
  }
});
export function initialRoutes(existing: { inbound: string; outbound: string; archive: string }) {
  return Connections.parse(
    Object.fromEntries(
      routes.map((flow) => [
        flow,
        {
          ...template(flow),
          ...(['inbound', 'outbound', 'archive'].includes(flow)
            ? { path: existing[flow as keyof typeof existing] }
            : {}),
        },
      ]),
    ),
  );
}

// Offline probe evidence is for one editor request against a single saved revision.
export const RouteCheck = z.strictObject({
  requestId: z.uuid(),
  revision: z.int().nonnegative(),
  flow: z.enum(routes),
  profiles: Connections,
});
// Correlate a result with the exact draft, including sibling paths checked for
// overlap. This checksum grants no authority and never contains a secret value.
export async function routeDraftDigest(profiles: z.infer<typeof Connections>) {
  const parsed = Connections.parse(profiles);
  const ordered = routes.map(flow => [flow, parsed[flow]]);
  const bytes = new TextEncoder().encode(JSON.stringify(ordered));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

export const RouteCheckResult = RouteCheck.pick({
  requestId: true, revision: true, flow: true,
}).extend({
  at: z.iso.datetime(),
  steps: z.array(z.string().min(1)).min(1),
  offline: z.literal(true),
  draftDigest: z.string().regex(/^[a-f0-9]{64}$/),
});
