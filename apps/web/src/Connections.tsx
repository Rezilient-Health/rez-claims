import { useState } from 'react';
import {
  available,
  Connections,
  flows,
  methods,
  routes,
  template,
  type Connection,
  type Flow,
  type Overview,
  type Transport,
} from '@rez-claims/contracts';
const routeAccess: Record<Flow, string> = {
  inbound: 'Partner upload only · Submit 837 claims to the organization’s inbound folder.',
  response: 'Partner upload only · Return acknowledgments for 835 files.',
  outbound: 'Partner pickup only · Collect 999, TA1 and 277CA responses.',
  remit: 'Partner pickup only · Collect 835 remittances.',
  archive:
    'Internal storage · The worker verifies original files before parsing. No partner access.',
  rates: 'Pricing · Fee schedule format and example scenarios pending.',
  roster: 'Benefits · Import source and roster format pending.',
  funding: 'Finance · Request available funds from the bank.',
  payout: 'Finance · Release approved payments through the bank connector.',
  status: 'Finance · Match settlement and return notices to payouts.',
};
type Profiles = Overview['settings']['connections'];
export function ConnectionsEditor({
  profiles,
  update,
}: {
  profiles: Profiles;
  update: (profiles: Profiles) => void;
}) {
  const [flow, select] = useState<Flow>('inbound');
  const c = profiles[flow];
  const validation = Connections.safeParse(profiles);
  const errors = validation.success ? [] : validation.error.issues;
  const patch = (change: Partial<Connection>) =>
    update({ ...profiles, [flow]: { ...c, ...change } });
  const network = c.transport === 'HTTPS' || c.transport === 'Bank API';
  const prefix = c.transport === 'S3' ? 's3://' : network ? 'https://' : 'sftp://';
  return (
    <section className="connection-editor">
      <h2>Integration routes</h2>
      <p>
        <strong>Partner access · Rezilient SFTP</strong>
        <br />
        Each organization has its own drop and pickup folders. Internal storage and test transport
        options below do not grant partner access.
      </p>
      <p>
        Offline preview · Use placeholder hosts ending in .invalid and synthetic credential aliases
        only. No connections or payment instructions are sent.
      </p>
      <div className="route-layout">
        <div className="route-list">
          {routes.map((r) => (
            <button key={r} type="button" aria-pressed={flow === r} onClick={() => select(r)}>
              {flows[r]}
              <small>
                {errors.some((e) => e.path[0] === r) ? 'Check settings' : profiles[r].transport}
              </small>
            </button>
          ))}
        </div>
        <div>
          <h3>{flows[flow]}</h3>
          <p>{routeAccess[flow]}</p>
          <div className="op-fields">
            <label>
              Connection type
              <select
                value={c.transport}
                onChange={(e) =>
                  patch({ ...template(flow, e.target.value as Transport), path: c.path })
                }
              >
                {available(flow).map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label>
              Authentication
              <select
                value={c.authentication}
                onChange={(e) => patch({ authentication: e.target.value })}
              >
                {methods(flow, c.transport).map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
            <label>
              {c.transport === 'S3' ? 'Bucket alias' : 'Host'}
              <input
                autoComplete="off"
                value={c.endpoint}
                onChange={(e) => patch({ endpoint: e.target.value })}
              />
            </label>
            <label>
              Port
              <input
                type="number"
                min="1"
                max="65535"
                disabled={c.transport !== 'SFTP'}
                value={c.port}
                onChange={(e) => patch({ port: Number(e.target.value) })}
              />
            </label>
            <label>
              Credential alias
              <input
                autoComplete="off"
                value={c.credential}
                onChange={(e) => patch({ credential: e.target.value })}
              />
            </label>
            <label>
              {network ? 'API path' : c.transport === 'S3' ? 'Object prefix' : 'Directory'}
              <input value={c.path} onChange={(e) => patch({ path: e.target.value })} />
            </label>
          </div>
          <p>Route preview</p>
          <code>
            {prefix}
            {c.endpoint}
            {c.transport === 'SFTP' ? ':' + c.port : ''}/{c.path}
          </code>
          <p>
            {c.transport === 'SFTP'
              ? 'Requires SSH user identity, private key and verified server host key.'
              : c.transport === 'S3'
                ? 'Requires a scoped IAM role and separate archive retention controls.'
                : 'Requires a verified TLS endpoint and bank or partner authorization.'}
          </p>
          {flow === 'payout' && (
            <p>
              ACH release requires approval by someone other than the preparer, confirmed funding
              and a unique payment reference. Simulated bank controls remain in Payments.
            </p>
          )}
          {errors.some((e) => e.path[0] === flow) && (
            <p role="alert">
              Check the host, SYN- alias and port. Use distinct directories under rez-claims-demo/
              with a trailing slash.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
