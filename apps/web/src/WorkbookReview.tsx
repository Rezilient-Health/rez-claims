import { ScheduleComparison, openReview } from './ScheduleComparison.js';
import { useState, useRef } from 'react';
import { ScheduleReview, type ScheduleRow } from '@rez-claims/contracts';
import { ScheduleSimulator } from './ScheduleSimulator.js';

const headings = {
  Professional: ['Code', 'Modifier', 'Description', 'Non-facility', 'Facility'],
  ASP: ['Code', 'Description', 'Rate'],
  IP: ['', 'Type', 'Service', 'Method', 'Assumptions', 'Rate'],
  OP: ['', 'Type', 'Service', 'Method', 'Assumptions', 'Rate'],
  Notes: [],
};

const sections = [
  ['Professional', 'Professional', 'Verify the code, modifier and facility setting.'],
  ['OP', 'Outpatient', 'Confirm service grouping and the visit or case rate.'],
  ['IP', 'Inpatient', 'Confirm the grouping method and inpatient contract.'],
  ['ASP', 'Drugs', 'Verify the ASP period and unit conversion.'],
] as const;

export function WorkbookReview() {
  const [report, load] = useState<ScheduleReview>();
  const rows = report?.rows ?? [];
  const [selected, pick] = useState<{ row: ScheduleRow; key: number }>();
  const simulator = useRef<HTMLDivElement>(null);
  const [query, search] = useState('');
  const [filter, select] = useState('');
  const [error, fail] = useState(false);
  const [page, go] = useState(0);
  function testRow(row: ScheduleRow) {
    pick({ row, key: (selected?.key ?? 0) + 1 });
    simulator.current?.scrollIntoView({ block: 'start' });
  }
  const matches = rows.filter(
    (r) =>
      (!filter || r.flags.includes(filter) || r.section === filter) &&
      r.fields.join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <details className="panel">
      <summary>Proposed fee schedules · Review only</summary>
      <p>
        Choose a staged schedule-review JSON file. It stays in this tab and cannot change pricing.
        Percentage values are stored as fractions.
      </p>
      {!report ? (
        <input
          aria-label="Open private schedule"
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
          <section className="schedule-scope" aria-label="Schedule coverage">
            <h3>Schedule coverage</h3>
            <p>Processing is off for this proposal. Select a section to inspect its rows.</p>
            <div>
              {sections.map(([section, title, check]) => {
                const entries = rows.filter(row => row.section === section);
                const flagged = entries.filter(row => row.flags.length).length;
                return (
                  <button type="button" key={section} aria-pressed={filter === section}
                    disabled={!entries.length}
                    onClick={() => {
                      select(filter === section ? '' : section);
                      search('');
                      go(0);
                    }}>
                    <strong>{title}</strong>
                    <span>{entries.length.toLocaleString()} rows · {flagged.toLocaleString()} flagged</span>
                    <small>{check}</small>
                  </button>
                );
              })}
            </div>
          </section>
          <div className="tools">
            <input
              aria-label="Search schedule"
              placeholder="Code or service"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                go(0);
              }}
            />
            <select
              aria-label="Filter schedule"
              value={filter}
              onChange={(e) => {
                select(e.target.value);
                go(0);
              }}
            >
              <option value="">All rows</option>
              {[...new Set(rows.flatMap((r) => [r.section, ...r.flags]))].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <button
              onClick={() => {
                load(undefined);
                pick(undefined);
                select('');
                search('');
                go(0);
              }}
            >
              Clear schedule
            </button>
          </div>
          <ScheduleComparison proposal={report} test={testRow} />
          <div ref={simulator}>
            <ScheduleSimulator key={selected?.key} report={report} selected={selected?.row} />
          </div>
          <p>{matches.length.toLocaleString()} matching rows</p>
          {matches.slice(page, page + 15).map((r) => (
            <article key={r.sheet + '-' + r.row}>
              <strong>
                {r.section} · {r.sheet} · Row {r.row}
              </strong>{' '}
              {r.flags.join(' · ')}
              {r.section !== 'Notes' && (
                <button className="link" onClick={() => testRow(r)}>
                  Test row {r.row}
                </button>
              )}
              <p>
                {r.fields
                  .map(
                    (v, i) => v && (headings[r.section][i] ? headings[r.section][i] + ' ' + v : v),
                  )
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </article>
          ))}
          <button disabled={!page} onClick={() => go(page - 15)}>
            Previous
          </button>
          <button disabled={page + 15 >= matches.length} onClick={() => go(page + 15)}>
            Next
          </button>
        </>
      )}
      {error && <p role="alert">Choose a valid staged review file under 10 MB.</p>}
    </details>
  );
}
