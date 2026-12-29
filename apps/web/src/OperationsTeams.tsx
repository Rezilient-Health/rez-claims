import type { CaseRow, Operator } from '@rez-claims/contracts';
import { Link } from 'react-router-dom';
import { claimTasks } from './claimTasks.js';

const teamViews = ['All teams', 'Integration', 'Operations', 'Benefits', 'Claims Review', 'Finance'] as const;
export type TeamView = typeof teamViews[number];

const tools = [
  ['Claim processing', ['Overview', 'Claims', 'Files', 'Exceptions', 'Payments']],
  ['Coverage and rates', ['Patients', 'Employers', 'Benefits', 'Reference data']],
  ['Reporting and audit', ['Reports', 'Audit']],
  ['Administration', ['Settings', 'Access', 'Tests']],
] as const;

export function teamView(role: Operator, requested: string | null): TeamView {
  const match = teamViews.find(team => team === requested);
  if (match) return match;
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
      return task.setup || task.stage === 'Intake' || task.stage === 'Remittance' ? 'Integration' : 'Operations';
    default: return null;
  }
}

export function teamCounts(rows: CaseRow[], tasks: (row: CaseRow) => ReturnType<typeof claimTasks> = claimTasks) {
  const counts = new Map<TeamView, number>();
  for (const row of rows) {
    for (const team of new Set(tasks(row).map(taskView)))
      if (team) counts.set(team, (counts.get(team) ?? 0) + 1);
  }
  return counts;
}

export function OperationsTeams({ connectionPage, view, tab, visible, reset, navigate, counts, stale, pendingTeam }: {
  connectionPage?: boolean;
  view: TeamView;
  tab: string;
  visible: string[];
  reset: () => void;
  navigate: (params: URLSearchParams) => void;
  counts: Map<TeamView, number>;
  pendingTeam: TeamView | undefined;
  stale: boolean;
}) {
  const queue = (team: TeamView) => ({ tab: 'Claims', view: team });
  const destinations = {
    Operations: { tab: 'Overview', view: 'All teams' },
    Integration: queue('Integration'),
    'Benefits & Claims': queue(view === 'Benefits' ? 'Benefits' : 'Claims Review'),
    Finance: { tab: 'Payments', view: 'Finance' },
    Activity: { tab: 'Activity', view: 'All teams' },
    Pipeline: queue('All teams'),
    Settings: { tab: 'Settings', view: 'All teams' },
  };
  type Area = keyof typeof destinations;
  function area(): Area {
    if (connectionPage) return view === 'Integration' ? 'Integration' : 'Finance';
    if (view === 'Integration' && ['Claims', 'Files', 'Exceptions'].includes(tab)) return 'Integration';
    if (['Settings', 'Access', 'Tests', 'Reference data', 'Employers'].includes(tab)) return 'Settings';
    if (['Activity', 'Audit'].includes(tab)) return 'Activity';
    if (tab === 'Claims' && view === 'All teams') return 'Pipeline';
    if (tab === 'Payments' || (view === 'Finance' && ['Claims', 'Reports', 'Exceptions'].includes(tab))) return 'Finance';
    if (['Benefits', 'Patients'].includes(tab) ||
        (['Claims', 'Exceptions'].includes(tab) && ['Benefits', 'Claims Review'].includes(view))) return 'Benefits & Claims';
    return 'Operations';
  }
  const active = area();
  const menus: Record<Area, string[]> = {
    Operations: ['Overview', 'Claims', 'Files', 'Exceptions', 'Reports'],
    Integration: ['Claims', 'Files', 'Exceptions'],
    'Benefits & Claims': ['Claims', 'Benefits', 'Patients', 'Exceptions'],
    Finance: ['Payments', 'Claims', 'Reports'],
    Activity: ['Activity', 'Audit'],
    Pipeline: ['Claims'],
    Settings: ['Settings', 'Reference data', 'Employers', 'Access', 'Tests'],
  };
  const primary = menus[active].filter(t => visible.includes(t));
  const more = visible.filter(t => !primary.includes(t));
  function target(section: string) {
    let team = view;
    if (section === 'Payments') team = 'Finance';
    if (section === 'Claims' && active === 'Benefits & Claims' && team !== 'Benefits') team = 'Claims Review';
    if (section === 'Claims' && active === 'Finance') team = 'Finance';
    return new URLSearchParams({ tab: section, view: team });
  }
  const title = (section: string) => {
    switch (section) {
      case 'Claims': return target(section).get('view') === 'All teams' ? 'All claims' : 'Team queue';
      case 'Benefits': return 'Plan rules';
      case 'Activity': return 'Recent activity';
      case 'Settings': return 'Configuration';
      default: return section;
    }
  };
  const options = (tabs: string[]) =>
    tabs.map(t => <option key={t} value={t}>{title(t)}</option>);
  const groups = [...tools, ['History', ['Activity']] as const].map(([label, items]) => {
    const entries = items.filter(t => more.includes(t));
    return entries.length ? <optgroup key={label} label={label}>{options(entries)}</optgroup> : null;
  });
  return (
    <nav className="operations-nav" aria-label="Operations">
      <div className="workspace-tabs">
        {(Object.keys(destinations) as Area[]).map(name =>
          <Link key={name} to={'/operations?' + new URLSearchParams(destinations[name])}
            onClick={reset} aria-current={name === active ? 'location' : undefined}
            aria-label={name} data-count={name === 'Integration' && !stale && counts.get('Integration') ? counts.get('Integration') : undefined}>{name}</Link>)}
      </div>
      {!connectionPage && <div className="workspace-tools">
        <label className="team-view">
          Team view
          <select value={view} onChange={e => { reset(); navigate(new URLSearchParams(queue(e.target.value as TeamView))); }}>
            {teamViews.map(team => (
              <option key={team} value={team}>
                {team}{team !== 'All teams' && team !== pendingTeam && !stale ? ' · ' + (counts.get(team) ?? 0) : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="section-view">
          Section
          <select className="operation-picker" aria-label="Operations section"
            value={visible.includes(tab) ? tab : ''} onChange={e => { reset(); navigate(target(e.target.value)); }}>
            <option value="" disabled>Choose section</option>
            <optgroup label={active}>{options(primary)}</optgroup>
            {groups}
          </select>
        </label>
        {primary.map(t => (
          <Link key={t} to={'/operations?' + target(t)} onClick={reset}
            aria-current={t === tab ? 'page' : undefined}>{title(t)}</Link>
        ))}
        <select className="operations-more" aria-label="More sections"
          value="" onChange={e => { reset(); navigate(target(e.target.value)); }}>
          <option value="" disabled>More tools</option>
          {groups}
        </select>
      </div>}
    </nav>
  );
}
