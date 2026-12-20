import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  PlanLibrary,
  PlanEvent,
  PlanFinding,
  PlanLine,
  planRequests,
  planSummary,
  samePlan,
  ruleTypes,
  type PlanChange,
  type Operator,
} from '@rez-claims/contracts';
import { useWorkspaceEvidence, useWorkspaceSubmit } from './commandAccess.js';
import { BenefitLab } from './BenefitLab.js';

const path = '/api/plan-manager';

function usePlanData<T>(key: string, schema: { parse(input: unknown): T }) {
  const { read, confirm } = useWorkspaceEvidence();
  return useQuery({
    queryKey: ['plan-manager', key],
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const res = await read(path + key, { signal });
      if (!res.ok) throw Error();
      const data = schema.parse(await res.json());
      await confirm(signal);
      return data;
    },
  });
}

function usePlanChange() {
  const submit = useWorkspaceSubmit();
  const client = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: async (input: PlanChange) => {
      const response = await submit(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
        body: JSON.stringify(input),
      });
      if (!response.ok) {
        const code = (await response.json().catch(() => null))?.error;
        throw Error(
          code === 'overlap'
            ? 'The dates overlap an existing period. Check the version history.'
            : 'Unable to save this change. Refresh and check the current request and your role.',
        );
      }
      return PlanEvent.parse(await response.json());
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['plan-manager'] });
    },
  });
}

export function ClaimPlan({ id, revision, plan }: { id: string; revision: number; plan?: string }) {
  const q = usePlanData('?claim=' + id, PlanFinding);
  const change = usePlanChange();
  const row = q.data;
  if (q.isError || (row && row.revision !== revision))
    return <small>Plan comparison unavailable. Refresh the claim before linking.</small>;
  if (!row) return <small>Checking plan history…</small>;
  const request = row.linked ?? row.candidate ?? row.request;
  return (
    <div className="plan-shadow">
      <strong>Plan lookup · {row.status}</strong>
      <small>
        {row.group ? row.group + ' · ' + row.plan : 'Confirm dated enrollment before linking a plan.'}
      </small>
      {plan && row.plan && row.plan !== plan && (
        <small role="alert">
          The written plan ID differs from enrollment. Verify both sources before linking.
        </small>
      )}
      {row.reference && (
        <span>
          Comparison v{row.version} · {planSummary(row.reference)}
        </span>
      )}
      {row.canLink && (
        <button
          type="button"
          disabled={change.isPending || q.isFetching}
          className="claim-button"
          onClick={() =>
            change.mutate({
              action: 'link',
              claim: id,
              revision,
              ...(row.candidate && { target: row.candidate }),
            })
          }
        >
          {row.candidate ? 'Link existing change request' : 'Create plan change request'}
        </button>
      )}
      {request && (
        <Link
          className="claim-button"
          to={'/operations?tab=Benefits&section=requests&request=' + request}
        >
          {row.linked ? 'View linked request' : 'View plan history'}
        </Link>
      )}
      {change.error && <small role="alert">{change.error.message}</small>}
      <small>Comparison only. Pricing and payment stay unchanged.</small>
    </div>
  );
}

export function PlanManager({ role }: { role: Operator }) {
  const [params, navigate] = useSearchParams();
  const section = params.get('section') ?? 'plans';
  if (!['admin', 'benefits', 'reviewer', 'sandbox'].includes(role)) return <BenefitLab />;
  return (
    <>
      <nav className="settings-sections" aria-label="Benefits sections">
        {Object.entries({
          plans: 'Plans',
          requests: 'Change requests',
          history: 'Version history',
          comparison: 'Benefit comparison',
        }).map(([id, name]) => (
          <button
            className="claim-button"
            key={id}
            aria-pressed={section === id}
            onClick={() => navigate({ tab: 'Benefits', section: id })}
          >
            {name}
          </button>
        ))}
      </nav>
      {section === 'comparison' ? (
        <BenefitLab />
      ) : (
        <Library key={section} role={role} section={section} target={params.get('request')} />
      )}
    </>
  );
}

function Library({ role, section, target }: { role: Operator; section: string; target: string | null }) {
  const q = usePlanData('', PlanLibrary);
  const change = usePlanChange();
  const [search, filter] = useState('');
  const [confirm, setConfirm] = useState('');
  if (q.isError)
    return (
      <section className="panel" role="alert">
        Plan history unavailable.{' '}
        <button className="claim-button" onClick={() => q.refetch()}>
          Retry
        </button>
      </section>
    );
  if (!q.data) return <p role="status">Loading plans…</p>;
  const requests = planRequests(q.data.events);
  const scopes = q.data.scopes.filter((s) =>
    (s.group + ' ' + s.plan).includes(search.trim().toUpperCase()),
  );
  const rows = requests.filter((r) =>
    target
      ? r.id === target
      : (section === 'history' || !r.decision) &&
        (r.line.group + ' ' + r.line.reference.plan + ' ' + r.line.service).includes(
          search.trim().toUpperCase(),
        ),
  );
  return (
    <section className="panel plan-library" aria-label="Plan manager">
      <div className="tools">
        <h2>
          {section === 'plans' ? 'Plans' : section === 'history' ? 'Version history' : 'Change requests'}
        </h2>
        {!target && (
          <input
            aria-label="Search plans"
            placeholder="Group or plan ID"
            value={search}
            onChange={(e) => filter(e.target.value)}
          />
        )}
        {target && (
          <Link className="claim-button" to="/operations?tab=Benefits&section=requests">
            All requests
          </Link>
        )}
      </div>
      <p>Comparison only · Versions never change a claim, authorize payment or generate an 835.</p>
      {section === 'plans' ? (
        <>
          {!scopes.length && (
            <p>
              {search
                ? 'No matching plans.'
                : 'No registered plans. An administrator can register a group and add a dated plan route under Employers.'}
            </p>
          )}
          {scopes.map((scope) => {
            const history = requests.filter(
              (r) => r.line.group === scope.group && r.line.reference.plan === scope.plan,
            );
            return (
              <details key={scope.group + scope.plan}>
                <summary>
                  {scope.group} · {scope.plan} · {history.length} versions
                </summary>
                {history.map((r) => (
                  <p key={r.id}>
                    <strong>
                      {r.line.service} · v{r.version} · {status(r.decision)}
                    </strong>
                    <br />
                    {planSummary(r.line.reference)}
                  </p>
                ))}
                {!history.length && <p>No rule versions yet.</p>}
                {(role === 'benefits' || role === 'sandbox') && (
                  <Draft group={scope.group} plan={scope.plan} events={q.data.events} />
                )}
              </details>
            );
          })}
        </>
      ) : (
        <>
          {!rows.length && (
            <p>
              {target
                ? 'Request unavailable.'
                : section === 'history'
                  ? 'No matching versions.'
                  : 'No open change requests.'}
            </p>
          )}
          {rows.map((row) => {
            const prev = requests.find(
              (r) =>
                samePlan(row.line, r.line) &&
                r.decision?.action === 'publish' &&
                r.version < row.version &&
                r.line.reference.start === row.line.reference.start &&
                r.line.reference.end === row.line.reference.end,
            );
            return (
              <article key={row.id}>
                <strong>
                  {row.line.group} · {row.line.service} · v{row.version} · {status(row.decision)}
                </strong>
                <p>{planSummary(row.line.reference)}</p>
                {prev && (
                  <p>
                    Previous v{prev.version} · {planSummary(prev.line.reference)}
                  </p>
                )}
                <small>
                  Proposed by {row.actor} · {new Date(row.at).toLocaleString()}
                </small>
                {row.decision && (
                  <small>
                    {status(row.decision)} · {row.decision.actor} ·{' '}
                    {new Date(row.decision.at).toLocaleString()}
                  </small>
                )}
                <strong>Linked claims · {row.links.length}</strong>
                {row.links.map((l) => (
                  <Link
                    key={l.id}
                    className="claim-button"
                    to={'/runs?batch=' + l.batch + '&claim=' + l.claim}
                  >
                    Claim {l.claim?.slice(0, 8)} · revision {l.revision}
                  </Link>
                ))}
                {!row.decision && role === 'sandbox' && (
                  <>
                    <label className="zero-confirm">
                      <input
                        type="checkbox"
                        checked={confirm === row.id}
                        onChange={(e) => setConfirm(e.target.checked ? row.id : '')}
                      />
                      I checked the source, effective dates and linked claims.
                    </label>
                    <div className="tools">
                      {(['publish', 'reject'] as const).map((action) => (
                        <button
                          key={action}
                          className={action === 'reject' ? 'claim-button' : 'run-button'}
                          disabled={confirm !== row.id || change.isPending || q.isFetching}
                          onClick={() =>
                            change.mutate(
                              { action, target: row.id, confirmed: true },
                              { onSuccess: () => setConfirm('') },
                            )
                          }
                        >
                          {action === 'publish' ? 'Publish for comparison' : 'Reject proposal'}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </article>
            );
          })}
          {change.isSuccess && (
            <p role="status">Decision recorded. View version history for the result.</p>
          )}
          {change.error && <p role="alert">{change.error.message}</p>}
        </>
      )}
    </section>
  );
}
function status(decision?: PlanEvent) {
  return decision?.action === 'publish'
    ? 'Published for comparison'
    : decision
      ? 'Rejected'
      : 'Pending review';
}
function Draft({ group, plan, events }: { group: string; plan: string; events: PlanEvent[] }) {
  const change = usePlanChange();
  const [draft, set] = useState({ service: '', section: '', version: '', kind: '', start: '', end: '' });
  const { service, ...fields } = draft;
  const line = PlanLine.safeParse({ group, service, reference: { ...fields, plan } }).data;
  const previous = line ? planRequests(events).filter((r) => samePlan(r.line, line)) : [];
  const open = previous.some((r) => !r.decision);
  return (
    <details className="zero-decision">
      <summary>Propose a rule version</summary>
      <p>
        Use synthetic source identifiers. Dates must include the service period. To correct an existing
        period, match both dates exactly.
      </p>
      <label>
        Provision
        <select value={draft.kind} onChange={(e) => set({ ...draft, kind: e.target.value })}>
          <option value="">Select rule type</option>
          {Object.entries(ruleTypes).map(([id, [name]]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {(['service', 'section', 'version', 'start', 'end'] as const).map((k) => (
        <label key={k}>
          {
            {
              service: 'Service code',
              section: 'Document section',
              version: 'Source version',
              start: 'Effective from',
              end: 'Through',
            }[k]
          }
          <input
            value={draft[k]}
            type={k === 'start' || k === 'end' ? 'date' : 'text'}
            maxLength={20}
            onChange={(e) => set({ ...draft, [k]: e.target.value.toUpperCase() })}
          />
        </label>
      ))}
      {open && <p>Review the existing change request first.</p>}
      <button
        className="run-button"
        disabled={!line || open || change.isPending}
        onClick={() =>
          line &&
          change.mutate(
            { action: 'propose', line, base: Math.max(0, ...previous.map((r) => r.version)) },
            {
              onSuccess: () =>
                set({ service: '', section: '', version: '', kind: '', start: '', end: '' }),
            },
          )
        }
      >
        Submit for review
      </button>
      {change.error && <p role="alert">{change.error.message}</p>}
      {change.isSuccess && <p role="status">Version submitted. Open Change requests to review.</p>}
    </details>
  );
}
