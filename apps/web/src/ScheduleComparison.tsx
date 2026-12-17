import { useMemo, useState } from 'react';
import { ScheduleReview, type ScheduleRow } from '@rez-claims/contracts';
import { compareSchedules } from '@rez-claims/domain/schedule-preview';

export async function openReview(file: File) {
  if (file.size > 10000000) throw Error();
  return ScheduleReview.parse(JSON.parse(await file.text()));
}
function records(rows: ScheduleRow[]) {
  if (!rows.length) return <p>Absent</p>;
  return rows.map((r, i) => (
    <p key={i}>
      {r.section} · {r.sheet} · Row {r.row}
      <br />
      {r.fields.filter(Boolean).join(' · ')}
      <br />
      {r.flags.join(' · ')}
    </p>
  ));
}
export function ScheduleComparison({
  proposal,
  test,
}: {
  proposal: ScheduleReview;
  test: (row: ScheduleRow) => void;
}) {
  const [previous, load] = useState<ScheduleReview>();
  const [failed, fail] = useState(false);
  const [filter, set] = useState('Differences');
  const [query, search] = useState('');
  const [offset, go] = useState(0);
  const groups = useMemo(
    () => (previous ? compareSchedules(previous.rows, proposal.rows) : []),
    [previous, proposal],
  );
  const counts = useMemo(
    () =>
      groups.reduce<Record<string, number>>((result, g) => {
        result[g.kind] = (result[g.kind] ?? 0) + 1;
        return result;
      }, {}),
    [groups],
  );
  const rows = groups.filter(
    (g) =>
      (filter === 'Differences' ? g.kind !== 'Unchanged' : g.kind === filter) &&
      (!query ||
        [...g.before, ...g.after].some((r) =>
          r.fields.join(' ').toLowerCase().includes(query.toLowerCase()),
        )),
  );
  return (
    <details className="schedule-simulator">
      <summary>Compare with an earlier proposal</summary>
      <p>
        The first file is the proposal. Choose an earlier staged file to compare by code and
        modifier, ASP code or facility service name. Notes use sheet and row. Repeated keys need
        review.
      </p>
      {!previous ? (
        <input
          aria-label="Open earlier schedule"
          type="file"
          accept=".json"
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0];
            if (!file) return;
            e.currentTarget.value = '';
            try {
              load(await openReview(file));
              fail(false);
            } catch {
              fail(true);
            }
          }}
        />
      ) : (
        <>
          <div className="op-grid">
            {[previous, proposal].map((r, i) => (
              <div key={i}>
                <strong>{i ? 'Proposal' : 'Earlier'}</strong>
                <p>
                  Professional {r.sources[0].slice(0, 12)}
                  <br />
                  Facility {r.sources[1].slice(0, 12)}
                </p>
              </div>
            ))}
          </div>
          {previous.sources.every((s, i) => proposal.sources[i] === s) && (
            <p>Both files report identical source hashes.</p>
          )}
          <div className="tools">
            <select
              aria-label="Schedule change type"
              value={filter}
              onChange={(e) => {
                set(e.target.value);
                go(0);
              }}
            >
              <option>Differences</option>
              {Object.entries(counts).map(([k, n]) => (
                <option value={k} key={k}>
                  {k} ({n})
                </option>
              ))}
            </select>
            <input
              type="search"
              aria-label="Search compared rows"
              autoComplete="off"
              placeholder="Code or service"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                go(0);
              }}
            />
            <button
              onClick={() => {
                load(undefined);
                search('');
                set('Differences');
                go(0);
              }}
            >
              Clear comparison
            </button>
          </div>
          <p>
            {rows.length} matching keys · {counts.Ambiguous ?? 0} ambiguous in all sections
          </p>
          {rows.slice(offset, offset + 5).map((g, i) => (
            <article key={i} className="schedule-outcome">
              <strong>{g.kind}</strong>
              <div className="op-grid">
                <div>Earlier{records(g.before)}</div>
                <div>Proposal{records(g.after)}</div>
              </div>
              {g.after.length === 1 && g.kind !== 'Ambiguous' && g.after[0].section !== 'Notes' && (
                <button className="link" onClick={() => test(g.after[0])}>
                  Test proposed row {g.after[0].row}
                </button>
              )}
            </article>
          ))}
          {rows.length > 5 && (
            <>
              <button disabled={offset === 0} onClick={() => go(offset - 5)}>
                Previous changes
              </button>
              <button disabled={offset + 5 >= rows.length} onClick={() => go(offset + 5)}>
                Next changes
              </button>
            </>
          )}
        </>
      )}
      {failed && <p role="alert">Choose a valid earlier staged file under 10 MB.</p>}
    </details>
  );
}
