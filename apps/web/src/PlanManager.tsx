import { CsvDownload } from './CsvDownload.js';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  absenceSummary,
  planReasons,
  type PlanStep,
  type PlanReference,
  PlanCorrection,
  correctionLabels,
  WrittenReply,
  writtenSummary,
  PlanLibrary,
  PlanReassessments,
  ClaimPlanHistory,
  PlanEvent,
  PlanFinding,
  PlanPreview, type PlanImpact,
  PlanDecisionEvidence,
  planDecisionCsv,
  type PlanImpactRow,
  PlanLine,
  planRequests,
  pendingCorrection,
  planSummary,
  samePlan,
  ruleTypes,
  type PlanChange,
  type Operator,
} from '@rez-claims/contracts';
import { useWorkspaceEvidence, useWorkspaceSubmit } from './commandAccess.js';
import { BenefitLab } from './BenefitLab.js';

const path = '/api/plan-manager';

function usePlanData<T>(key: string, schema: { parse(input: unknown): T }, revision?: number) {
  const { read, confirm } = useWorkspaceEvidence();
  return useQuery({
    queryKey: ['plan-manager', key, revision],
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

export function useClaimPlan(id: string, revision: number) {
  return usePlanData('?claim=' + id, PlanFinding, revision);
}

export function PendingProvision({ pending, recorded }: {
  pending: NonNullable<PlanFinding['pending']>;
  recorded?: PlanReference;
}) {
  const fields = [
    ['kind', 'Rule type'], ['section', 'Section'], ['version', 'Document version'],
    ['start', 'Effective from'], ['end', 'Through'],
  ] as const;
  const differences = fields.filter(([key]) => recorded && recorded[key] !== pending.reference[key]);
  const display = (key: typeof fields[number][0], rule: PlanReference) =>
    key === 'kind' ? ruleTypes[rule.kind][0] : rule[key];
  return <div className="pending-provision" role="status">
    <strong>{pending.matches ? 'Matching change request' : 'Pending rule differs'} · v{pending.version}</strong>
    {recorded && differences.length ? differences.map(([key, label]) =>
      <span key={key}><b>{label}</b> · Claim {display(key, recorded)} · Pending {display(key, pending.reference)}</span>
    ) : <span>{planSummary(pending.reference)}</span>}
    <small>{pending.matches
      ? 'Link this claim to the existing request. Independent approval is still required.'
      : 'Benefits must reconcile the terms before a shared change. Payment stays on hold.'}</small>
  </div>;
}

export function ProvisionConflict({ row }: { row: PlanFinding }) {
  if (row.status !== 'Conflicting provisions') return null;
  return (
    <div className="plan-route">
      <strong>Benefits clarification required</strong>
      <small>{row.service} · Service date {row.date}</small>
      <small>{row.publicationMismatch
        ? 'Benefits and Admin must reconcile the publication with the original proposal. Linking and payment stay on hold.'
        : 'Ask the plan contact which section applies on this date. Record their written response. Linking and payment stay on hold.'}</small>
      {row.conflicts && (
        <details className="plan-candidates">
          <summary>Compare {row.conflicts.length} provisions</summary>
          {row.conflicts.map((entry, index) => (
            <div key={index}>
              <strong>{ruleTypes[entry.kind][0]} · Revision {entry.revision}</strong>
              <small>Section {entry.section} · Document {entry.document}</small>
              <small><time>{entry.start}</time> through <time>{entry.end}</time></small>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

export function ClaimPlan({ id, revision, recorded }: { id: string; revision: number; recorded?: PlanReference }) {
  const [consent, setConsent] = useState('');
  const plan = recorded?.plan;
  const q = useClaimPlan(id, revision);
  const change = usePlanChange();
  const row = q.data;
  if (q.isError || (row && row.revision !== revision))
    return <small>Plan comparison unavailable. Refresh the claim before linking.</small>;
  if (!row) return <small>Checking plan history…</small>;
  const link = row.canLink && row.claim === id && row.group && row.linkBase !== undefined && recorded &&
    row.plan === recorded.plan ? {
      action: 'link' as const, claim:id, revision, group:row.group, base:row.linkBase,
      ...(row.candidate && {target:row.candidate}),
    } : undefined;
  const scopeKey = JSON.stringify([link, recorded, row.date, row.service]);
  const groupConflict = row.status === 'Group conflict';
  const historical = row.linkedStatus === 'Historical comparison';
  const request = groupConflict ? undefined : historical ? row.request : row.linked ?? row.candidate ?? row.request;
  return (
    <div className="plan-shadow">
      <strong>Plan lookup · {row.status}</strong>
      {!groupConflict && <small>
        {row.group
          ? row.group + ' · ' + row.plan
          : 'Confirm dated enrollment before linking a plan.'}
      </small>}
      <ProvisionConflict row={row} />
      <ClaimHistory key={id + revision} id={id} />
      {row.routing && (
        <div className="plan-route">
          <strong>{groupConflict ? 'Benefits review required' : row.routing.status}</strong>
          <small>Service date · {row.date}</small>
          {'schedule' in row.routing && (
            <>
              <small>
                Site · {row.routing.system} / {row.routing.location}
              </small>
              <small>Contract · {row.routing.contract}</small>
              <small>Schedule · {row.routing.schedule}</small>
              {row.routing.effectiveFrom && row.routing.effectiveThrough && (
                <small>
                    Effective <time>{row.routing.effectiveFrom}</time> through <time>{row.routing.effectiveThrough}</time>
                  </small>
              )}
            </>
          )}
          {row.routing.status === 'Competing routes' && (
            <details className="plan-candidates">
              <summary>Compare {row.routing.candidates.length} routes</summary>
              {row.routing.candidates.map((route, index) => (
                <div key={index}>
                  <strong>{route.system} / {route.location}</strong>
                  <small>Schedule · {route.schedule}</small>
                  <small><time>{route.start}</time> through <time>{route.end}</time></small>
                </div>
              ))}
            </details>
          )}
          <small>
            {
              {
                'Group conflict': 'Benefits must reconcile the submitted group with enrollment.',
                'Claim type conflict': 'This route does not cover the submitted claim type. Ask Benefits and Admin to verify the route for this service date.',
                'Missing route': 'Ask Admin to verify the dated employer route.',
                'Competing routes': 'No schedule selected. Benefits and Admin must verify the service location.',
                'Missing schedule': 'Ask Pricing for the referenced schedule.',
                'Unsigned schedule': 'Pricing must obtain a signed version.',
                'Outside effective dates': 'Ask Pricing for a version covering the service date.',
                'Signed schedule': 'Verify service codes and rates separately.',
              }[row.routing.status]
            }
          </small>
        </div>
      )}
      {plan && row.plan && row.plan !== plan && (
        <small role="alert">
          The written plan ID differs from enrollment. Verify both sources before linking.
        </small>
      )}
      {row.reference && (
        <div className="plan-dated-comparison">
          <strong>Comparison v{row.version} · {ruleTypes[row.reference.kind][0]}</strong>
          <small>{row.reference.plan} · Section {row.reference.section} · Version {row.reference.version}</small>
          <small><time>{row.reference.start}</time> to <time>{row.reference.end}</time></small>
        </div>
      )}
      {!plan && row.reference && row.status === 'Matched' && (
        <small>Claims Review · {ruleTypes[row.reference.kind][1]}</small>
      )}
      {row.correction && (
        <small>
          Benefits correction pending · {correctionLabels[row.correction]}. Check Change requests
          for the returned version.
        </small>
      )}
      {row.pending && !link && <PendingProvision pending={row.pending} recorded={recorded} />}
      {link && recorded && (
        <section className="pending-provision shared-request" aria-label="Shared rule request">
          <strong>{link.target ? 'Matching change request' : 'Request a shared rule'}</strong>
          <small>{link.group} · {row.service} · <time>{row.date}</time></small>
          <small>{ruleTypes[recorded.kind][0]} · {recorded.plan} · Section {recorded.section} · Document {recorded.version}</small>
          <small><time>{recorded.start}</time> through <time>{recorded.end}</time></small>
          <small>{link.target ? 'Pending revision '+link.base : 'Proposed revision '+(link.base+1)} · Independent approval required. Payment stays on hold.</small>
          <label className="zero-confirm">
            <input type="checkbox" checked={consent === scopeKey}
              disabled={change.isPending || q.isFetching}
              onChange={e => setConsent(e.target.checked ? scopeKey : '')} />
            <span>I verified the employer and provision for shared review.</span>
          </label>
          <button type="button" className="claim-button"
            disabled={change.isPending || q.isFetching || consent !== scopeKey}
            onClick={() => {
              setConsent('');
              change.mutate({...link, confirmed:true});
            }}>
            {link.target ? 'Link existing change request' : 'Create plan change request'}
          </button>
        </section>
      )}
      {!groupConflict && row.linkedStatus && (
        <small role="status">
          {historical
            ? `The original link to v${row.linkedVersion} is in Claim plan history. Use v${row.version} for the service date.`
            : `Plan Manager · ${row.linkedStatus}`}
          {row.linkedStatus === 'Pending approval' && ' · Independent Admin review required.'}
        </small>
      )}
      {!groupConflict && plan && !row.group && (
        <small>
          Claim only. Ask an internal Admin to confirm coverage for {row.date} in Operations →
          Employers, then reopen this claim to submit the rule.
        </small>
      )}
      {request && (
        <Link
          className="claim-button"
          to={'/operations?tab=Benefits&section=requests&request=' + request}
        >
          {historical ? `View current comparison v${row.version}` : row.linked ? 'View linked request' : 'View plan history'}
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
          rechecks: 'Held claims',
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
      {section === 'rechecks' ? (
        <Reassessments />
      ) : section === 'comparison' ? (
        <BenefitLab />
      ) : (
        <Library key={section} role={role} section={section} target={params.get('request')} />
      )}
    </>
  );
}

function Library({
  role,
  section,
  target,
}: {
  role: Operator;
  section: string;
  target: string | null;
}) {
  const q = usePlanData('', PlanLibrary);
  const change = usePlanChange();
  const [search, filter] = useState('');
  const [preview, setPreview] = useState('');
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
  const returned = (row: (typeof requests)[number]) =>
    (role === 'benefits' || role === 'sandbox') &&
    !!row.decision?.correction &&
    !requests.some((r) => samePlan(r.line, row.line) && r.version > row.version);
  const rows = requests.filter((r) =>
    target
      ? r.id === target
      : (section === 'history' || !r.decision || returned(r)) &&
        (r.line.group + ' ' + r.line.reference.plan + ' ' + r.line.service).includes(
          search.trim().toUpperCase(),
        ),
  );
  return (
    <section className="panel plan-library" aria-label="Plan manager">
      <div className="tools">
        <h2>
          {section === 'plans'
            ? 'Plans'
            : section === 'history'
              ? 'Version history'
              : 'Change requests'}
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
                {returned(row) && section === 'requests' && (
                  <Draft
                    group={row.line.group}
                    plan={row.line.reference.plan}
                    events={q.data.events}
                    original={row}
                  />
                )}
                <details className="plan-links">
                  <summary>Linked claims · {row.links.length}</summary>
                  {row.links.map((l) => (
                    <Link
                      key={l.id}
                      className="claim-button"
                      to={'/runs?batch=' + l.batch + '&claim=' + l.claim}
                    >
                      Claim {l.claim?.slice(0, 8)} · revision {l.revision}
                    </Link>
                  ))}
                </details>
                {(role === 'sandbox' || q.data?.comparisonReviewer) &&
                  row.decision?.hasImpact &&
                  (preview === row.decision.id ? (
                    <DecisionHistory event={row.decision} close={() => setPreview('')} />
                  ) : (
                    <button
                      className="claim-button"
                      disabled={change.isPending}
                      onClick={() => setPreview(row.decision!.id)}
                    >
                      View reviewed impact
                    </button>
                  ))}
                {!row.decision &&
                  (role === 'sandbox' || q.data?.comparisonReviewer) &&
                  (preview === row.id ? (
                    <Impact
                      target={row.id}
                      pending={change.isPending || q.isFetching}
                      close={() => setPreview('')}
                      decide={(input) =>
                        change.mutate(input, {
                          onSettled: () => setPreview(''),
                        })
                      }
                    />
                  ) : (
                    <button
                      className="run-button"
                      disabled={change.isPending}
                      onClick={() => {
                        change.reset();
                        setPreview(row.id);
                      }}
                    >
                      Preview impact
                    </button>
                  ))}
                {change.error &&
                  change.variables &&
                  'target' in change.variables &&
                  change.variables.target === row.id && (
                    <p role="alert">
                      Decision not confirmed. Refresh the request and preview the latest impact
                      before trying again.
                    </p>
                  )}
              </article>
            );
          })}
          {change.isSuccess && (
            <p role="status">Decision recorded. View version history for the result.</p>
          )}
        </>
      )}
    </section>
  );
}
function status(decision?: PlanEvent) {
  if (decision?.correction) return 'Changes requested · ' + correctionLabels[decision.correction];
  return decision?.action === 'publish'
    ? 'Published for comparison'
    : decision
      ? 'Rejected'
      : 'Pending review';
}
function Draft({
  group,
  plan,
  events,
  original,
}: {
  group: string;
  plan: string;
  events: PlanEvent[];
  original?: PlanEvent;
}) {
  const change = usePlanChange();
  const [draft, set] = useState({
    service: original?.line.service ?? '',
    section: original?.line.reference.section ?? '',
    version: original?.line.reference.version ?? '',
    kind: (original?.line.reference.kind as string) ?? '',
    start: original?.line.reference.start ?? '',
    end: original?.line.reference.end ?? '',
  });
  const [source, update] = useState({ authority: '', source: '', received: '' });
  const [checked, confirm] = useState(false);
  const written =
    source.received <= new Date().toISOString().slice(0, 10)
      ? WrittenReply.safeParse(source).data
      : undefined;
  const { service, ...fields } = draft;
  const line = PlanLine.safeParse({ group, service, reference: { ...fields, plan } }).data;
  const previous = line ? planRequests(events).filter((r) => samePlan(r.line, line)) : [];
  const unchanged = !!pendingCorrection(previous, line, written);
  const open = previous.some((r) => !r.decision);
  return (
    <details
      className="zero-decision"
      onChange={(e) => {
        if ((e.target as HTMLInputElement).type !== 'checkbox') confirm(false);
      }}
    >
      <summary>{original ? 'Prepare corrected version' : 'Propose a rule version'}</summary>
      <p>
        Use synthetic source identifiers. Dates must include the service period. To correct an
        existing period, match both dates exactly.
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
            readOnly={!!original && k === 'service'}
            value={draft[k]}
            type={k === 'start' || k === 'end' ? 'date' : 'text'}
            maxLength={20}
            onChange={(e) => set({ ...draft, [k]: e.target.value.toUpperCase() })}
          />
        </label>
      ))}
      <strong>Written authority</strong>
      <small>Enter the two synthetic IDs beginning with SYN- and the date received.</small>
      {(['authority', 'source', 'received'] as const).map((k) => (
        <label key={k}>
          {
            {
              authority: 'Responding authority',
              source: 'Response reference',
              received: 'Received on',
            }[k]
          }
          <input
            value={source[k]}
            type={k === 'received' ? 'date' : 'text'}
            maxLength={20}
            onChange={(e) => update({ ...source, [k]: e.target.value.toUpperCase() })}
          />
        </label>
      ))}
      {source.received && !written && <small role="alert">Check the IDs and received date.</small>}
      {unchanged && <p>Update the provision or provide new written evidence.</p>}
      {open && <p>Review the existing change request first.</p>}
      <label className="zero-confirm">
        <input
          type="checkbox"
          checked={checked}
          disabled={!line || !written || unchanged || open}
          onChange={(e) => confirm(e.target.checked)}
        />
        <span>I verified this shared proposal against the written response.</span>
      </label>
      <button
        className="run-button"
        disabled={!line || !checked || !written || unchanged || open || change.isPending}
        onClick={() =>
          line &&
          written &&
          checked &&
          change.mutate(
            {
              action: 'propose',
              written,
              confirmed: true,
              line,
              base: Math.max(0, ...previous.map((r) => r.version)),
            },
            {
              onSuccess: () => {
                confirm(false);
                update({ authority: '', source: '', received: '' });
                set({ service: '', section: '', version: '', kind: '', start: '', end: '' });
              },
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

const impactLabels = {
  held: 'Held for review',
  historical: 'Separate historical review',
  unresolved: 'Missing or conflicting evidence',
  other: 'Other matching claims',
  excluded: 'Outside this change',
} satisfies Record<PlanImpactRow['status'], string>;
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function Impact({
  target,
  pending,
  close,
  decide,
}: {
  target: string;
  pending: boolean;
  close: () => void;
  decide: (input: PlanChange) => void;
}) {
  const query = usePlanData('?impact=' + target, PlanPreview);
  const [confirmation, confirm] = useState('');
  const [reason, choose] = useState('');
  const data = query.data;
  if (query.isError || (data && data.target !== target))
    return (
      <div className="plan-impact">
        <span role="alert">Impact unavailable. Check the request and your access.</span>
        <div className="tools">
          <button className="claim-button" onClick={close}>
            Close preview
          </button>
          <button
            className="run-button"
            onClick={() => {
              confirm('');
              void query.refetch();
            }}
          >
            Retry preview
          </button>
        </div>
      </div>
    );
  if (!data) return <p role="status">Checking affected claims…</p>;
  const checked = confirmation === data.digest;
  const busy = pending || query.isFetching;
  return (
    <section className="plan-impact" aria-label="Impact preview">
      <strong>Impact preview · v{data.version}</strong>
      {data.decisionAccess !== 'eligible' && (
        <div className="pending-provision" role="status">
          <strong>Read-only comparison</strong>
          <span>{{
            contributor: 'You contributed to this request. A different authorized administrator must review it.',
            session: 'This request and your session use different approval modes. Ask Operations to verify the review assignment.',
            unverified: 'Operations must verify the request history and evidence before an administrator can decide.',
          }[data.decisionAccess]}</span>
        </div>
      )}
      <ImpactRows data={data} />
      <div className="tools">
        <button className="claim-button" disabled={pending} onClick={close}>
          Close preview
        </button>
        <button
          className="claim-button"
          disabled={busy}
          onClick={() => {
            confirm('');
            void query.refetch();
          }}
        >
          Refresh preview
        </button>
      </div>
      {data.decisionAccess === 'eligible' && <>
      <label className="plan-correction">
        Return for correction
        <select
          disabled={busy}
          value={reason}
          onChange={(e) => {
            choose(e.target.value);
            confirm('');
          }}
        >
          <option value="">None</option>
          {Object.entries({
            SOURCE: 'Written source',
            DATES: 'Effective dates',
            PROVISION: 'Provision',
          }).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {reason && (
        <small>
          {correctionLabels[PlanCorrection.parse(reason)]}. This closes the current version.
          Benefits must submit a new version with corrected evidence. Holds remain in place.
        </small>
      )}
      <label className="zero-confirm">
        <input
          type="checkbox"
          checked={checked}
          disabled={busy}
          onChange={(e) => confirm(e.target.checked ? data.digest : '')}
        />
        I checked the source, effective dates and claim impact for this version.
      </label>
      <div className="tools">
        {reason ? (
          <button
            className="run-button"
            disabled={busy || !checked}
            onClick={() =>
              decide({
                action: 'reject',
                correction: PlanCorrection.parse(reason),
                target,
                confirmed: true,
                digest: data.digest,
              })
            }
          >
            Request changes
          </button>
        ) : (
          (['publish', 'reject'] as const).map((action) => (
            <button
              key={action}
              className={action === 'publish' ? 'run-button' : 'claim-button'}
              disabled={busy || !checked || (action === 'publish' && data.conflicts.length > 0)}
              onClick={() => decide({ action, target, confirmed: true, digest: data.digest })}
            >
              {action === 'publish' ? 'Publish for comparison' : 'Reject proposal'}
            </button>
          ))
        )}
      </div>
      </>}
    </section>
  );
}

function lineAmount(value: number | null) {
  return value === null ? 'Unknown' : currency.format(value / 100);
}

function recordedState(value: string) {
  return value === 'NONE'
    ? 'Not started'
    : value[0]?.toUpperCase() + value.slice(1).toLowerCase().replaceAll('_', ' ');
}

function ImpactRows({ data, decision }: { data: PlanImpact; decision?: PlanEvent }) {
  const count = (rows: PlanImpactRow[]) => new Set(rows.map((r) => r.claim)).size;
  return (
    <>
      <div className="impact-counts">
        <span>
          Claims checked <b>{count(data.rows)}</b>
        </span>
        <span>
          Linked <b>{count(data.rows.filter((r) => r.linked))}</b>
        </span>
        <span>
          Unlinked <b>{count(data.rows.filter((r) => !r.linked))}</b>
        </span>
      </div>
      <span>
        {decision?.action === 'publish'
          ? 'Published rule'
          : decision
            ? decision.correction
              ? status(decision)
              : 'Rejected rule'
            : 'Proposed rule'}{' '}
        · {planSummary(data.line.reference)}
      </span>
      <small>
        Payable amounts stay unchanged. Any adjustment requires policy review. A claim may appear in
        multiple groups by service line.
      </small>
      {data.rows.some((r) => r.comparison?.financial) && (
        <div className="impact-counts">
          <span>
            Settled or reconciled{' '}
            <b>
              {count(
                data.rows.filter(
                  (r) =>
                    r.status !== 'excluded' &&
                    r.comparison?.financial &&
                    !r.comparison.financial.returned &&
                    ['SETTLED', 'RECONCILED'].includes(r.comparison.payment),
                ),
              )}
            </b>
          </span>
          <span>
            Bank returns{' '}
            <b>
              {count(
                data.rows.filter(
                  (r) => r.status !== 'excluded' && r.comparison?.financial?.returned,
                ),
              )}
            </b>
          </span>
          <span>
            835 acknowledged{' '}
            <b>
              {count(
                data.rows.filter(
                  (r) =>
                    r.status !== 'excluded' && r.comparison?.financial?.remit === 'ACKNOWLEDGED',
                ),
              )}
            </b>
          </span>
        </div>
      )}
      {data.sources?.length ? (
        <details>
          <summary>Written sources · {data.sources.length}</summary>
          {data.sources.map((source) => (
            <div className="impact-line" key={source.event}>
              <strong>
                {source.claim ? 'Claim ' + source.claim.slice(0, 8) : 'Plan proposal'}
              </strong>
              <span>{writtenSummary(source.written)}</span>
              {source.confirmedBase !== undefined &&
                <small>Shared request confirmed · {source.confirmedBase ? 'Base revision '+source.confirmedBase : 'First revision'}</small>}
            </div>
          ))}
        </details>
      ) : (
        <small>No written source was recorded for this snapshot.</small>
      )}
      {data.conflicts.map((message, i) => (
        <strong role="alert" key={i}>
          {message}
        </strong>
      ))}
      {data.rows.length === 0 && <span>No claims to compare.</span>}
      {Object.entries(impactLabels).map(([status, label]) => {
        const rows = data.rows.filter((r) => r.status === status);
        return rows.length ? (
          <details key={status}>
            <summary>
              {label} · {count(rows)}
            </summary>
            {rows.map((r, i) => (
              <div className="impact-line" key={i}>
                <strong>
                  Claim {r.claim.slice(0, 8)} · {r.linked ? 'Linked' : 'Unlinked'} · Revision{' '}
                  {r.revision}
                </strong>
                <span>
                  {r.lineNo !== undefined && 'Line ' + r.lineNo + ' · '}
                  {r.service ?? 'Service unavailable'} · {r.date ?? 'Date unavailable'}
                </span>
                <span>
                  {r.group ?? 'Group unavailable'} · {r.plan ?? 'Plan unavailable'} ·{' '}
                  {r.enrollment ?? 'Enrollment unavailable'}
                </span>
                <span>
                  {r.current
                    ? (decision ? 'Previous v' : 'Current v') +
                      r.currentVersion +
                      ' · ' +
                      planSummary(r.current)
                    : decision
                      ? 'Previous rule unavailable'
                      : 'Current rule unavailable'}
                </span>
                <strong>{r.reason}</strong>
                {r.comparison ? (
                  <>
                    <div className="impact-counts impact-amounts">
                      <span>
                        {r.comparison.financial?.returned ? 'Recorded payable' : 'Before'}{' '}
                        <b>{lineAmount(r.payableCents)}</b>
                      </span>
                      <span>
                        After comparison <b>{lineAmount(r.comparison.afterCents)}</b>
                      </span>
                    </div>
                    <small>
                      {r.comparison.financial?.returned ? 'Original payment' : 'Payment'} ·{' '}
                      {recordedState(r.comparison.payment)}
                      {r.comparison.financial && (
                        <> · 835 · {recordedState(r.comparison.financial.remit)}</>
                      )}
                    </small>
                    {r.comparison.financial?.returned && r.status !== 'historical' && (
                      <strong>Bank return recorded. Finance review required.</strong>
                    )}
                    {r.comparison.financial?.returned && (
                      <small>The payable amount is not the net payment after the return.</small>
                    )}
                    <span>{r.comparison.nextCheck}</span>
                  </>
                ) : (
                  <span>Recorded payable · {lineAmount(r.payableCents)}</span>
                )}
                {!decision && (
                  <Link
                    className="claim-button"
                    to={'/runs?batch=' + r.batch + '&claim=' + r.claim}
                  >
                    Review claim
                  </Link>
                )}
              </div>
            ))}
          </details>
        ) : null;
      })}
    </>
  );
}

function DecisionHistory({ event, close }: { event: PlanEvent; close: () => void }) {
  const [message, notify] = useState('');
  const { data, isError, refetch } = usePlanData('?decision=' + event.id, PlanDecisionEvidence);
  return (
    <section aria-label="Reviewed impact" className="plan-impact">
      <strong>Reviewed impact · v{event.version}</strong>
      {isError ||
      (data && (data.impact.target !== event.request || data.impact.version !== event.version)) ? (
        <span role="alert">
          The reviewed impact is unavailable. Check your access and the request.
        </span>
      ) : !data ? (
        <span role="status">Loading reviewed impact…</span>
      ) : (
        <>
          <small>Saved at the time of the decision. Later claim changes are excluded.</small>
          <CsvDownload
            className="claim-button"
            label="Export plan review"
            filename={'plan-review-' + event.id + '.csv'}
            path={path + '?decision=' + event.id + '&format=csv'}
            expected={planDecisionCsv(data)}
            notify={notify}
            refresh={() => void refetch()}
          />
          {message && <span role="alert">{message}</span>}
          <ImpactRows data={data.impact} decision={event} />
          {event.action === 'publish' ? (
            <>
              <strong>Held claim rechecks · {data.rechecks.length}</strong>
              {data.rechecks.map((r) => (
                <div className="impact-line" key={r.claim + '-' + r.lineNo}>
                  <strong>
                    Claim {r.claim.slice(0, 8)} · Revision {r.revision} · Line {r.lineNo}
                  </strong>
                  <span>{ruleTypes[r.finding][0]}</span>
                  <span>Claims Review · {ruleTypes[r.finding][1]}</span>
                </div>
              ))}
            </>
          ) : (
            <span>Rejection left the previous comparison unchanged. No claims were rechecked.</span>
          )}
        </>
      )}
      <div className="tools">
        <button className="claim-button" onClick={close}>
          Close history
        </button>
      </div>
    </section>
  );
}

function Reassessments() {
  const q = usePlanData('?rechecks=held', PlanReassessments);
  return (
    <section className="panel plan-library" aria-label="Held claim comparisons">
      <div className="tools">
        <h2>Held claims</h2>
        <button className="claim-button" disabled={q.isFetching} onClick={() => void q.refetch()}>
          Refresh comparisons
        </button>
      </div>
      {q.isError ? (
        <p role="alert">Unable to verify current comparisons. Refresh to try again.</p>
      ) : !q.data ? (
        <p role="status">Checking current holds…</p>
      ) : !q.data.length ? (
        <p>No current plan rechecks for this role.</p>
      ) : (
        q.data.map((row) => (
          <article className="plan-impact" key={row.claim + '-' + row.lineNo}>
            <strong>
              {row.team} · Claim {row.claim.slice(0, 8)} · Line {row.lineNo}
            </strong>
            <small>
              {row.service} · {row.date} · Claim revision {row.revision}
            </small>
            <span>
              Before · {row.previous ? planSummary(row.previous) : 'No matching provision'}
            </span>
            <span>
              Current v{row.version} · {planSummary(row.current)}
            </span>
            <strong>{row.nextCheck ?? ruleTypes[row.current.kind][1]}</strong>
            <small>
              {row.otherHolds ? 'Other holds remain. Review them separately. ' : ''}Payment stays on
              hold.
            </small>
            <Link className="claim-button" to={'/runs?batch=' + row.batch + '&claim=' + row.claim}>
              Review held claim
            </Link>
          </article>
        ))
      )}
    </section>
  );
}

function ClaimHistory({ id }: { id: string }) {
  const [open, show] = useState(false);
  return (
    <details className="plan-history" onToggle={(e) => show(e.currentTarget.open)}>
      <summary>Claim plan history</summary>
      {open && <HistoryRows id={id} />}
    </details>
  );
}
const requestLabels: Record<PlanStep, string> = {
  REQUEST: 'Written response requested',
  CLARIFY: 'Clarification requested',
  CANCEL: 'Request withdrawn',
  NO_RULE: 'No governing rule reported',
  MATCH: 'Existing provision linked',
  DRAFT: 'Missing provision drafted',
  CORRECT: 'Correction proposed',
  REJECT: 'Reference rejected',
  VERIFY: 'Reference verified',
};

function datedText(text:string) {
  return text.split(/(\b\d{4}-\d{2}-\d{2}\b)/).map((part,index) =>
    index % 2 ? <time key={index}>{part}</time> : part);
}

function HistoryRows({ id }: { id: string }) {
  const q = usePlanData('?history=' + id, ClaimPlanHistory);
  const [selection, select] = useState('');
  if (q.isError || (q.data && q.data.claim !== id))
    return <p role="alert">Plan history unavailable. Close and reopen to retry.</p>;
  if (!q.data) return <p role="status">Loading plan history…</p>;
  const key = (r: ClaimPlanHistory['comparisons'][number]) => r.decision + '-' + r.lineNo;
  const chosen = q.data.comparisons.find((r) => key(r) === selection) ?? q.data.comparisons[0];
  return (
    <div className="history-list">
      <strong>Verified on this claim</strong>
      {!q.data.verified.length && <small>No verified reference recorded.</small>}
      {q.data.verified.map((r) => (
        <div key={r.event}>
          <small>
            Claim revision {r.revision} · {new Date(r.at).toLocaleString()}
          </small>
          {r.publication && (
            <>
              <strong>Plan revision {r.publication.version}</strong>
              <small>Published {new Date(r.publication.at).toLocaleDateString()}</small>
            </>
          )}
          <span>{datedText(planSummary(r.reference))}</span>
          <small>{r.written ? datedText(writtenSummary(r.written)) : 'Written source unavailable'}</small>
        </div>
      ))}
      {q.data.correspondence.length > 0 && (
        <details>
          <summary>Request history · {q.data.correspondence.length}</summary>
          <ol className="plan-correspondence">
            {q.data.correspondence.map((r) => (
              <li key={r.event}>
                <strong>{requestLabels[r.step]}</strong>
                <small>
                  {r.team === 'BENEFITS' ? 'Benefits' : 'Claims Review'} · Revision {r.revision} ·{' '}
                  {new Date(r.at).toLocaleString()}
                </small>
                {r.reason && <span>{r.clarification?.text ?? planReasons[r.reason]}</span>}
                {r.reference && <span>{datedText(planSummary(r.reference))}</span>}
                {r.written && <small>{datedText(writtenSummary(r.written))}</small>}
                {r.absence && <small>{datedText(absenceSummary(r.absence))}</small>}
              </li>
            ))}
          </ol>
        </details>
      )}
      <strong>Comparison history</strong>
      <small>These checks did not change the amount payable.</small>
      {!q.data.comparisons.length && <small>No comparisons recorded.</small>}
      {chosen && q.data.comparisons.length > 1 && (
        <label>
          Compared version
          <select value={key(chosen)} onChange={(e) => select(e.target.value)}>
            {q.data.comparisons.map((r) => (
              <option key={key(r)} value={key(r)}>
                v{r.version} · Line {r.lineNo}
              </option>
            ))}
          </select>
        </label>
      )}
      {(chosen ? [chosen] : []).map((r) => (
        <div key={r.decision + '-' + r.lineNo}>
          <strong>
            v{r.version} · {r.linked ? 'Linked' : 'Matched by service'}
          </strong>
          <small>
            {new Date(r.at).toLocaleString()} · Claim revision {r.revision}
          </small>
          <span>
            Line {r.lineNo} · {r.service} · <time>{r.date}</time>
          </span>
          {r.reviewedEnrollment && (
            <small>Enrollment at review · {r.reviewedEnrollment.group} · {datedText(r.reviewedEnrollment.period)}</small>
          )}
          {!r.reviewedEnrollment?.bound && (
            <small>Historical comparison only. Verify the patient and dated coverage before a new review.</small>
          )}
          {r.prior && (
            <small>
              Before{r.priorVersion && ` v${r.priorVersion}`} · {datedText(planSummary(r.prior))}
            </small>
          )}
          <span>Compared v{r.version} · {datedText(planSummary(r.reference))}</span>
          <small>
            Proposal source · {r.proposalSource ? datedText(writtenSummary(r.proposalSource)) : 'Unavailable'}
          </small>
          {r.nextCheck && <small>At publication · {r.nextCheck}</small>}
          <small>Recorded payable · {lineAmount(r.recordedCents)}</small>
          <Link
            className="claim-button"
            to={'/operations?tab=Benefits&section=history&request=' + r.request}
          >
            View decision v{r.version}
          </Link>
        </div>
      ))}
    </div>
  );
}
