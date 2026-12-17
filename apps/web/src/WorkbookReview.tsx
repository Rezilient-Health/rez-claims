import { useState } from 'react';
import { z } from 'zod';

const report = z.object({
  format: z.literal('schedule-review-v1'),
  sources: z.array(z.string().regex(/^[a-f0-9]{64}$/)).length(2),
  rows: z
    .array(
      z.object({
        section: z.enum(['Professional', 'ASP', 'IP', 'OP', 'Notes']),
        sheet: z.string(),
        row: z.int().positive(),
        fields: z.array(z.string()).max(6),
        flags: z.array(z.string()),
      }),
    )
    .max(30000),
});
type Rows = z.infer<typeof report>['rows'];
const headings = {
  Professional: ['Code', 'Modifier', 'Description', 'Non-facility', 'Facility'],
  ASP: ['Code', 'Description', 'Rate'],
  IP: ['', 'Type', 'Service', 'Method', 'Assumptions', 'Rate'],
  OP: ['', 'Type', 'Service', 'Method', 'Assumptions', 'Rate'],
  Notes: [],
};

export function WorkbookReview() {
  const [rows, setRows] = useState<Rows>([]);
  const [query, search] = useState('');
  const [filter, select] = useState('');
  const [error, fail] = useState(false);
  const [page, go] = useState(0);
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
      {rows.length === 0 ? (
        <input
          aria-label="Open private schedule"
          type="file"
          accept=".json"
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0];
            if (!file) return;
            e.currentTarget.value = '';
            try {
              if (file.size > 10000000) throw Error();
              setRows(report.parse(JSON.parse(await file.text())).rows);
              fail(false);
            } catch {
              fail(true);
            }
          }}
        />
      ) : (
        <>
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
                setRows([]);
                select('');
                search('');
                go(0);
              }}
            >
              Clear schedule
            </button>
          </div>
          <p>{matches.length.toLocaleString()} matching rows</p>
          {matches.slice(page, page + 15).map((r) => (
            <article key={r.sheet + '-' + r.row}>
              <strong>
                {r.section} · {r.sheet} · Row {r.row}
              </strong>{' '}
              {r.flags.join(' · ')}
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
