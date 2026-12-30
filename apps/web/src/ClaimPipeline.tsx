import type { CaseRow } from '@rez-claims/contracts';
import { claimTasks, teamNames } from './claimTasks.js';
import { taskView } from './OperationsTeams.js';
import { reasons, label, human } from './ReviewReason.js';

const states = ['In progress', 'On hold', 'Escalated', 'Rejected', 'Complete'] as const;
type State = typeof states[number];

export function pipelineEntry(row: CaseRow, tasks = claimTasks(row)) {
  const issues = reasons(row).filter(reason => reason !== 'Escalated');
  const state: State = row.escalated ? 'Escalated'
    : row.claim === 'REJECTED' ? 'Rejected'
    : tasks.some(t => t.setup) || row.claim === 'HELD' || issues.length > 0 ? 'On hold'
    : tasks.every(task => task.stage === 'Complete') && tasks.length > 0 ? 'Complete'
    : 'In progress';
  const assigned = row.owner && !tasks.some(t => t.team?.toUpperCase() === row.owner)
    && (row.escalated || row.claim === 'HELD') ? human(row.owner) : null;
  return { state, tasks, assigned, reason: issues[0] ? label(issues[0]) : null };
}

export function PipelineFilters({ entries, selected, choose }: {
  entries: Map<string, ReturnType<typeof pipelineEntry>>;
  selected: string;
  choose: (state: string) => void;
}) {
  const counts = new Map<string, number>();
  for (const { state } of entries.values()) counts.set(state, (counts.get(state) ?? 0) + 1);
  return (
    <div role="group" aria-label="Pipeline status" className="pipeline-status">
      {['', ...states].map(state => {
        const total = state ? counts.get(state) ?? 0 : entries.size;
        return (
        <button key={state} type="button" aria-pressed={selected === state}
          onClick={() => choose(state)}>
          <span>{state || 'All claims'}</span>
          <b>{total}</b>
          <span aria-hidden="true" className="status-meter"><span style={{ width: entries.size ? (100 * total / entries.size) + '%' : '0%' }} /></span>
        </button>
        );
      })}
    </div>
  );
}

export function PipelineWork({ entry }: { entry: ReturnType<typeof pipelineEntry> }) {
  return <>
    {entry.assigned && <span className="claim-event-work">Assigned to {entry.assigned}</span>}
    {entry.tasks.map(task => <span className="claim-event-work" key={task.stage + task.title}>
      {task.team && <b>{taskView(task) === 'Integration' ? 'Integration' : teamNames[task.team]}</b>}
      {task.team && ' · ' + task.stage + ' · '}{task.title}
    </span>)}
    {entry.state === 'Escalated' && entry.reason && <span className="claim-event-meta">{entry.reason}</span>}
  </>;
}
