import { claimTasks, teamNames, phases, taskLabel, roleLabel } from './claimTasks.js';
import { EscalationWait, useReviewTime, waitOrder, WaitFilters } from './EscalationWait.js';
import { QueueNavigation } from './queueNavigation.js';
import { useQuery } from '@tanstack/react-query';
import { Overview, type CaseRow } from '@rez-claims/contracts';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useContext, useState } from 'react';
import { ReviewBadge, ReviewNote, human, label, reasons } from './ReviewReason.js';
import { Icon } from './Icon.js';
import { money } from './demoModel.js';
const names = ['Ready for review', 'On hold', 'Escalated', 'Approved'] as const;
const icons = ['Pending', 'In review', 'Escalated', 'Reviewed'] as const;
const group = (r: CaseRow): number =>
  r.escalated
    ? 2
    : r.bankIssue || r.responseIssue || r.acknowledgmentIssue || r.referenceIssues?.length
      ? 1
      : r.claim === 'REVIEW'
        ? 0
        : r.claim === 'HELD'
          ? 1
          : r.claim === 'APPROVED'
            ? 3
            : -1;
const url = (r: CaseRow) => '/runs?batch=' + r.batch + '&claim=' + r.id;
const stamp = (s: string) =>
  new Date(s).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
export function Queue({ activity }: { activity: boolean }) {
  const now = useReviewTime();
  const [params, set] = useSearchParams();
  const go = useNavigate();
  const { origin } = useContext(QueueNavigation);
  const [note, show] = useState<CaseRow>();
  const {
    data: result,
    dataUpdatedAt,
    isError,
    refetch,
    isFetching,
  } = useQuery({
    // Keep this read-only snapshot separate from Operations command data.
    queryKey: ['operations', 'review-queue'],
    queryFn: async ({ signal }) => {
      const res = await fetch('/api/operations', {
        signal: AbortSignal.any([signal, AbortSignal.timeout(35000)]),
        cache: 'no-store',
      });
      // Only transport failures can retain a recent snapshot. A denial or an
      // incompatible response replaces it immediately, including on later retries.
      if (res.status >= 500 || res.status === 429) throw Error('Queue refresh failed');
      if (!res.ok)
        return { message: 'Could not verify queue access. Check your employee session.' };
      const parsed = Overview.safeParse(await res.json().catch(() => null));
      return parsed.success
        ? { records: parsed.data }
        : { message: 'Could not verify the queue records. Refresh to check again.' };
    },
    retry: false,
    refetchInterval: (q) => (q.state.status === 'error' ? 5000 : 10000),
  });
  const data = result?.records;
  const recent = data && now - dataUpdatedAt < 60000;
  const retry = (
    <button className="claim-button" disabled={isFetching} onClick={() => refetch()}>
      {isFetching ? 'Refreshing…' : 'Retry'}
    </button>
  );
  if (result?.message || (isError && !recent))
    return (
      <section className="panel tools" role="alert">
        <span>
          {result?.message ?? 'Unable to refresh claims. The queue will retry automatically.'}
        </span>
        {retry}
      </section>
    );
  if (!data) return <p role="status">Loading claims…</p>;
  const refreshNotice = isError && (
    <div className="panel tools" role="status">
      <span>
        Refresh delayed. Showing claims from {new Date(dataUpdatedAt).toLocaleTimeString()}.
        Retrying automatically.
      </span>
      {retry}
    </div>
  );
  const all = data.rows;
  if (activity)
    return (
      <section className="panel">
        {refreshNotice}
        <h2>Recent claim activity</h2>
        {data.activity.map((e, i) => {
          const r = all.find((r) => r.id === e.claim);
          return (
            r && (
              <Link className="event" key={i} to={url(r)}>
                <strong>{r.id.slice(0, 8).toUpperCase()}</strong>
                {human(e.action)} · {e.actor}
                <small>{stamp(e.at)}</small>
                <Icon name="next" />
              </Link>
            )
          );
        })}
        {!data.activity.length && <p className="empty">No activity yet.</p>}
      </section>
    );
  const search = params.get('search') ?? '',
    status = params.get('status') ?? '',
    reason = params.get('reason') ?? '';
  const labels = Array.from(
    new Set(all.flatMap((r) => (r.coverageLabel ? [r.coverageLabel] : []))),
  ).sort();
  const employer = params.get('employer') ?? '';
  const team = params.get('team') ?? '';
  const stage = params.get('stage') ?? '';
  const tasks = new Map(all.map((r) => [r.id, claimTasks(r)]));
  const matches = (r: CaseRow, selectedTeam: string, selectedStage: string) =>
    tasks
      .get(r.id)!
      .some(
        (t) =>
          (!selectedTeam || t.team === selectedTeam) &&
          (!selectedStage || t.stage === selectedStage),
      );
  const cohort = employer ? all.filter((r) => r.coverageLabel === employer) : all;
  const scoped = cohort.filter((r) => matches(r, team, stage));
  const escalations = status === 'Escalated';
  const owner = escalations ? (params.get('owner') ?? '') : '';
  const wait = escalations ? (params.get('wait') ?? '') : '';
  const clock = escalations && params.get('clock') === 'team' ? 'team' : '';
  const order = waitOrder(clock, wait, now);
  const change = (values: Record<string, string>) =>
    set(
      { search, status, reason, owner, wait, clock, employer, team, stage, page: '0', ...values },
      { replace: true },
    );
  const rows = scoped
    .filter(
      (r) =>
        (!status || names[group(r)] === status) &&
        (!owner || r.owner === owner) &&
        order.matches(r) &&
        (!reason || reasons(r).includes(reason)) &&
        [
          r.id,
          r.reference,
          r.batch,
          r.member,
          r.coverageLabel,
          r.receipt,
          r.scenario,
          ...r.reasons,
          ...reasons(r).map(label),
        ]
          .join(' ')
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    )
    .sort((a, b) =>
      escalations ? order.compare(a, b) || a.id.localeCompare(b.id) : b.at.localeCompare(a.at),
    );
  const page = Math.min(
    Math.max(0, Number.parseInt(params.get('page') ?? '0') || 0),
    Math.max(0, Math.ceil(rows.length / 10) - 1),
  );
  return (
    <div className="ops review-home">
      {refreshNotice}
      {note && <ReviewNote row={note} close={() => show(undefined)} />}
      <section className="panel task-filter" aria-label="Work by role and stage">
        <div className="task-teams">
          <strong>Work by role</strong>
          <select
            aria-label="Responsible team"
            value={team}
            onChange={(e) =>
              change({ team: e.target.value, owner: '', status: '', wait: '', clock: '' })
            }
          >
            <option value="">All teams</option>
            {Object.entries(teamNames).map(([value, name]) => (
              <option key={value} value={value}>
                {name} · {cohort.filter((r) => matches(r, value, stage)).length}
              </option>
            ))}
          </select>
          {data.role === 'observer' ? (
            <span>Observer · Read only</span>
          ) : (
            data.role !== 'sandbox' && (
              <button
                className="claim-button"
                aria-pressed={team === data.role}
                onClick={() =>
                  change({
                    team: data.role,
                    stage: '',
                    owner: '',
                    status: '',
                    wait: '',
                    clock: '',
                    search: '',
                    reason: '',
                  })
                }
              >
                My team · {roleLabel(data.role)}
              </button>
            )
          )}
        </div>
        <div className="task-stages" role="group" aria-label="Flow stage">
          {['', ...phases].map((value) => (
            <button
              key={value}
              aria-pressed={stage === value}
              onClick={() => change({ stage: value, status: '', owner: '', wait: '', clock: '' })}
            >
              {value || 'All stages'} <b>{cohort.filter((r) => matches(r, team, value)).length}</b>
            </button>
          ))}
        </div>
      </section>
      <div className="cards">
        {names.map((name, i) => (
          <button
            key={name}
            className={'card tone' + i}
            aria-pressed={status === name}
            onClick={() => change({ status: status === name ? '' : name, owner: '', wait: '' })}
          >
            <span className="tile">
              <Icon name={icons[i]!} />
            </span>
            <span>
              {name}
              <b>{scoped.filter((r) => group(r) === i).length}</b>
            </span>
          </button>
        ))}
      </div>
      {['benefits', 'pricing'].includes(data.role) && (
        <button
          className="link"
          onClick={() =>
            change({
              status: 'Escalated',
              team: '',
              stage: '',
              owner: data.role.toUpperCase(),
              wait: '',
              reason: '',
              search: '',
            })
          }
        >
          My {human(data.role.toUpperCase())} escalations ·{' '}
          {cohort.filter((r) => r.escalated && r.owner === data.role.toUpperCase()).length}
        </button>
      )}
      <section className="panel claim-list live-list">
        {escalations && (
          <div className="tools">
            <strong>Longest waiting first</strong>
            <select
              aria-label="Assigned role"
              value={owner}
              onChange={(e) => change({ owner: e.target.value })}
            >
              <option value="">All roles</option>
              <option value="PRICING">Pricing</option>
              <option value="BENEFITS">Benefits</option>
            </select>
            <WaitFilters clock={clock} wait={wait} change={change} />
          </div>
        )}
        <div className="tools">
          <h2>
            {status || 'All claims'} <em>{rows.length}</em>
          </h2>
          <input
            type="search"
            aria-label="Search claims"
            placeholder="Claim ID, member or receipt"
            value={search}
            onChange={(e) => change({ search: e.target.value })}
          />
          {(labels.length > 0 || employer) && (
            <select
              aria-label="Employer coverage"
              value={employer}
              onChange={(e) => change({ employer: e.target.value })}
            >
              <option value="">All employer groups</option>
              {Array.from(new Set([...labels, ...(employer ? [employer] : [])])).map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Review reason"
            value={reason}
            onChange={(e) => change({ reason: e.target.value })}
          >
            <option value="">All reasons</option>
            {Array.from(new Set(all.flatMap(reasons)))
              .sort()
              .map((k) => (
                <option key={k} value={k}>
                  {label(k)}
                </option>
              ))}
          </select>
          {(status || reason || search || employer || team || stage) && (
            <button className="link" onClick={() => set({})}>
              Clear filters
            </button>
          )}
        </div>
        {(labels.length > 0 || employer) && (
          <small>
            Employer groups reflect simulated enrollment on all service dates. Pricing stays tied to
            the original run.
          </small>
        )}
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {['Claim ID', 'Received', 'Submission', 'Billed', 'Status', 'Review reason'].map(
                  (h) => (
                    <th key={h}>{h}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.slice(page * 10, page * 10 + 10).map((r) => (
                <tr
                  key={r.id}
                  onClick={(e) => {
                    if (!(e.target as HTMLElement).closest('a,button'))
                      go(url(r), { state: origin });
                  }}
                >
                  <td>
                    <Link className="link" to={url(r)} state={origin}>
                      {r.id.slice(0, 8).toUpperCase()}
                    </Link>
                    <small>{r.member}</small>
                    {r.coverageLabel && <small>{r.coverageLabel}</small>}
                    {r.escalated && <EscalationWait timing={r} now={now} />}
                  </td>
                  <td data-field="Received">{stamp(r.at)}</td>
                  <td data-field="Submission">
                    {r.type === '837I' ? 'Institutional' : r.type ? 'Professional' : 'Invalid file'}
                    <small>{r.scenario.replaceAll('-', ' ')}</small>
                  </td>
                  <td data-field="Billed">{r.billed === null ? '—' : money(r.billed)}</td>
                  <td data-field="Status">
                    {r.returned
                      ? 'Returned'
                      : r.escalated
                        ? 'Escalated'
                        : (r.bankIssue ||
                              r.responseIssue ||
                              r.acknowledgmentIssue ||
                              r.referenceIssues?.length) &&
                            r.claim === 'REVIEW'
                          ? 'Review paused'
                          : human(r.payment === 'NONE' ? r.claim : r.payment)}
                    {tasks.get(r.id)!.map((t) => (
                      <small key={t.stage}>{taskLabel(t)}</small>
                    ))}
                  </td>
                  <td>
                    <ReviewBadge row={r} open={() => show(r)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length ? (
          <footer>
            {page * 10 + 1}–{Math.min(rows.length, page * 10 + 10)} of {rows.length} claims
            <button
              aria-label="Previous page"
              disabled={!page}
              onClick={() => change({ page: String(page - 1) })}
            >
              <Icon name="back" />
            </button>
            <button
              aria-label="Next page"
              disabled={(page + 1) * 10 >= rows.length}
              onClick={() => change({ page: String(page + 1) })}
            >
              <Icon name="next" />
            </button>
          </footer>
        ) : (
          <p className="empty">
            {!all.length ? (
              <Link to="/operations?tab=Tests">Start a synthetic run to populate the queue</Link>
            ) : (
              'No matching claims.'
            )}
          </p>
        )}
      </section>
    </div>
  );
}
