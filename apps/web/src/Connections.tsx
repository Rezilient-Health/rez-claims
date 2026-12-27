import { useWorkspaceSubmit } from './commandAccess.js';
import { useLayoutEffect, useRef, useState } from 'react';
import {
  available,
  Connections,
  RouteCheckResult,
  routeDraftDigest,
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
  rates: 'Pricing · Check delivery separately from the signed schedule and service rates.',
  roster: 'Benefits · Import source and roster format pending.',
  funding: 'Finance · Request available funds from the bank.',
  payout: 'Finance · Release approved payments through the bank connector.',
  status: 'Finance · Match settlement and return notices to payouts.',
};
type Profiles = Overview['settings']['connections'];
export function ConnectionsEditor({
  profiles,
  revision,
  active,
  disabled,
  update,
}: {
  profiles: Profiles;
  revision: number;
  active: boolean;
  disabled: boolean;
  update: (profiles: Profiles) => void;
}) {
  const submitAction = useWorkspaceSubmit();
  const [flow, select] = useState<Flow>('inbound');
  const [busy, checking] = useState(false);
  const [result, report] = useState<{
    key: string;
    error?: string;
    steps?: string[];
    at?: string;
  }>();
  const key = JSON.stringify({ revision, flow, profiles });
  const generation = useRef(0);
  useLayoutEffect(() => {
    report(undefined);
    return () => {
      generation.current++;
    };
  }, [key, active]);
  async function check() {
    const started = generation.current;
    checking(true);
    report(undefined);
    try {
      const requestId = crypto.randomUUID();
      const response = await submitAction('/api/route-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
        body: JSON.stringify({ requestId, revision, flow, profiles }),
      });
      if (response.status === 409) {
        const conflict = await response.json();
        throw Error(conflict.error === 'busy'
          ? 'Another check is running. Try again shortly.'
          : 'Settings changed. Refresh and review the route before testing again.');
      }
      if (!response.ok) throw Error('Test failed. Verify the profile and your admin role.');
      const result = RouteCheckResult.safeParse(await response.json()).data;
      if (
        !result || result.requestId !== requestId || result.revision !== revision ||
        result.flow !== flow || result.draftDigest !== await routeDraftDigest(profiles)
      )
        throw Error('Unable to verify the test result.');
      if (started === generation.current) report({ key, steps: result.steps, at: result.at });
    } catch (error) {
      if (started === generation.current)
        report({ key, error: error instanceof Error ? error.message : 'Check failed.' });
    } finally {
      checking(false);
    }
  }
  const c = profiles[flow];
  const validation = Connections.safeParse(profiles);
  const errors = validation.success ? [] : validation.error.issues;
  const collisions = errors.filter(e =>
    e.path[0] === flow && e.path[1] === 'path' && e.code === 'custom');
  const invalidRoutes = routes.filter(r => errors.some(e => e.path[0] === r));
  const patch = (change: Partial<Connection>) =>
    update({ ...profiles, [flow]: { ...c, ...change } });
  const network = c.transport === 'HTTPS' || c.transport === 'Bank API';
  const prefix = c.transport === 'S3' ? 's3://' : network ? 'https://' : 'sftp://';
  return (
    <section className="connection-editor">
      <h2>Integration routes</h2>
      <p>
        <strong>Partner access · File exchange only</strong>
        <br />
        FinThrive drops 837 files and picks up 835 files through the planned S3 exchange. Each
        partner uses separate inbound and outbound locations.
      </p>
      <p>
        Offline checks use generated data, .invalid hosts and test credential aliases. They cannot
        verify partner access.
      </p>
      <div className="route-layout">
        <label className="compact-route">
          Integration route
          <select value={flow} onChange={(e) => select(e.target.value as Flow)}>
            {routes.map((r) => (
              <option key={r} value={r}>
                {flows[r]}
                {errors.some((e) => e.path[0] === r) ? ' · Check settings' : ''}
              </option>
            ))}
          </select>
        </label>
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
          <button
            type="button"
            className="run-button"
            disabled={disabled || busy || !validation.success}
            onClick={check}
          >
            {busy ? 'Testing…' : 'Test synthetic route'}
          </button>

          {result?.key === key &&
            (result.error ? (
              <p role="alert">{result.error}</p>
            ) : (
              <div className="route-evidence" role="status">
                <strong>
                  Offline check passed · Draft based on v{revision} · {c.transport} · {new Date(result.at!).toLocaleString()}
                </strong>
                <ul>
                  {result.steps?.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ul>
                <p>
                  Live status unknown. Confirm the route and permissions separately before partner
                  testing.
                </p>
              </div>
            ))}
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
          {!validation.success && !invalidRoutes.includes(flow) && (
            <p role="alert">Before testing, check these routes · {invalidRoutes.map(r => flows[r]).join(', ')}</p>
          )}
          {collisions.map(e => <p role="alert" key={e.message}>{e.message}</p>)}
          {errors.some(e => e.path[0] === flow && !collisions.includes(e)) && (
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
