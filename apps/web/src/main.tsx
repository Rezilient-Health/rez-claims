import { QueueNavigation, queueNavigation } from './queueNavigation.js';
import { allowed, type Operator } from '@rez-claims/contracts';
import { EmployeeSession, useEmployeeSession } from './EmployeeSession.js';
import { Queue } from './Queue.js';
import { Operations } from './Operations.js';
import { LocalRunPage } from './LocalRunPage.js';
import { useState, type ReactNode } from 'react';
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
      <div className="eyebrow">
        WakeMed <span>/</span> Raleigh, NC
      </div>
      <div className="row run-heading">
        <h1>{activity ? 'Review activity' : 'Review queue'}</h1>
        {!activity && (
          <NavLink className="link" to="/runs">
            Local claims <Icon name="next" />
          </NavLink>
        )}
      </div>
      <Queue activity={!!activity} role={role} />
    </main>
  );
}

function ScopedWorkspace({ children }: { children: ReactNode }) {
  const [queries] = useState(() => new QueryClient());
  return <QueryClientProvider client={queries}>{children}</QueryClientProvider>;
}

function Workspace() {
  const session = useEmployeeSession();
  const demo = useMatch('/demo/*');
  const publicDemo = demo && demo.pathname !== '/demo/intake';
  const workspace = publicDemo
    ? 'demo'
    : JSON.stringify([
        session.data?.mode,
        session.data?.role,
        session.data?.expiresAt,
        session.data?.workspaceKey,
      ]);
  const queue = queueNavigation(workspace, useLocation());
  return (
    <QueueNavigation.Provider value={queue}>
      <header>
        <div className="bar">
          <div className="brand">
            <img src="/logoWhite.svg" alt="Rezilient" />
            <span>Claims</span>
          </div>
          <nav aria-label="Main">
            <NavLink to={queue.back}>
              <Icon name="queue" />
              Review queue
            </NavLink>
            <NavLink to="/activity">
              <Icon name="history" />
              Activity
            </NavLink>
            <NavLink to="/operations">Operations</NavLink>
            <NavLink to="/demo">
              <Icon name="file" />
              Demo
            </NavLink>
          </nav>
          {session.data && !session.isError && (
            <EmployeeSession
              key={session.data.workspaceKey ?? session.data.role}
              session={session.data}
            />
          )}
        </div>
      </header>
      {!publicDemo && session.isPaused && !session.data ? (
        <main role="status">Offline. Reconnect to verify employee access.</main>
      ) : !publicDemo && session.isError ? (
        <main role="alert">
          Session unavailable.{' '}
          <button className="link" onClick={() => session.refetch()}>
            Retry
          </button>
        </main>
      ) : !publicDemo && !session.data ? (
        <main>Checking employee access…</main>
      ) : !publicDemo && session.data && !session.data.role ? (
        <EmployeeSession inline session={session.data} />
      ) : (
        <ScopedWorkspace key={workspace}>
          <Routes>
            <Route path="/" element={<ReviewHome role={session.data?.role} />} />
            <Route
              path="/operations"
              element={<Operations simulation={session.data?.mode === 'simulation'} />}
            />
            <Route path="/runs" element={
              <LocalRunPage signedAdmin={session.data?.role === 'admin' && !!session.data.workspaceKey} />
            } />
            <Route path="/activity" element={<ReviewHome role={session.data?.role} />} />
            <Route path="/demo" element={<DemoLayout />}>
              <Route index element={<DemoStart />} />
              <Route path="pipeline" element={<Demo />} />
              <Route
                path="intake"
                element={
                  <Intake
                    canBrowse={allowed(session.data?.role ?? 'observer', 'register_employer')}
                  />
                }
              />
              <Route path="flow" element={<Demo />} />
              <Route path="queue" element={<Demo />} />
              <Route path="activity" element={<Demo />} />
            </Route>
            <Route
              path="*"
              element={
                <main>
                  <h1>Page not found</h1>
                  <NavLink to="/">Back to review queue</NavLink>
                </main>
              }
            />
          </Routes>
        </ScopedWorkspace>
      )}
    </QueueNavigation.Provider>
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
