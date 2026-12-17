import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useMatch } from 'react-router-dom';
import { Demo } from './Demo.js';
import { Intake } from './Intake.js';
import { Icon } from './Icon.js';
import './style.css';

const client = new QueryClient();

function Workspace() {
  const demo = useMatch('/demo/*');
  return (
    <>
      <header>
        <div className="bar">
          <div className="brand">
            <img src="/logoWhite.svg" alt="Rezilient" />
            <span>Claims</span>
          </div>
          <nav aria-label="Main">
            <NavLink to="/">
              <Icon name="file" />
              File intake
            </NavLink>
            <NavLink to="/demo">
              <Icon name="queue" />
              Demo
            </NavLink>
          </nav>
          <div className="mode">{demo ? 'Synthetic data' : 'Local only'}</div>
          {demo && (
            <div className="avatar" title="Local reviewer">
              LR
            </div>
          )}
        </div>
      </header>
      <Routes>
        <Route path="/" element={<Intake />} />
        <Route path="/demo" element={<Demo />} />
        <Route path="/demo/flow" element={<Demo />} />
        <Route path="/demo/queue" element={<Demo />} />
        <Route path="/demo/activity" element={<Demo />} />
        <Route path="/activity" element={<Navigate to="/demo/activity" replace />} />
        <Route
          path="*"
          element={
            <main>
              <h1>Page not found</h1>
              <NavLink to="/">Back to file intake</NavLink>
            </main>
          }
        />
      </Routes>
    </>
  );
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <Workspace />
    </BrowserRouter>
  </QueryClientProvider>,
);
