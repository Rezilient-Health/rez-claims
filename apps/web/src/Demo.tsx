import { receiptAge, ReceiptAge } from './ReceiptAge.js';
import { holdAreas, paymentHold } from './paymentHold.js';
import { eventRole, responsibility } from './demoRoles.js';
import { EscalationWait, useReviewTime, waitOrder, WaitFilters } from './EscalationWait.js';
import { demoTiming } from './demoTiming.js';
import { demoFilters, emptyDemoFilters } from './queueNavigation.js';
import { DemoIdentity } from './DemoIdentity.js';
import { InvestigationPreview } from './Investigation.js';
import { useEffect, useState } from 'react';
import { Drawer, Snackbar } from '@mui/material';
import { useQueryClient, useMutation, useQuery } from '@tanstack/react-query';
import { NavLink, useLocation, useNavigate, useMatch, useSearchParams } from 'react-router-dom';
import {
  demoPaymentAudit,
  demoRemainingChecks,
  demoResolution,
  PreviewQueue,
  ReviewStatus,
  type Claim,
  type Command,
} from '@rez-claims/contracts';
import { Pipeline } from './Pipeline.js';
import { stageLabel, outstanding835s } from './demoModel.js';
import { ClaimFlow } from './ClaimFlow.js';
import { Icon } from './Icon.js';

const statuses = ReviewStatus.options;
const money = (cents: number) =>
  '$' +
  Math.trunc(cents / 100).toLocaleString('en-US') +
  '.' +
  String(cents % 100).padStart(2, '0');
const total = (c: Claim) => money(c.lines.reduce((sum, line) => sum + line.billed, 0));
const date = (s: string) =>
  new Date(s + 'T12:00:00').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
const stamp = (s: string) =>
  new Date(s).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
function nextReview(c: Claim) {
  const hold = paymentHold(c);
  if (hold) return hold.team + ' · ' + hold.task;
  const issue = demoResolution(c);
  if (issue) return issue.team + ' · ' + (issue.received ? 'Review response' : issue.request);
  switch (c.stage) {
    case 'rejected':
      return 'Operations · Verify duplicate';
    case 'quarantine':
      return 'Operations · Request corrected file';
    case 'receipt':
      return 'Review escalation';
    case 'held':
      if (c.reason === 'Check patient link') return 'Operations · Verify original 837';
      if (c.reason === 'Check duplicate evidence') return 'Operations · Restore earlier 837';
      if (c.reason === 'Potential duplicate') return 'Compare visits';
      return 'Resolve hold';
    default:
      return 'Review correction';
  }
}

function Badge({ claim }: { claim: Claim }) {
  return (
    <span className={'badge tone' + statuses.indexOf(claim.status)}>
      <i />
      {claim.status}
    </span>
  );
}

const demoKey = ['demo', 'claims'] as const;
async function load(command?: Command, signal?: AbortSignal) {
  const response = await fetch(
    '/api/preview',
    command
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Claims-Preview': '1' },
          body: JSON.stringify(command),
        }
      : { signal, cache: 'no-store' },
  ).catch(() => {
    throw new Error(
      'The review service did not confirm this action. Check the latest audit trail before retrying.',
    );
  });
  if (response.status === 400)
    throw new Error(
      'The review service did not recognize this action. Refresh to check for an updated Demo.',
    );
  if (response.status === 409)
    throw new Error('This action no longer applies. Check the latest claim status.');
  if (!response.ok)
    throw new Error(
      'The review service returned an error (' +
        response.status +
        '). Check the claim history before retrying.',
    );
  return PreviewQueue.parse(await response.json());
}

export function Demo() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const intake = !!useMatch('/demo/intake');
  const pipeline = !!useMatch('/demo/pipeline');
  const flow = !!useMatch('/demo/flow');
  const [params, setParams] = useSearchParams();
  const demoActivity = useMatch('/demo/activity');
  const activity = !!demoActivity;
  useEffect(() => void window.scrollTo(0, 0), [flow, pipeline, activity, intake]);
  const { state } = useLocation();
  const filters = demoFilters(state);
  const { status, search, reason, employer, page, clock, wait, holdArea } = filters;
  const now = useReviewTime();
  const order = waitOrder(clock, wait, now);
  const change = (patch: Partial<typeof filters>) =>
    setParams(params, { replace: true, state: { demoFilters: { ...filters, page: 0, ...patch } } });
  const [selected, select] = useState('');
  const [notice, notify] = useState('');
  const query = useQuery({
    queryKey: demoKey,
    queryFn: ({ signal }) => load(undefined, signal),
    retry: 1,
    networkMode: 'always',
  });
  const claims = query.data ?? [];
  const correctionCount = outstanding835s(claims).size;
  const claim = claims.find((c) => c.id === selected);
  const selectedHold = claim && paymentHold(claim);
  const mutation = useMutation({
    // Never queue a reviewer decision for automatic submission on reconnect.
    networkMode: 'always',
    retry: false,
    onMutate: () => client.cancelQueries({ queryKey: demoKey }),
    mutationFn: async (command: Command) => {
      const selected = claims.find((c) => c.id === command.id);
      const pending = selected && demoRemainingChecks(selected);
      if (!pending?.length || command.action !== pending[0]) return load(command);
      let result = claims;
      for (const action of pending) {
        const current = result.find((c) => c.id === command.id);
        if (!current || !current.flowActions.includes(action))
          throw Error('Check the current claim before continuing.');
        result = await load({ id: command.id, revision: current.history.length, action });
      }
      return result;
    },
    onSuccess: (data, cmd) => {
      client.setQueryData(demoKey, data);
      if (!flow) notify(cmd.id + ' · ' + data.find((c) => c.id === cmd.id)!.status);
    },
    onError: async () => {
      await query.refetch();
    },
  });
  const busy = mutation.isPending || query.isFetching || query.isError;
  function updateNotice(id: string) {
    if (query.isError)
      return (
        <div className="command-alert" role="alert">
          <strong>Claim status unavailable</strong>
          <p>
            This view may be out of date. Decisions are paused until the latest status is loaded.
          </p>
          <button
            className="run-button"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Refresh claim
          </button>
        </div>
      );
    if (!mutation.isError || mutation.variables.id !== id) return null;
    const current = claims.find((c) => c.id === id);
    const latest = current?.history.at(-1);
    const command = mutation.variables;
    // A lost reply does not identify the writer. Confirm only the recorded outcome.
    if (current?.stage === 'returnResolved' && command.action === 'Resolve bank return' &&
        latest?.action === command.action && latest.revision === command.revision &&
        current.history.length === command.revision + 1) {
      const audit = demoPaymentAudit(current, current.run);
      if (audit?.stage === 'returnResolved' && audit.netPaid === 0) return (
        <div className="command-alert" role="status">
          <strong>Return confirmed in payment history</strong>
          <p>Run {current.run} · Net paid {money(audit.netPaid)}. No further submission is needed.</p>
        </div>
      );
    }
    return (
      <div className="command-alert" role="alert">
        <strong>{mutation.error.message}</strong>
        {latest && (
          <p>
            Last recorded action · {latest.action} · {stamp(latest.at)}
          </p>
        )}
      </div>
    );
  }
  const open = (id: string) => {
    if (!mutation.isPending) mutation.reset();
    select(id);
  };
  const { age, matches } = receiptAge(filters.age, now);
  const cohort = claims.filter((c) => matches(c.received));
  const rows = cohort.filter(
    (c) =>
      (!status || c.status === status) &&
      (status !== 'Escalated' || order.matches(demoTiming(c))) &&
      (!holdArea || paymentHold(c)?.area === holdArea) &&
      (!reason || c.reason === reason) &&
      (!employer || c.employer === employer) &&
      [c.id, c.patient.name, c.patient.id, c.member, c.facility, c.employer]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  if (status === 'Escalated') rows.sort((a, b) => order.compare(demoTiming(a), demoTiming(b)));
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / 10) - 1));
  const events = claims
    .flatMap((c) => c.history.map((event) => ({ ...event, claim: c })))
    .sort((a, b) => b.at.localeCompare(a.at));
  const reset = () => change(emptyDemoFilters);
  return (
    <>
      {query.isPending ? (
        <p role="status">Loading claims…</p>
      ) : query.isError && !query.data ? (
        <div role="alert">
          Could not load claims. <button onClick={() => query.refetch()}>Retry</button>
        </div>
      ) : pipeline || intake ? (
        <Pipeline key={intake ? 'intake' : 'pipeline'} claims={claims} intake={intake} />
      ) : flow && claims.length ? (
        <ClaimFlow
          claims={claims}
          now={now}
          id={params.get('claim')}
          choose={(id) => {
            mutation.reset();
            setParams({ claim: id }, { state });
          }}
          run={(command, onSuccess) => mutation.mutate(command, { onSuccess })}
          busy={busy}
          notice={updateNotice}
        />
      ) : activity ? (
        <section className="panel">
          <h2>Demo activity</h2>
          {!events.length && <p className="empty">Advance a claim to see its history here.</p>}
          {events.map((e) => (
            <button className="event" key={e.id + e.revision} onClick={() => open(e.id)}>
              <Icon name="history" />
              <strong>{e.id}</strong>
              <span>
                {e.action} · {eventRole(e)}
              </span>
              <small>{stamp(e.at)}</small>
              <Icon name="next" />
            </button>
          ))}
        </section>
      ) : (
        <>
          <div className="cards">
            {statuses.map((s, i) => (
              <button
                key={s}
                aria-pressed={s === status}
                className={'card tone' + i}
                onClick={() => {
                  change({ status: status === s ? '' : s, clock: '', wait: '', holdArea: '' });
                }}
              >
                <span className="tile">
                  <Icon name={s} />
                </span>
                <span>
                  {s}
                  <b>{cohort.filter((c) => c.status === s).length}</b>
                </span>
              </button>
            ))}
          </div>
          {correctionCount > 0 && (
            <div className="panel correction-summary">
              <div>
                <strong>835 corrections · {correctionCount}</strong>
                <p>
                  FinThrive rejections across all Demo runs, including reviewed replies still
                  awaiting correction.
                </p>
              </div>
              <NavLink className="claim-button" to="/demo/pipeline?view=outbound&corrections=open">
                View open corrections
              </NavLink>
            </div>
          )}
          <section className="panel claim-list demo-list">
            {status === 'Escalated' && (
              <div className="tools">
                <strong>Longest waiting first</strong>
                <select
                  aria-label="Payment hold"
                  value={holdArea}
                  onChange={(e) => change({ holdArea: e.target.value })}
                >
                  <option value="">All escalations</option>
                  {holdAreas.map((area) => (
                    <option key={area} value={area}>
                      {area} · {cohort.filter((c) => paymentHold(c)?.area === area).length}
                    </option>
                  ))}
                </select>
                <WaitFilters clock={clock} wait={wait} change={change} />
              </div>
            )}
            <div className="tools">
              <h2>
                {status || 'All claims'} <em>{rows.length}</em>
              </h2>
              <label>
                <Icon name="search" />
                <input
                  type="search"
                  aria-label="Search claims"
                  placeholder="Patient, claim or member"
                  value={search}
                  onChange={(e) => {
                    change({ search: e.target.value });
                  }}
                />
              </label>
              <select
                aria-label="Employer"
                value={employer}
                onChange={(e) => {
                  change({ employer: e.target.value });
                }}
              >
                <option value="">All employers</option>
                {[...new Set(claims.map((c) => c.employer))].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <select
                aria-label="Review reason"
                value={reason}
                onChange={(e) => {
                  change({ reason: e.target.value });
                }}
              >
                <option value="">All reasons</option>
                {[...new Set(claims.map((c) => c.reason))].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <ReceiptAge age={age} change={change} />
              {(status || reason || employer || search || age) && (
                <button className="link" onClick={reset}>
                  Reset
                </button>
              )}
            </div>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      'Claim ID',
                      'Received',
                      'Facility',
                      'Review reason',
                      'Billed',
                      'Status',
                      '',
                    ].map((s) => (
                      <th key={s}>{s}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(current * 10, current * 10 + 10).map((c) => (
                    <tr
                      key={c.id}
                      onClick={(event) => {
                        if (!(event.target as HTMLElement).closest('button,a'))
                          navigate('/demo/flow?claim=' + c.id, { state });
                      }}
                    >
                      <td>
                        <NavLink className="link" state={state} to={'/demo/flow?claim=' + c.id}>
                          {c.id}
                        </NavLink>
                        <small>{c.patient.name}</small>
                        {c.status === 'Escalated' && (
                          <EscalationWait timing={demoTiming(c)} now={now} />
                        )}
                      </td>
                      <td data-field="Received">{date(c.received)}</td>
                      <td data-field="Facility">
                        {c.facility}
                        <small>{c.type}</small>
                      </td>
                      <td data-field="Review reason">
                        {c.stage === 'quarantine'
                          ? 'Interchange rejected'
                          : c.stage === 'rejected'
                            ? 'Duplicate'
                            : c.reason}
                        {c.status === 'Escalated' && <small>{nextReview(c)}</small>}
                      </td>
                      <td data-field="Billed">{total(c)}</td>
                      <td>
                        <Badge claim={c} />
                        <small>
                          {responsibility(c).closed ? 'Completed by' : 'Next'} ·{' '}
                          {responsibility(c).role}
                        </small>
                        {c.stage !== 'receipt' && <small>{stageLabel(c.stage)}</small>}
                      </td>
                      <td>
                        <button
                          className="link"
                          onClick={() => open(c.id)}
                          aria-label={'Details for ' + c.id}
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!rows.length ? (
              <div className="empty">
                No matching claims.{' '}
                <button className="link" onClick={reset}>
                  Clear filters
                </button>
              </div>
            ) : (
              <footer>
                {current * 10 + 1}–{Math.min(rows.length, current * 10 + 10)} of {rows.length}{' '}
                claims
                <button
                  aria-label="Previous page"
                  disabled={!current}
                  onClick={() => change({ page: current - 1 })}
                >
                  <Icon name="back" />
                </button>
                <button
                  aria-label="Next page"
                  disabled={(current + 1) * 10 >= rows.length}
                  onClick={() => change({ page: current + 1 })}
                >
                  <Icon name="next" />
                </button>
              </footer>
            )}
          </section>
        </>
      )}

      <Drawer
        anchor="right"
        open={!!claim}
        onClose={() => open('')}
        PaperProps={{ role: 'dialog', sx: { width: 'min(100%, 510px)' }, 'aria-label': 'Claim details' }}
      >
        {claim && (
          <article>
            <div className="row popup-heading">
              <Badge claim={claim} />
              <button type="button" className="claim-button" aria-label="Close" onClick={() => open('')}>
                Close
              </button>
            </div>
            <h1>{claim.id}</h1>
            <InvestigationPreview
              claim={claim}
              key={claim.id}
              reasons={
                !claim.resolved && ['receipt', 'held', 'review'].includes(claim.stage)
                  ? [claim.reason]
                  : []
              }
            />
            <p>
              WakeMed employer plan · {claim.facility} · {claim.type}
            </p>
            {selectedHold ? (
              <aside aria-label="Payment hold details">
                <strong>
                  {selectedHold.area} · {claim.reason}
                </strong>
                <p>
                  {selectedHold.team} · {selectedHold.task}
                </p>
                <p>{selectedHold.impact}</p>
                {selectedHold.parallel && <p>{selectedHold.parallel}</p>}
              </aside>
            ) : (
              <aside>
                <strong>
                  {claim.reason}
                  {claim.resolved && claim.stage !== 'held' && ' · Resolved'}
                </strong>
                <p>
                  {claim.resolved &&
                  !['returnResolved', 'duplicateClosed', 'held'].includes(claim.stage)
                    ? 'The specialist cleared the original hold. See claim history for the decision.'
                    : claim.evidence}
                </p>
              </aside>
            )}
            <DemoIdentity claim={claim} claims={claims} onNavigate={() => open('')} />
            <dl>
              {Object.entries({
                Employer: claim.employer,
                'Service date': date(claim.serviceDate),
                Received: date(claim.received),
              }).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <h3>Service lines</h3>
            {claim.lines.map((l) => (
              <div className="row line" key={l.label}>
                {l.label}
                <span>{money(l.billed)}</span>
              </div>
            ))}
            <strong className="row line">
              Total billed<span>{total(claim)}</span>
            </strong>
            <NavLink
              className="flow-link"
              onClick={() => open('')}
              state={state}
              to={'/demo/flow?claim=' + claim.id}
            >
              <Icon name="file" />{' '}
              {claim.stage === 'receipt' ? 'Walk through this claim' : 'Continue claim flow'}{' '}
              <Icon name="next" />
            </NavLink>
            <p>Flow step · {stageLabel(claim.stage)}</p>
            <h3>Claim history</h3>
            <div className="row line">
              837 received · FinThrive<small>{date(claim.received)}</small>
            </div>
            {claim.history.map((h) => (
              <div className="row line" key={h.revision}>
                <span>
                  {h.action} · {eventRole(h)}
                </span>
                <small>{stamp(h.at)}</small>
              </div>
            ))}
            <p className="hint">
              Actions update this synthetic workspace only. No payments or remittances are sent.
            </p>
            {updateNotice(claim.id)}
            <div className="actions">
              {!demoRemainingChecks(claim).length &&
                claim.actions.map((action) => (
                  <button
                    disabled={busy}
                    key={action}
                    onClick={() =>
                      mutation.mutate({ id: claim.id, revision: claim.history.length, action })
                    }
                  >
                    {action}
                  </button>
                ))}
            </div>
          </article>
        )}
      </Drawer>
      <Snackbar
        open={!!notice}
        message={notice}
        autoHideDuration={2500}
        onClose={() => notify('')}
      />
    </>
  );
}
