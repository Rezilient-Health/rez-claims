import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { Drawer, Snackbar } from '@mui/material';
import { QueryClient, QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { BrowserRouter, NavLink, useLocation } from 'react-router-dom';
import { PreviewQueue, ReviewStatus, type Claim, type Command } from '@rez-claims/contracts';
import './style.css';

const client = new QueryClient();
const statuses = ReviewStatus.options;
const icons = {
  queue: 'M3 5h18v14H3z M3 10h18 M9 10v9',
  history: 'M3 11a9 9 0 1 1 2 7 M3 4v7h7 M12 7v5l3 2',
  Pending: 'M12 3a9 9 0 1 0 .01 0 M12 7v5l3 2',
  'In review': 'M4 20l4-1L21 6l-3-3L5 16z M14 7l3 3',
  Escalated: 'M5 21V4h9l1 3h6l-2 4 2 4h-8l-1-3H5',
  Reviewed: 'M12 3a9 9 0 1 0 .01 0 M8 12l3 3 5-6',
  search: 'M10 3a7 7 0 1 0 .01 0 M15 15l6 6',
  next: 'M9 6l6 6-6 6',
  back: 'M15 6l-6 6 6 6',
  close: 'M6 6l12 12M6 18L18 6',
  file: 'M5 3h10l4 4v14H5z M14 3v6h5 M9 13h6 M9 17h4',
};
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}
const money = (cents: number) =>
  '$' +
  Math.trunc(cents / 100).toLocaleString('en-US') +
  '.' +
  String(cents % 100).padStart(2, '0');
const total = (c: Claim) => money(c.lines.reduce((sum, line) => sum + line.billed, 0));
const date = (s: string) =>
  new Date(s + 'T12:00:00').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
const stamp = (s: string) =>
  new Date(s).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
function Badge({ claim }: { claim: Claim }) {
  return (
    <span className={'badge tone' + statuses.indexOf(claim.status)}>
      <i />
      {claim.status}
    </span>
  );
}

async function load(command?: Command) {
  const response = await fetch(
    '/api/preview',
    command
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Claims-Preview': '1' },
          body: JSON.stringify(command),
        }
      : {},
  );
  if (!response.ok)
    throw new Error(
      response.status === 409
        ? 'This claim changed. Check its latest status.'
        : 'Could not connect to the review service.',
    );
  return PreviewQueue.parse(await response.json());
}

function Workspace() {
  const activity = useLocation().pathname === '/activity';
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [reason, setReason] = useState('');
  const [employer, setEmployer] = useState('');
  const [page, setPage] = useState(0);
  const [selected, select] = useState('');
  const [notice, notify] = useState('');
  const query = useQuery({ queryKey: ['claims'], queryFn: () => load(), retry: 1 });
  const claims = query.data ?? [];
  const claim = claims.find((c) => c.id === selected);
  const mutation = useMutation({
    mutationFn: (command: Command) => load(command),
    onSuccess: (data, cmd) => {
      client.setQueryData(['claims'], data);
      notify(cmd.id + ' · ' + data.find((c) => c.id === cmd.id)!.status);
    },
    onError: () => {
      void query.refetch();
    },
  });
  const open = (id: string) => {
    mutation.reset();
    select(id);
  };
  const rows = claims.filter(
    (c) =>
      (!status || c.status === status) &&
      (!reason || c.reason === reason) &&
      (!employer || c.employer === employer) &&
      [c.id, c.member, c.facility, c.employer]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / 10) - 1));
  const events = claims
    .flatMap((c) => c.history.map((event) => ({ ...event, claim: c })))
    .sort((a, b) => b.at.localeCompare(a.at));
  const reset = () => {
    setStatus('');
    setReason('');
    setEmployer('');
    setSearch('');
    setPage(0);
  };
  return (
    <>
      <header>
        <div className="bar">
          <div className="brand">
            <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
              <path fill="#69e2cb" d="M3 4h15a10 10 0 0 1 3 19l7 6H17L6 17h12a3 3 0 0 0 0-6H3z" />
              <path fill="white" d="M3 17l10 12H3z" />
            </svg>
            Rezilient <span>Claims</span>
          </div>
          <nav>
            <NavLink to="/">
              <Icon name="queue" />
              Review queue
            </NavLink>
            <NavLink to="/activity">
              <Icon name="history" />
              Activity
            </NavLink>
          </nav>
          <div className="mode">Synthetic data</div>
          <div className="avatar" title="Local reviewer">
            LR
          </div>
        </div>
      </header>
      <main>
        <div className="eyebrow">
          WakeMed <span>/</span> Raleigh, NC
        </div>
        <h1>{activity ? 'Review activity' : 'Review queue'}</h1>
        {query.isPending ? (
          <p role="status">Loading claims…</p>
        ) : query.isError && !query.data ? (
          <div role="alert">
            Could not load claims. <button onClick={() => query.refetch()}>Retry</button>
          </div>
        ) : activity ? (
          <section className="panel">
            <h2>Local reviewer actions</h2>
            {!events.length && (
              <p className="empty">Start a review in the queue to see the first action here.</p>
            )}
            {events.map((e) => (
              <button className="event" key={e.id + e.revision} onClick={() => open(e.id)}>
                <Icon name="history" />
                <strong>{e.id}</strong>
                {e.action}
                <small>{stamp(e.at)}</small>
                <Icon name="next" />
              </button>
            ))}
          </section>
        ) : (
          <>
            <div className="cards">
              {statuses.map((s, i) => (
                <button
                  key={s}
                  aria-pressed={s === status}
                  className={'card tone' + i}
                  onClick={() => {
                    setStatus(status === s ? '' : s);
                    setPage(0);
                  }}
                >
                  <span className="tile">
                    <Icon name={s} />
                  </span>
                  <span>
                    {s}
                    <b>{claims.filter((c) => c.status === s).length}</b>
                  </span>
                </button>
              ))}
            </div>
            <section className="panel">
              <div className="tools">
                <h2>
                  {status || 'All claims'} <em>{rows.length}</em>
                </h2>
                <label>
                  <Icon name="search" />
                  <input
                    type="search"
                    aria-label="Search claims"
                    placeholder="Claim, member or facility"
                    value={search}
                    onChange={(e) => {
                      setPage(0);
                      setSearch(e.target.value);
                    }}
                  />
                </label>
                <select
                  aria-label="Employer"
                  value={employer}
                  onChange={(e) => {
                    setEmployer(e.target.value);
                    setPage(0);
                  }}
                >
                  <option value="">All employers</option>
                  {[...new Set(claims.map((c) => c.employer))].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <select
                  aria-label="Review reason"
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    setPage(0);
                  }}
                >
                  <option value="">All reasons</option>
                  {[...new Set(claims.map((c) => c.reason))].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                {(status || reason || employer || search) && (
                  <button className="link" onClick={reset}>
                    Reset
                  </button>
                )}
              </div>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        'Claim ID',
                        'Received',
                        'Facility',
                        'Review reason',
                        'Billed',
                        'Status',
                        '',
                      ].map((s) => (
                        <th key={s}>{s}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(current * 10, current * 10 + 10).map((c) => (
                      <tr key={c.id} onClick={() => open(c.id)}>
                        <td>
                          <button className="link">{c.id}</button>
                          <small>{c.member}</small>
                        </td>
                        <td>{date(c.received)}</td>
                        <td>
                          {c.facility}
                          <small>{c.type}</small>
                        </td>
                        <td>{c.reason}</td>
                        <td>{total(c)}</td>
                        <td>
                          <Badge claim={c} />
                        </td>
                        <td>
                          <Icon name="next" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!rows.length ? (
                <div className="empty">
                  No matching claims.{' '}
                  <button className="link" onClick={reset}>
                    Clear filters
                  </button>
                </div>
              ) : (
                <footer>
                  {current * 10 + 1}–{Math.min(rows.length, current * 10 + 10)} of {rows.length}{' '}
                  claims
                  <button
                    aria-label="Previous page"
                    disabled={!current}
                    onClick={() => setPage(current - 1)}
                  >
                    <Icon name="back" />
                  </button>
                  <button
                    aria-label="Next page"
                    disabled={(current + 1) * 10 >= rows.length}
                    onClick={() => setPage(current + 1)}
                  >
                    <Icon name="next" />
                  </button>
                </footer>
              )}
            </section>
          </>
        )}
      </main>
      <Drawer
        anchor="right"
        open={!!claim}
        onClose={() => open('')}
        PaperProps={{ role: 'dialog', 'aria-label': 'Claim details' }}
      >
        {claim && (
          <article>
            <div className="row">
              <Badge claim={claim} />
              <button aria-label="Close" onClick={() => open('')}>
                <Icon name="close" />
              </button>
            </div>
            <h1>{claim.id}</h1>
            <p>
              WakeMed · {claim.facility} · {claim.type}
            </p>
            <aside>
              <strong>{claim.reason}</strong>
              <p>{claim.evidence}</p>
            </aside>
            <dl>
              {Object.entries({
                'Member ID': claim.member,
                Employer: claim.employer,
                'Service date': date(claim.serviceDate),
                Received: date(claim.received),
              }).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <h3>Service lines</h3>
            {claim.lines.map((l) => (
              <div className="row line" key={l.label}>
                {l.label}
                <span>{money(l.billed)}</span>
              </div>
            ))}
            <strong className="row line">
              Total billed<span>{total(claim)}</span>
            </strong>
            <h3>Review history</h3>
            <div className="row line">
              Sample received<small>{date(claim.received)}</small>
            </div>
            {claim.history.map((h) => (
              <div className="row line" key={h.revision}>
                {h.action} · Local reviewer<small>{stamp(h.at)}</small>
              </div>
            ))}
            <p className="hint">
              Actions update this synthetic workspace only. No payments or remittances are sent.
            </p>
            {mutation.isError && <p role="alert">{mutation.error.message}</p>}
            <div className="actions">
              {claim.actions.map((action) => (
                <button
                  disabled={mutation.isPending}
                  key={action}
                  onClick={() =>
                    mutation.mutate({ id: claim.id, revision: claim.history.length, action })
                  }
                >
                  {action}
                </button>
              ))}
            </div>
          </article>
        )}
      </Drawer>
      <Snackbar
        open={!!notice}
        message={notice}
        autoHideDuration={2500}
        onClose={() => notify('')}
      />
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
