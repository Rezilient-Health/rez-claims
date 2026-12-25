import type { CaseRow, Operator } from '@rez-claims/contracts';
import { Link } from 'react-router-dom';
import { claimTasks } from './claimTasks.js';

const sections = {
  'All teams': ['Claims', 'Files', 'Exceptions', 'Payments', 'Reports'],
  Integration: ['Files', 'Claims', 'Exceptions', 'Tests', 'Settings'],
  Operations: ['Exceptions', 'Claims', 'Patients', 'Employers', 'Audit', 'Access'],
  Benefits: ['Claims', 'Exceptions', 'Benefits', 'Reference data', 'Reports'],
  'Claims Review': ['Claims', 'Exceptions', 'Files', 'Reference data', 'Reports'],
  Finance: ['Payments', 'Claims', 'Exceptions', 'Reference data', 'Reports'],
};
export type TeamView = keyof typeof sections;
export const teamViews = Object.keys(sections) as TeamView[];

export function teamView(role: Operator, requested: string | null): TeamView {
  if (requested && Object.hasOwn(sections, requested)) return requested as TeamView;
  switch (role) {
    case 'reviewer': return 'Claims Review';
    case 'pricing':
    case 'finance': return 'Finance';
    case 'benefits': return 'Benefits';
    case 'admin': return 'Operations';
    default: return 'All teams';
  }
}

// Team views organize existing tasks. They never change ownership or grant permissions.
export function taskView(task: ReturnType<typeof claimTasks>[number]): TeamView | null {
  switch (task.team) {
    case 'pricing':
    case 'finance': return 'Finance';
    case 'reviewer': return 'Claims Review';
    case 'benefits': return 'Benefits';
    case 'admin':
      return task.stage === 'Intake' || task.stage === 'Remittance' ? 'Integration' : 'Operations';
    default: return null;
  }
}

export function teamCounts(rows: CaseRow[]) {
  const counts = new Map<TeamView, number>();
  for (const row of rows) {
    for (const team of new Set(claimTasks(row).map(taskView)))
      if (team) counts.set(team, (counts.get(team) ?? 0) + 1);
  }
  return counts;
}

export function OperationsTeams({ view, tab, visible, reset, navigate, counts, stale, pendingTeam }: {
  view: TeamView;
  tab: string;
  visible: string[];
  reset: () => void;
  navigate: (params: URLSearchParams) => void;
  counts: Map<TeamView, number>;
  pendingTeam: TeamView | undefined;
  stale: boolean;
}) {
  const primary = ['Overview', ...sections[view]].filter(t => visible.includes(t));
  const more = visible.filter(t => !primary.includes(t));
  const destination = (section: string, team = view) =>
    new URLSearchParams({ tab: section, view: team });
  function select(section: string, team = view) {
    reset();
    navigate(destination(section, team));
  }
  const options = (tabs: string[]) => tabs.map(t => <option key={t}>{t}</option>);
  return (
    <nav className="demo-tabs operations-nav" aria-label="Operations">
      <label className="team-view">
        Team view
        <select value={view} onChange={e => select('Claims', e.target.value as TeamView)}>
          {teamViews.map(team => (
            <option key={team} value={team}>
              {team}{team !== 'All teams' && team !== pendingTeam && !stale ? ' · ' + (counts.get(team) ?? 0) : ''}
            </option>
          ))}
        </select>
      </label>
      <select className="operation-picker" aria-label="Operations section"
        value={visible.includes(tab) ? tab : ''} onChange={e => select(e.target.value)}>
        <option value="" disabled>Choose section</option>
        <optgroup label={view}>{options(primary)}</optgroup>
        {!!more.length && <optgroup label="More sections">{options(more)}</optgroup>}
      </select>
      {primary.map(t => (
        <Link key={t} to={'/operations?' + destination(t)} onClick={reset}
          aria-current={t === tab ? 'page' : undefined} className={t === tab ? 'active' : ''}>
          {t}
        </Link>
      ))}
      {!!more.length && (
        <select className="operations-more" aria-label="More sections"
          value={more.includes(tab) ? tab : ''} onChange={e => select(e.target.value)}>
          <option value="" disabled>More sections</option>
          {options(more)}
        </select>
      )}
    </nav>
  );
}
