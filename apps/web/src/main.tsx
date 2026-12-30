import { pipelinePath, ReviewTabs, DemoPreference, useDemoPreference, WorkspaceContext, WorkspaceLinks, type WorkspaceState } from './OperationsTeams.js';
import { ScheduleEnabled, SchedulePanel } from './SchedulePanel.js';
import { QueueNavigation, queueNavigation } from './queueNavigation.js';
import { WorkspaceEvidence, WorkspaceSubmit } from './commandAccess.js';
import { allowed, commandWorkspace, type Operator } from '@rez-claims/contracts';
import { SignInRequired, EmployeeSession, employeeSession, useEmployeeSession } from './EmployeeSession.js';
import { Queue } from './Queue.js';
import { Operations, type ClaimsPosition } from './Operations.js';
import { LocalRunPage } from './LocalRunPage.js';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  BrowserRouter,
  Navigate,
  useLocation,
  NavLink,
  Outlet,
  Route,
  Routes,
  useMatch,
} from 'react-router-dom';
import { Demo } from './Demo.js';
import { Intake } from './Intake.js';
import { Icon } from './Icon.js';
import './style.css';
import './mobile.css';
import './claimActions.css';

const client = new QueryClient();

function DemoStart() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const pipeline = ['view', 'review', 'claim'].some((k) => params.has(k));
  return <Navigate replace to={(pipeline ? '/demo/pipeline' : '/demo/queue') + search} />;
}
function DemoLayout() {
  const flow = useMatch('/demo/flow');
  const { state } = useLocation();
  return (
    <main>
      <div className="eyebrow">
        WakeMed <span>/</span> Synthetic data
      </div>
      <h1>Demo</h1>
      <nav className="demo-tabs" aria-label="Demo pages">
        <NavLink
          className={({ isActive }) => (isActive || flow ? 'active' : '')}
          to="/demo/queue"
          state={state}
        >
          <Icon name="queue" /> Review queue
        </NavLink>
        <NavLink to="/demo/pipeline">
          <Icon name="file" /> Pipeline
        </NavLink>
        <NavLink to="/demo/intake">
          <Icon name="file" /> File intake
        </NavLink>
        <NavLink to="/demo/activity">
          <Icon name="history" />
          Activity
        </NavLink>
      </nav>
      <Outlet />
    </main>
  );
}

function ReviewHome({ role }: { role: Operator | null | undefined }) {
  const activity = useMatch('/activity');
  return (
    <main>
      <div className="row run-heading">
        <h1>Review</h1>
        <ReviewTabs active={activity ? 'Activity' : 'Review queue'} />
      </div>
      <Queue activity={!!activity} role={role} />
    </main>
  );
}

function ScopedWorkspace({
  children,
  scope,
  onRejected,
}: {
  children: ReactNode;
  scope: string | undefined;
  onRejected: (reason: 'read' | 'action') => void;
}) {
  const [queries] = useState(() => new QueryClient());
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  async function request(path: string, options: RequestInit, reason: 'read' | 'action') {
    if (!active.current || !scope) throw Error('Employee workspace unavailable');
    const headers = new Headers(options.headers);
    headers.set('X-Claims-Workspace', scope);
    const response = await fetch(path, { ...options, headers });
    // A late response from a previous workspace must not reset a new review.
    if (!active.current) throw Error('Workspace closed. Check the action history.');
    if (response.status === 401 && !options.signal?.aborted) onRejected(reason);
    return response;
  }
  const evidence = {
    read: (path: string, options: RequestInit = {}) =>
      request(path, { ...options, cache: 'no-store' }, 'read'),
    async confirm(signal: AbortSignal) {
      // The session may have changed after the server sent the file, before
      // the browser finished receiving it. Never release a file on a failed check.
      signal.throwIfAborted();
      if (!active.current || !scope) throw Error('Workspace closed');
      const response = await fetch('/api/session', { signal, cache: 'no-store' });
      const latest = response.ok ? employeeSession.parse(await response.json()) : null;
      signal.throwIfAborted();
      if (!active.current) throw Error('Workspace closed');
      if (
        !latest?.role ||
        commandWorkspace(latest.role, latest.workspaceKey) !== scope ||
        (latest.expiresAt !== null && latest.expiresAt <= Date.now())
      ) {
        if (response.ok || response.status === 401) onRejected('read');
        throw Error('Employee access unverified');
      }
    },
  };
  return (
    <WorkspaceSubmit.Provider value={(path, options) => request(path, options, 'action')}>
      <WorkspaceEvidence.Provider value={evidence}>
        <QueryClientProvider client={queries}>{children}</QueryClientProvider>
      </WorkspaceEvidence.Provider>
    </WorkspaceSubmit.Provider>
  );
}

function Workspace() {
  const [interrupted, interrupt] = useState<'read' | 'action' | null>(null);
  const location = useLocation();
  const demo = useMatch('/demo/*');
  const publicDemo = !!demo;
  const preference = useDemoPreference();
  const [navigation, setNavigation] = useState<WorkspaceState>();
  const session = useEmployeeSession(!publicDemo);
  const workspace = publicDemo
    ? 'demo'
    : JSON.stringify([
        session.data?.mode,
        session.data?.role,
        session.data?.expiresAt,
        session.data?.workspaceKey,
      ]);
  const queue = queueNavigation(workspace, location);
  const claimsPosition = useRef<ClaimsPosition | null>(null);
  useLayoutEffect(() => { claimsPosition.current = null; }, [workspace]);
  const role = session.data?.role;
  const team = session.data && 'employeeTeam' in session.data && session.data.employeeTeam;
  const signIn = session.error instanceof SignInRequired;
  const scope = role && !publicDemo ? commandWorkspace(role, session.data?.workspaceKey) : undefined;
  useLayoutEffect(() => interrupt(null), [location.pathname]);
  return (
    <WorkspaceContext.Provider value={setNavigation}>
    <DemoPreference.Provider value={preference}>
    <QueueNavigation.Provider value={queue}>
      <header>
        <div className="bar">
          <div className="brand">
            <img src="/logoWhite.svg" alt="Rezilient" />
            <span>Claims</span>
          </div>
          {!team && !signIn && <nav aria-label="Main">
            <WorkspaceLinks state={navigation} role={role ?? undefined} />
            {preference.visible && <NavLink to="/demo">
              <Icon name="file" />
              Demo
            </NavLink>}
          </nav>}
          {!publicDemo && session.data && !session.isError && (
            <EmployeeSession
              key={session.data.workspaceKey ?? session.data.role}
              session={session.data}
            />
          )}
        </div>
      </header>
      {!publicDemo && interrupted && (
        <div className="session-interrupted" role="alert">
          <span>
            {interrupted === 'action'
              ? 'Access changed. The action was declined. Review the current status before submitting again.'
              : 'Access changed. Open the record again to review it in your current session.'}
          </span>
          <button className="claim-button" onClick={() => interrupt(null)}>Dismiss</button>
        </div>
      )}
      {!publicDemo && session.isPaused && !session.data ? (
        <main role="status">Offline. Reconnect to verify employee access.</main>
      ) : !publicDemo && signIn ? (
        <main>
          <section className="panel employee-entry">
            <div className="eyebrow">Rezilient employees · Test workspace</div>
            <h1>{location.pathname === '/signed-out' ? 'Signed out of Claims' : 'Employee sign-in'}</h1>
            {location.search === '?access-denied' ?
              <p role="alert">Access unavailable. Check your assignment with the identity administrator before trying again.</p> :
              <p>Use your work account to access your assigned claims workspace.</p>}
            <form method="post" action="/api/employee/start">
              <button className="claim-button primary" type="submit">Sign in with Okta</button>
            </form>
          </section>
        </main>
      ) : !publicDemo && session.isError ? (
        <main role="alert">
          {location.search === '?signed-out' ? 'Signed out of Claims. Sign in through the employee gateway to continue.' : 'Session unavailable.'}{' '}
          <button className="link" onClick={() => session.refetch()}>
            Retry
          </button>
        </main>
      ) : !publicDemo && !session.data ? (
        <main>Checking employee access…</main>
      ) : !publicDemo && session.data && !session.data.role ? (
        <EmployeeSession inline session={session.data} />
      ) : (
        <ScopedWorkspace
          key={workspace}
          scope={scope}
          onRejected={(reason) => {
            interrupt(reason);
            void client.resetQueries({ queryKey: ['employee-session'] });
          }}
        >
          <ScheduleEnabled.Provider value={session.data?.mode==='managed' && !!session.data.scheduleReview}>
          {team && role ? (
            <main>
              <div className="eyebrow">Employee access · Test workspace</div>
              <h1>{team}</h1>
              {role === 'observer' ? <section className="panel employee-empty"><h2>Access verified</h2>
                <p>This identity check grants no claim or payment actions.</p></section> :
                <SchedulePanel role={role} controls={role==='admin'} showEmpty />}
            </main>
          ) : <Routes>
            <Route path="/" element={<Navigate replace to={location.search ? '/review' + location.search : pipelinePath} />} />
            <Route path="/review" element={<ReviewHome role={session.data?.role} />} />
            <Route
              path="/operations"
              element={<Operations directTest={session.data?.mode === 'simulation' && !!session.data.directTest} position={claimsPosition} paymentIntegrations={session.data?.mode==='managed' && !!session.data.paymentIntegrations} monitor={session.data?.mode==='managed' && !!session.data.serviceMonitor} simulation={session.data?.mode === 'simulation'} />}
            />
            <Route path="/operations/intake" element={
              <main>
                <NavLink className="claim-button" to="/operations?tab=Files">Back to files</NavLink>
                <Intake exercise={session.data?.mode === 'simulation' && role === 'sandbox'} canBrowse={allowed(session.data?.role ?? 'observer', 'register_employer')} />
              </main>
            } />
            <Route path="/runs" element={
              <LocalRunPage
                paymentIntegrations={session.data?.mode === 'managed' && !!session.data.paymentIntegrations}
                signedAdmin={
                  session.data?.mode === 'managed' &&
                  session.data.role === 'admin' &&
                  !!session.data.workspaceKey
                }
              />
            } />
            <Route path="/activity" element={<ReviewHome role={session.data?.role} />} />
            <Route path="/demo" element={<DemoLayout />}>
              <Route index element={<DemoStart />} />
              <Route path="pipeline" element={<Demo />} />
              <Route path="intake" element={<Demo />} />
              <Route path="flow" element={<Demo />} />
              <Route path="queue" element={<Demo />} />
              <Route path="activity" element={<Demo />} />
            </Route>
            <Route
              path="*"
              element={
                <main>
                  <h1>Page not found</h1>
                  <NavLink to="/review">Back to review queue</NavLink>
                </main>
              }
            />
          </Routes>}
          </ScheduleEnabled.Provider>
        </ScopedWorkspace>
      )}
    </QueueNavigation.Provider>
    </DemoPreference.Provider>
    </WorkspaceContext.Provider>
  );
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    {/* Queue searches are controlled by history and must commit each keystroke synchronously. */}
    <BrowserRouter useTransitions={false}>
      <Workspace />
    </BrowserRouter>
  </QueryClientProvider>,
);
