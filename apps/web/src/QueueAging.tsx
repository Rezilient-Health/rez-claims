import { useState } from 'react';
import { Link } from 'react-router-dom';
import { queueTiming, type CaseRow } from '@rez-claims/contracts';
import { claimTasks, teamNames, phases } from './claimTasks.js';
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
  const threshold = Number(savedAlertSettings().review);
  const now = Date.now();
  const items = rows
    .flatMap((row) => {
      const timing = queueTiming(row, now, threshold);
      const tasks = claimTasks(row).filter(
        (t) => t.team && (!team || team === t.team) && (!stage || stage === t.stage),
      );
      return tasks.length ? [{ row, timing, tasks }] : [];
    })
    .sort(
      (a, b) =>
        Number(!!b.timing.overdue) - Number(!!a.timing.overdue) ||
        (b.timing.age ?? -1) - (a.timing.age ?? -1),
    );
  const overdue = items.filter((i) => i.timing.overdue);
  const visible = late ? overdue : items;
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
        from intake, including transfers. Other stages use separate alerts.
      </p>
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
                {v}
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
      {visible.slice(0, count).map(({ row, timing, tasks }) => (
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
            {row.escalated && <div>Team wait · {elapsed(timing.team)}</div>}
            {['HELD', 'REVIEW'].includes(row.claim) && (
              <div data-late={!!timing.overdue}>
                {timing.overdue ? 'Review overdue' : 'Review age'} · {elapsed(timing.review)}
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
