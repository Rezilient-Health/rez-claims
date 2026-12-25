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
export function QueueAging({ rows }: { rows: CaseRow[] }) {
  const [team, setTeam] = useState(''),
    [stage, setStage] = useState(''),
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
  const items = rows
    .flatMap((row) => {
      const timing = queueTiming(row, now, threshold);
      const assignment = reviewAssignment(row);
      const work = claimTasks(row);
      const ownsReview = (t: typeof work[number]) =>
        !!assignment && t.team === assignment.team && t.stage === assignment.stage;
      if (assignment && !work.some(ownsReview)) work.push(assignment);
      const active = work.filter(t => t.team && (!stage || stage === t.stage));
      const matching = active.filter(t => !team || team === t.team);
      const reviewing = matching.some(ownsReview);
      // One claim may involve multiple teams. Only the review owner
      // inherits the deadline, even when a second team has a blocking task.
      const filtered = late ? active.filter(t => timing.overdue && ownsReview(t)) : active;
      for (const owner of new Set(filtered.map(t => t.team!)))
        teamCounts.set(owner, (teamCounts.get(owner) ?? 0) + 1);
      const tasks = late ? filtered.filter(t => !team || team === t.team) : matching;
      return matching.length ? [{ row, timing, tasks, reviewing, due: reviewing && !!timing.overdue }] : [];
    })
    .sort(
      (a, b) =>
        Number(b.due) - Number(a.due) ||
        (a.due && b.due ? b.timing.review! - a.timing.review! : 0) ||
        (b.timing.age ?? -1) - (a.timing.age ?? -1) ||
        a.row.id.localeCompare(b.row.id),
    );
  const overdue = items.filter((i) => i.due);
  const visible = late ? overdue : items;
  const returned = (row: CaseRow) =>
    !row.escalated && row.owner === 'REVIEWER' && row.reviewerReturnedAt !== undefined;
  const unknown = visible.filter(
    ({ row, timing, reviewing }) => reviewing && (
      timing.review === null || row.estimatedReviewStart ||
      ((row.escalated || returned(row)) && timing.team === null)),
  ).length;
  return (
    <section className="panel queue-aging" aria-label="Queue aging">
      <div className="tools">
        <h2>Queue aging</h2>
        <strong>
          {items.length} open · {overdue.length} overdue for review
        </strong>
      </div>
      <p>
        Review is overdue after {threshold % 60 ? threshold + ' min' : threshold / 60 + ' hours'}{' '}
        from the first review event. Transfers reset team wait only. Other stages use separate
        alerts.
      </p>
      {unknown > 0 && (
        <p role="status">
          {unknown} with incomplete timing. Check the audit trail for missing or out-of-order review and
          handoff dates.
        </p>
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
      {visible.slice(0, count).map(({ row, timing, tasks, reviewing }) => (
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
            <small>{reasons(row).map(label).join(' · ')}</small>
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
                {timing.overdue ? 'Review overdue' : 'Review age'} · {elapsed(timing.review)}
                {row.estimatedReviewStart && <div>Estimated from run start · Review event missing</div>}
              </div>
            )}
          </div>
          <Link className="claim-button" to={'/runs?batch=' + row.batch + '&claim=' + row.id}>
            Claim {row.id.slice(0, 8).toUpperCase()}
          </Link>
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
