import type { CaseRow, Operator } from '@rez-claims/contracts';
import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { QueueNavigation } from './queueNavigation.js';
import { claimTasks } from './claimTasks.js';

const teamViews = ['All teams', 'Integration', 'Operations', 'Benefits', 'Claims Review', 'Finance'] as const;
export type TeamView = typeof teamViews[number];

const tools = [
  ['Operations', ['Overview', 'Exceptions', 'Reports']],
  ['Benefits & Claims', ['Benefits', 'Patients']],
  ['Finance', ['Payments']],
  ['Activity', ['Activity']],
  ['Pipeline', ['Claims', 'Files']],
  ['Settings', ['Settings', 'Audit', 'Reference data', 'Employers', 'Access', 'Tests']],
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

const queue = (team: TeamView) => ({ tab: 'Claims', view: team });
function workspaces(view?: TeamView) {
  return {
    Operations: { tab: 'Overview', view: 'All teams' },
    Integration: queue('Integration'),
    'Benefits & Claims': queue(view === 'Benefits' ? 'Benefits' : 'Claims Review'),
    Finance: { tab: 'Payments', view: 'Finance' },
    Settings: { tab: 'Settings', view: 'All teams' },
  };
}
type Area = keyof ReturnType<typeof workspaces> | 'Activity' | 'Pipeline';
function area(view: TeamView, tab: string, connectionPage?: boolean): Area {
  if (connectionPage) return view === 'Integration' ? 'Integration' : 'Finance';
  if (view === 'Integration' && ['Claims', 'Exceptions'].includes(tab)) return 'Integration';
  if (['Settings', 'Audit', 'Access', 'Tests', 'Reference data', 'Employers'].includes(tab)) return 'Settings';
  if (tab === 'Activity') return 'Activity';
  if (tab === 'Files' || (tab === 'Claims' && view === 'All teams')) return 'Pipeline';
  if (tab === 'Payments' || (view === 'Finance' && ['Claims', 'Reports', 'Exceptions'].includes(tab))) return 'Finance';
  if (['Benefits', 'Patients'].includes(tab) ||
      (['Claims', 'Exceptions'].includes(tab) && ['Benefits', 'Claims Review'].includes(view))) return 'Benefits & Claims';
  return 'Operations';
}

export type WorkspaceState = { active: Area; view: TeamView; count?: number | undefined; reset: () => void };
export const WorkspaceContext = createContext<(state?: WorkspaceState) => void>(() => {});
export const DemoPreference = createContext({ visible: false, change: (_value: boolean) => {} });
const demoKey = 'rez-claims:show-demo';
export function useDemoPreference() {
  const [visible, setVisible] = useState(() => {
    try { return localStorage.getItem(demoKey) === 'on'; } catch { return false; }
  });
  return { visible, change(value: boolean) {
    setVisible(value);
    try { localStorage.setItem(demoKey, value ? 'on' : 'off'); } catch { /* Session only */ }
  }};
}
export function DemoSetting() {
  const demo = useContext(DemoPreference);
  return <label className="demo-preference">Show Demo in header
    <input type="checkbox" role="switch" checked={demo.visible} onChange={e => demo.change(e.target.checked)} />
  </label>;
}

export const pipelinePath = '/operations?tab=Claims&view=All+teams';

export function ReviewTabs({ active, reset }: {
  active: 'Pipeline' | 'Review queue' | 'Activity';
  reset?: () => void;
}) {
  const { back, reviewState } = useContext(QueueNavigation);
  const { search } = useLocation();
  const employer = new URLSearchParams(search).get('employer');
  function scoped(path: string) {
    const [base, query] = path.split('?');
    const params = new URLSearchParams(query);
    if (params.get('employer') !== employer) params.delete('page');
    if (employer) params.set('employer', employer);
    else params.delete('employer');
    return base + (params.size ? '?' + params : '');
  }
  return <nav className="review-tabs" aria-label="Review views">
    {Object.entries({ Pipeline: pipelinePath, 'Review queue': back, Activity: '/activity' })
      .map(([label, to]) => <Link key={label} to={scoped(to)} state={reviewState} onClick={reset}
        aria-current={active === label ? 'page' : undefined}>{label}</Link>)}
  </nav>;
}

export function WorkspaceLinks({ state, role }: { state?: WorkspaceState | undefined; role?: Operator | undefined }) {
  const location = useLocation();
  const { reviewState } = useContext(QueueNavigation);
  const [expanded, expand] = useState(false);
  useLayoutEffect(() => expand(false), [location.key]);
  const destinations = workspaces(state?.view ?? (role === 'benefits' ? 'Benefits' : undefined));
  const active = location.pathname === '/operations/intake' ? 'Pipeline' : state?.active;
  const review = active === 'Pipeline' || active === 'Activity' ||
    ['/review', '/activity', '/runs'].includes(location.pathname);
  return <>
    <Link to={pipelinePath} state={reviewState} onClick={state?.reset}
      aria-current={review ? 'location' : undefined}>Review</Link>
    <button className="workspace-menu" aria-expanded={expanded} aria-controls="workspaces"
      onClick={() => expand(!expanded)}>Workspaces</button>
    <div id="workspaces" className="workspace-tabs" data-open={expanded}>
      {Object.entries(destinations).map(([name, target]) =>
        <Link key={name} to={'/operations?' + new URLSearchParams(target)}
          onClick={() => { expand(false); state?.reset(); }} aria-current={name === active ? 'location' : undefined}
          aria-label={name} data-count={name === 'Integration' ? state?.count || undefined : undefined}>{name}</Link>)}
    </div>
  </>;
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
  const active = area(view, tab, connectionPage);
  const publish = useContext(WorkspaceContext);
  const resetRef = useRef(reset);
  useLayoutEffect(() => { resetRef.current = reset; });
  const count = stale ? undefined : counts.get('Integration');
  useLayoutEffect(() => {
    publish({ active, view, count, reset: () => resetRef.current() });
    return () => publish(undefined);
  }, [publish, active, view, count]);
  function target(section: string) {
    if (section === 'Pipeline') return new URLSearchParams(queue('All teams'));
    let team = view;
    if (section === 'Files' || section === 'Audit') team = 'All teams';
    if (section === 'Payments') team = 'Finance';
    if (section === 'Claims' && active === 'Benefits & Claims' && team !== 'Benefits') team = 'Claims Review';
    if (section === 'Claims' && active === 'Finance') team = 'Finance';
    return new URLSearchParams({ tab: section, view: team });
  }
  const title = (section: string) => {
    switch (section) {
      case 'Claims': return target(section).get('view') === 'All teams' ? 'Claim pipeline' : 'Team queue';
      case 'Benefits': return 'Plan rules';
      case 'Activity': return 'Recent activity';
      case 'Settings': return 'Configuration';
      default: return section;
    }
  };
  const options = (tabs: string[]) =>
    tabs.map(t => <option key={t} value={t}>{title(t)}</option>);
  const groups = tools.map(([label, items]) => {
    const entries = items.filter(t => visible.includes(t));
    return entries.length ? (
      <optgroup key={label} label={label}>
        {label === 'Pipeline' && entries.includes('Claims') && target('Claims').get('view') !== 'All teams' &&
          <option value="Pipeline">Claim pipeline</option>}
        {options(entries)}
      </optgroup>
    ) : null;
  });
  return (
    <nav className="operations-nav" aria-label="Operations">
      <div className="workspace-tools">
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
            {groups}
          </select>
        </label>
        <select className="operations-more" aria-label="More sections"
          value="" onChange={e => { reset(); navigate(target(e.target.value)); }}>
          <option value="" disabled>More tools</option>
          {groups}
        </select>
      </div>
    </nav>
  );
}
