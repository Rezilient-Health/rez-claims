import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { IntakeResponse } from '@rez-claims/contracts';
import { Icon } from './Icon.js';

async function readReceipts() {
  const response = await fetch('/api/intake');
  if (!response.ok) throw new Error('Intake unavailable');
  return IntakeResponse.parse(await response.json()).receipts;
}

const filters = ['All receipts', 'Unique files', 'Duplicates'] as const;

export function Intake() {
  const query = useQuery({
    queryKey: ['intake', 'receipts'],
    queryFn: readReceipts,
    refetchInterval: 10000,
    retry: 1,
  });
  const [filter, setFilter] = useState<number>(0);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const rows = query.data ?? [];
  const duplicates = rows.filter((r) => r.duplicateOf).length;
  const counts = [rows.length, rows.length - duplicates, duplicates];
  const visible = rows.filter(
    (r) =>
      (filter === 0 || (filter === 2) === !!r.duplicateOf) &&
      r.id.includes(search.trim().toLowerCase()),
  );
  const offset = Math.min(page, Math.max(0, Math.ceil(visible.length / 10) - 1)) * 10;
  function show(group: number, term = '') {
    setPage(0);
    setFilter(group);
    setSearch(term);
  }
  return (
    <main className="intake">
      <div className="eyebrow">
        WakeMed <span>/</span> Local exchange
      </div>
      <h1>File intake</h1>
      <p>Track synthetic files archived from the local inbound folder. Live S3 intake is off.</p>
      {query.isError && (
        <div role="alert" className="panel empty">
          {query.data ? 'Showing the last available receipts.' : 'Receipts are unavailable.'} Check
          the local database connection.{' '}
          <button className="link" onClick={() => query.refetch()}>
            Retry
          </button>
        </div>
      )}
      {query.isPending && <p role="status">Loading receipts…</p>}
      {query.data && (
        <>
          <div className="cards">
            {filters.map((label, index) => (
              <button
                key={label}
                aria-pressed={filter === index}
                className={'card tone' + [1, 3, 0][index]}
                onClick={() => show(index, search)}
              >
                <span className="tile">
                  <Icon name={index === 0 ? 'file' : index === 1 ? 'Reviewed' : 'history'} />
                </span>
                <span>
                  {label}
                  <b>{counts[index]}</b>
                </span>
              </button>
            ))}
          </div>
          <section className="panel">
            <div className="tools">
              <h2>
                {filters[filter]} <em>{visible.length}</em>
              </h2>
              <label>
                <Icon name="search" />
                <input
                  aria-label="Search receipt ID"
                  type="search"
                  value={search}
                  placeholder="Search receipt ID"
                  onChange={(e) => show(filter, e.target.value)}
                />
              </label>
              {(search || filter !== 0) && (
                <button className="link" onClick={() => show(0)}>
                  Reset
                </button>
              )}
            </div>
            {!rows.length ? (
              <div className="intake-empty">
                <span className="tile tone1">
                  <Icon name="file" />
                </span>
                <h3>No files received yet</h3>
                <p>Receipts appear here after the worker verifies each archived copy.</p>
                <Link className="link" to="/demo">
                  Explore the demo queue <Icon name="next" />
                </Link>
              </div>
            ) : !visible.length ? (
              <p className="empty">
                No matching receipts.{' '}
                <button className="link" onClick={() => show(0)}>
                  Clear filters
                </button>
              </p>
            ) : (
              <>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Receipt ID</th>
                        <th>Received</th>
                        <th>Size</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.slice(offset, offset + 10).map((row) => (
                        <tr key={row.id}>
                          <td>
                            <code>{row.id}</code>
                          </td>
                          <td>
                            {new Date(row.receivedAt).toLocaleString('en-US', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })}
                          </td>
                          <td>{row.size.toLocaleString('en-US')} bytes</td>
                          <td>
                            <span className={'badge ' + (row.duplicateOf ? 'tone0' : 'tone3')}>
                              <i />
                              {row.duplicateOf ? 'Duplicate' : 'Archived'}
                            </span>
                            {row.duplicateOf && (
                              <button
                                className="link original"
                                onClick={() => show(0, row.duplicateOf!)}
                              >
                                View original
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <footer>
                  {offset + 1}–{Math.min(offset + 10, visible.length)} of {visible.length} receipts
                  <button
                    aria-label="Previous page"
                    disabled={!offset}
                    onClick={() => setPage(offset / 10 - 1)}
                  >
                    <Icon name="back" />
                  </button>
                  <button
                    aria-label="Next page"
                    disabled={offset + 10 >= visible.length}
                    onClick={() => setPage(offset / 10 + 1)}
                  >
                    <Icon name="next" />
                  </button>
                </footer>
              </>
            )}
          </section>
        </>
      )}
    </main>
  );
}
