import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { queueTiming, type CaseRow } from '@rez-claims/contracts';
import { claimTasks, reviewAssignment, teamNames, phases } from './claimTasks.js';
import { reasons, label } from './ReviewReason.js';
import { savedAlertSettings } from './AlertPanel.js';
import './queueAging.css';

function elapsed(ms: number | null) {
  if (ms === null) return 'Unknown';
  const minutes = Math.floor(ms / 60000);
  return minutes < 1
    ? 'Under 1 min'
    : minutes < 60
      ? minutes + ' min'
      : minutes < 1440
        ? Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm'
        : Math.floor(minutes / 1440) + 'd ' + Math.floor((minutes % 1440) / 60) + 'h';
}
function returned(row: CaseRow) {
  return !row.escalated && row.owner === 'REVIEWER' && row.reviewerReturnedAt !== undefined;
}

function stamp(iso?: string | null) {
  const date = Date.parse(iso ?? '');
  return Number.isFinite(date) ? new Date(date).toISOString().replace('T', ' ').replace('Z', '') : 'Unavailable';
}

function MilestoneClocks({row, now}: {row: CaseRow; now: number}) {
  const m = row.milestones;
  if (!m) return null;
  function interval(label: string, start?: string | null, end?: string | null, open = false) {
    const a = Date.parse(start ?? '');
    const b = end ? Date.parse(end) : open ? now : NaN;
    const valid = a >= Date.parse(row.at) && b >= a && b <= now;
    return <div><dt>{label}</dt><dd>{valid ? elapsed(b-a) + (end ? '' : ' elapsed') : 'Verify timing'}</dd></div>;
  }
  return <>
    {interval('Receipt to approval', row.at, row.approvedAt)}
    {interval('Approval to payment initiation', row.approvedAt, m.initiated,
      row.payment === 'NONE' || row.payment === 'RESERVED')}
    {m.initiated && interval('Initiation to settlement',m.initiated,m.settled,row.payment === 'INITIATED')}
    {m.published && interval('835 sent to response',m.published,m.responded,
      !row.responseIssue && !['ACKNOWLEDGED','REJECTED'].includes(row.remit))}
    {row.auditReferredAt && !row.returned && row.approvalAuditIssue &&
      interval('Operations follow-up',row.auditReferredAt,undefined,true)}
  </>;
}

function timingIssue(row: CaseRow, timing: ReturnType<typeof queueTiming>) {
  if (timing.age === null) return 'Receipt time is missing or in the future.';
  if (timing.disputed) return 'Review started before receipt. Verify the original events.';
  if (row.estimatedReviewStart) return 'Estimated from run start · Review event missing';
  if (timing.review === null) return 'Review time is missing or in the future.';
  if ((row.escalated || returned(row)) && timing.team === null)
    return 'Verify the assignment and return sequence in the audit trail.';
}

export function QueueAging({ rows }: { rows: CaseRow[] }) {
  const [team, setTeam] = useState(''),
    [reason, setReason] = useState(''),
    [stage, setStage] = useState(''),
    [incomplete, showIncomplete] = useState(false),
    [late, showLate] = useState(false),
    [count, show] = useState(5);
  // Advance elapsed time without reloading the claims feed or losing filters.
  const [, refresh] = useState(0);
  useEffect(() => {
    const update = () => refresh((value) => value + 1);
    const timer = window.setInterval(update, 60000);
    window.addEventListener('focus', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
    };
  }, []);
  const threshold = Number(savedAlertSettings().review);
  const now = Date.now();
  const teamCounts = new Map<string, number>();
  const options = new Set<string>();
  const items = rows
    .flatMap((row) => {
      const timing = queueTiming(row, now, threshold);
      const assignment = reviewAssignment(row);
      const work = claimTasks(row);
      const ownsReview = (t: typeof work[number]) =>
        !!assignment && t.team === assignment.team && t.stage === assignment.stage;
      if (assignment && !work.some(ownsReview)) work.push(assignment);
      const active = work.filter(t => t.team && (!stage || stage === t.stage));
      if (!active.length) return [];
      // Filter on the reviewer-facing label so aliases share a single option.
      const labels = [...new Set(reasons(row).map(label))];
      for (const name of labels) options.add(name);
      if (reason && !labels.includes(reason)) return [];
      const matching = active.filter(t => !team || team === t.team);
      const reviewing = matching.some(ownsReview);
      // One claim may involve multiple teams. Only the review owner
      // inherits the deadline, even when a second team has a blocking task.
      const issue = timingIssue(row, timing);
      const filtered = active.filter(t => (!late || (timing.overdue && ownsReview(t))) &&
        (!incomplete || (issue && ownsReview(t))));
      for (const owner of new Set(filtered.map(t => t.team!)))
        teamCounts.set(owner, (teamCounts.get(owner) ?? 0) + 1);
      const tasks = late || incomplete ? filtered.filter(t => !team || team === t.team) : matching;
      return matching.length ? [{ row, labels, timing, tasks, reviewing, issue: reviewing ? issue : undefined, due: reviewing && !!timing.overdue }] : [];
    })
    .sort(
      (a, b) =>
        Number(b.due) - Number(a.due) ||
        (a.due && b.due ? (b.timing.review ?? -1) - (a.timing.review ?? -1) : 0) ||
        (b.timing.age ?? -1) - (a.timing.age ?? -1) ||
        a.row.id.localeCompare(b.row.id),
    );
  const overdue = items.filter((i) => i.due);
  const unverified = overdue.filter(i => i.timing.disputed || i.row.estimatedReviewStart).length;
  const selected = late ? overdue : items;
  const unknown = selected.filter(i => i.issue);
  const visible = incomplete ? unknown : selected;
  return (
    <section className="panel queue-aging" aria-label="Queue aging">
      <div className="tools">
        <h2>Queue aging</h2>
        <strong>
          {items.length} open · {overdue.length - unverified} overdue for review
          {unverified > 0 && <> · {unverified} overdue {unverified === 1 ? 'alert needs' : 'alerts need'} verification</>}
        </strong>
      </div>
      <p>
        Review is overdue after {threshold % 60 ? threshold + ' min' : threshold / 60 + ' hours'}{' '}
        from the first review event. Transfers reset team wait only. Other stages use separate
        alerts.
      </p>
      {(unknown.length > 0 || incomplete) && (
        <div className="aging-gaps">
          <span role="status">{unknown.length} with incomplete timing. Check the audit trail.</span>
          <button type="button" className="claim-button" aria-pressed={incomplete}
            onClick={() => { showIncomplete(!incomplete); show(5); }}>
            Incomplete timing only
          </button>
        </div>
      )}
      <div className="op-fields">
        <label>
          Responsible team
          <select
            value={team}
            onChange={(e) => {
              setTeam(e.target.value);
              show(5);
            }}
          >
            <option value="">All teams</option>
            {Object.entries(teamNames).map(([k, v]) => (
              <option key={k} value={k}>
                {v} · {teamCounts.get(k) ?? 0}
              </option>
            ))}
          </select>
        </label>
        <label>
          Work stage
          <select
            value={stage}
            onChange={(e) => {
              setStage(e.target.value);
              show(5);
            }}
          >
            <option value="">All open stages</option>
            {phases
              .filter((s) => s !== 'Complete')
              .map((s) => (
                <option key={s}>{s}</option>
              ))}
          </select>
        </label>
        <label>
          Exception reason
          <select value={reason} onChange={(event) => { setReason(event.target.value); show(5); }}>
            <option value="">All reasons</option>
            {reason && !options.has(reason) && <option value={reason}>{reason} · 0</option>}
            {[...options].sort().map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        <button
          className="claim-button"
          aria-pressed={late}
          onClick={() => {
            showLate(!late);
            show(5);
          }}
        >
          Overdue reviews only
        </button>
      </div>
      {!visible.length && <p role="status">No matching work.</p>}
      {visible.slice(0, count).map(({ row, labels, timing, tasks, reviewing, issue }) => (
        <div className="aging-row" key={row.id}>
          <div>
            {tasks.map((t) => (
              <div key={t.stage + t.title}>
                <strong>
                  {teamNames[t.team!]} · {t.stage}
                </strong>
                <div>{t.title}</div>
              </div>
            ))}
            <small>{labels.join(' · ')}</small>
          </div>
          <div>
            Claim age · {elapsed(timing.age)}
            {reviewing && returned(row) && <div>Reviewer wait since return · {elapsed(timing.team)}</div>}
            {reviewing && row.escalated && (
              <div>
                {row.owner === 'PRICING'
                  ? 'Pricing'
                  : row.owner === 'BENEFITS'
                    ? 'Benefits'
                    : 'Reviewer'}{' '}
                wait · {elapsed(timing.team)}
              </div>
            )}
            {reviewing && (
              <div data-late={!!timing.overdue}>
                {timing.disputed || (row.estimatedReviewStart && timing.overdue)
                  ? (timing.overdue ? 'Overdue alert · Verify timing' : 'Review age · Unknown')
                  : (timing.overdue ? 'Review overdue' : 'Review age') + ' · ' + elapsed(timing.review)}
                {issue && <div>{issue}</div>}
              </div>
            )}
          </div>
          <Link className="claim-button" to={'/runs?batch=' + row.batch + '&claim=' + row.id}>
            Claim {row.id.slice(0, 8).toUpperCase()}
          </Link>
          {(reviewing || row.milestones) && <details className="aging-evidence">
            <summary>Timing evidence · UTC</summary>
            <dl>
              <div><dt>Claim received</dt><dd>{stamp(row.at)}</dd></div>
              <MilestoneClocks row={row} now={now}/>
              {row.milestones && <>
                <div><dt>Approval</dt><dd>{stamp(row.approvedAt)}</dd></div>
                {Object.entries(row.milestones).map(([key,value])=>value && <div key={key}>
                  <dt>{{initiated:'Payment initiated',settled:'Settlement recorded',published:'835 sent',responded:'835 response'}[key]}</dt>
                  <dd>{stamp(value)}</dd>
                </div>)}
              </>}
              {reviewing && <><div><dt>{row.estimatedReviewStart ? 'Run start estimate' : 'First review event'}</dt>
                <dd>{stamp(row.reviewStartedAt)}</dd></div>
              {row.escalated && <div><dt>Escalated</dt><dd>{stamp(row.escalatedAt)}</dd></div>}
              {row.escalated && <div><dt>Team assigned</dt><dd>{stamp(row.teamSince)}</dd></div>}
              {returned(row) && <div><dt>Returned to reviewer</dt><dd>{stamp(row.reviewerReturnedAt)}</dd></div>}
              {timing.review !== null && !row.estimatedReviewStart && <div>
                <dt>Review threshold</dt><dd>{stamp(new Date(now - timing.review + threshold * 60000).toISOString())}</dd>
              </div>}
              </>}
            </dl>
          </details>}
        </div>
      ))}
      {visible.length > count && (
        <button className="claim-button" onClick={() => show(count + 10)}>
          Show more · {visible.length - count} remaining
        </button>
      )}
    </section>
  );
}
