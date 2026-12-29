import type { CaseRow, Operator } from '@rez-claims/contracts';
import { Link } from 'react-router-dom';
import { claimTasks } from './claimTasks.js';

// Only the most frequent destinations belong on the workspace bar.
const sections = {
  'All teams': ['Exceptions'],
  Integration: ['Files', 'Exceptions'],
  Operations: ['Exceptions', 'Reports'],
  Benefits: ['Benefits', 'Patients'],
  'Claims Review': ['Exceptions', 'Files'],
  Finance: ['Payments', 'Reports'],
};
const tools = [
  ['Claim processing', ['Files', 'Exceptions', 'Payments']],
  ['Coverage and rates', ['Patients', 'Employers', 'Benefits', 'Reference data']],
  ['Reporting and audit', ['Reports', 'Audit']],
  ['Administration', ['Settings', 'Access', 'Tests']],
] as const;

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
  const primary = ['Overview', 'Claims', ...sections[view], 'Audit'].filter(t => visible.includes(t));
  const more = visible.filter(t => !primary.includes(t));
  const destination = (section: string, team = view) =>
    new URLSearchParams({ tab: section, view: team });
  function select(section: string, team = view) {
    reset();
    navigate(destination(section, team));
  }
  const title = (section: string) => {
    switch (section) {
      case 'Overview': return 'Pipeline';
      case 'Claims': return view === 'All teams' ? 'All claims' : 'Team queue';
      case 'Benefits': return 'Plan rules';
      default: return section;
    }
  };
  const options = (tabs: string[]) =>
    tabs.map(t => <option key={t} value={t}>{title(t)}</option>);
  const groups = tools.map(([label, items]) => {
    const entries = items.filter(t => more.includes(t));
    return entries.length ? <optgroup key={label} label={label}>{options(entries)}</optgroup> : null;
  });
  return (
    <nav className="operations-nav" aria-label="Operations">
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
      <label className="section-view">
        Workspace
        <select className="operation-picker" aria-label="Operations section"
          value={visible.includes(tab) ? tab : ''} onChange={e => select(e.target.value)}>
          <option value="" disabled>Choose section</option>
          <optgroup label={view}>{options(primary)}</optgroup>
          {groups}
        </select>
      </label>
      {primary.map(t => (
        <Link key={t} to={'/operations?' + destination(t)} onClick={reset}
          aria-current={t === tab ? 'page' : undefined}>
          {title(t)}
        </Link>
      ))}
      {!!more.length && (
        <select className="operations-more" data-active={more.includes(tab)} aria-label="More sections"
          value={more.includes(tab) ? tab : ''} onChange={e => select(e.target.value)}>
          <option value="" disabled>Tools</option>
          {groups}
        </select>
      )}
    </nav>
  );
}
