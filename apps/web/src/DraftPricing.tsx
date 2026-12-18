import { useWorkspaceEvidence } from './commandAccess.js';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ScheduleLines, type Reference } from '@rez-claims/contracts';
import { comparePricing } from '@rez-claims/domain/schedule-preview';
import { human, label, notes } from './ReviewReason.js';
import { money } from './demoModel.js';

type Result = ReturnType<typeof comparePricing>;
type Price = Result['rows'][number]['before'];
const delta = (value: number) => (value < 0 ? '−' : value > 0 ? '+' : '') + money(Math.abs(value));
const total = (r: Price) => (r.holds.size ? [...r.holds].map(label).join(', ') : money(r.total!));
const amount = (r: Price['lines'][number]) => (r.hold ? label(r.hold) : money(r.paid!));

export function DraftPricing({
  batch,
  source,
  draft,
}: {
  batch: string;
  source: Reference;
  draft: Reference;
}) {
  const [open, show] = useState(false);
  const [filter, set] = useState('All claims');
  const { read: readEvidence } = useWorkspaceEvidence();
  const query = useQuery({
    queryKey: ['schedule-lines', batch],
    enabled: open,
    queryFn: async () => {
      const res = await readEvidence('/api/schedule-lines?batch=' + batch, { cache: 'no-store' });
      if (!res.ok) throw Error('unavailable');
      const data = ScheduleLines.parse(await res.json());
      if (data.batch !== batch) throw Error('wrong batch');
      return data;
    },
  });
  const data = query.data;
  const mismatches = data?.claims.filter((c) => c.evidence !== 'Matched') ?? [];
  let result: Result | undefined;
  if (open && data && !mismatches.length && !query.isError) {
    try {
      result = comparePricing(source, draft, data);
    } catch {
      result = undefined;
    }
  }
  const totals = result?.totals;
  return (
    <section aria-label="Draft pricing">
      <div className="tools">
        <h3>Draft pricing</h3>
        <button aria-expanded={open} onClick={() => show(!open)}>
          {open ? 'Hide comparison' : 'Compare line pricing'}
        </button>
      </div>
      {open && data && !query.isError && (
        <>
          <p>
            Recorded pricing · {data.version} · {data.claims.length - mismatches.length} of{' '}
            {data.claims.length} claims match the pinned version.
          </p>
          {mismatches.length > 0 && (
            <div role="alert">
              <p>Comparison paused. Check these recorded results before comparing draft amounts.</p>
              {mismatches.map((c) => (
                <p key={c.id}>
                  {human(c.scenario.toUpperCase().replaceAll('-', '_'))} · {c.evidence}
                </p>
              ))}
            </div>
          )}
          <button disabled={query.isFetching} onClick={() => void query.refetch()}>
            Recheck recorded pricing
          </button>
        </>
      )}
      {open &&
        (!mismatches.length || query.isError) &&
        (result && totals ? (
          <>
            <p>
              Run {batch.slice(0, 8)} · {source.version} → {draft.version}. Synthetic schedule
              estimates only. Eligibility, duplicate checks and payment decisions stay separate.
            </p>
            <p role="status">
              {totals.count} of {result.rows.length} claims comparable ·{' '}
              {result.rows.length - totals.count} excluded for pricing review
            </p>
            {totals.count > 0 && (
              <div className="op-line">
                <strong>
                  {money(totals.source)} → {money(totals.draft)}
                </strong>
                <strong>Change · {delta(totals.draft - totals.source)}</strong>
              </div>
            )}
            <div className="tools">
              <select
                aria-label="Show pricing results"
                value={filter}
                onChange={(e) => set(e.target.value)}
              >
                {['All claims', 'Changed lines', 'New holds', 'Cleared holds', 'Draft holds'].map(
                  (f) => (
                    <option key={f}>{f}</option>
                  ),
                )}
              </select>
            </div>
            <PricingRows result={result} filter={filter} />
          </>
        ) : query.isPending ? (
          <p>Checking lines…</p>
        ) : (
          <p role="alert">Could not verify the comparison. Check the run and draft.</p>
        ))}
    </section>
  );
}
function PricingRows({ result, filter }: { result: Result; filter: string }) {
  const rows = result.rows.filter((row) => {
    switch (filter) {
      case 'Changed lines':
        return row.changed;
      case 'New holds':
        return [...row.after.holds].some((h) => !row.before.holds.has(h));
      case 'Cleared holds':
        return [...row.before.holds].some((h) => !row.after.holds.has(h));
      case 'Draft holds':
        return !!row.after.holds.size;
      default:
        return true;
    }
  });
  if (!rows.length) return <p>No matching claims.</p>;
  return (
    <>
      {rows.map((r) => (
        <details key={r.id} className="routing-row">
          <summary>
            <strong>{human(r.scenario.toUpperCase().replaceAll('-', '_'))}</strong>
            <span>
              {total(r.before)} → {total(r.after)}
            </span>
            <b>{r.delta === null ? 'Excluded' : delta(r.delta)}</b>
          </summary>
          {r.lines.map(({ line, from, to }) => (
            <div key={line.lineNo}>
              <p>
                <strong>
                  Line {line.lineNo} · {[line.code, ...line.modifiers].join(' ')} × {line.units}
                </strong>{' '}
                · {line.serviceDate} · Billed {money(line.billedCents)}
              </p>
              <p>
                Source · {amount(from)} {from.entryId}
                <br />
                Draft · {amount(to)} {to.entryId}
              </p>
            </div>
          ))}
          {[...r.after.holds].map((h) => (
            <p key={h}>
              <strong>{label(h)}</strong> · {notes[h]?.[2]}
            </p>
          ))}
        </details>
      ))}
    </>
  );
}
