import { useState } from 'react';
import { Link } from 'react-router-dom';
import { previewModes, previewRouting, type PreviewMode } from '@rez-claims/domain/routing-preview';
import type { LocalRuns } from '@rez-claims/contracts';
import { human, label, notes } from './ReviewReason.js';

const guidance: Record<string, string> = {
  IDENTITY_INCOMPLETE: 'Confirm the individual identifier before choosing between family members.',
  IDENTITY_CONFLICT: 'Reconcile the conflicting person record with the enrollment source.',
  NO_ACTIVE_ENROLLMENT: 'Request a dated enrollment record for the service date.',
  ROUTE_AMBIGUOUS: 'Confirm which contract takes precedence for this location.',
  ROUTE_MISSING: 'Verify the location and request an effective contract mapping.',
};
export function RoutingPreview({ batch }: { batch: LocalRuns[number] }) {
  const [mode, setMode] = useState<PreviewMode>(previewModes[0]);
  const [filter, setFilter] = useState('All');
  const results = previewRouting(batch.claims, mode);
  const routed = results.filter((r) => r.status === 'matched');
  const held = results.filter((r) => r.status === 'held');
  const choices = ['All', 'Benefits', 'Pricing', 'Operations'];
  const schedules = new Set(routed.flatMap((r) => r.lines.map((l) => l.schedule)));
  const current = new Set(results.flatMap((r) => (r.schedule ? [r.schedule] : [])));
  const visible = results.filter(
    (r) => filter === 'All' || (r.status === 'held' && r.owner === filter),
  );
  return (
    <section className="panel" aria-label="Routing comparison">
      <div className="tools">
        <h2>Routing comparison</h2>
        <select
          aria-label="Routing scenario"
          value={mode}
          onChange={(e) => {
            setMode(e.target.value as PreviewMode);
            setFilter('All');
          }}
        >
          {previewModes.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <select
          aria-label="Proposed hold owner"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          {choices.map((v) => (
            <option key={v} value={v}>
              {v === 'All' ? 'All submissions' : v + ' holds'}
            </option>
          ))}
        </select>
      </div>
      <p>
        Simulation only. Compare the recorded schedule with a separate route for each claim. Matches
        do not clear existing holds or change payments.
      </p>
      <div className="op-line" aria-live="polite">
        <strong>
          {current.size} current · {schedules.size} proposed schedules
        </strong>
        <span>
          {routed.length} matched · {held.length} routing holds ·{' '}
          {results.length - held.length - routed.length} skipped
        </span>
      </div>
      <details className="routing-source">
        <summary>Where these values come from</summary>
        <p>
          The selected run supplies claim status, claims patient ID, service dates and the recorded
          schedule. The synthetic directory supplies group, issuer, eligibility and individual IDs,
          plan, system, location, contract and funding. The simulated family shares one eligibility
          number. Owner suggestions apply only to the comparison.
        </p>
      </details>
      {visible.length === 0 && <p>No matching submissions in this scenario.</p>}
      {visible.map((r) => (
        <details key={r.id} className="routing-row">
          <summary>
            <strong>{human(r.scenario.toUpperCase().replaceAll('-', '_'))}</strong>
            <span>Current · {human(r.state)}</span>
            {r.status === 'matched' ? (
              <b>
                {r.group} · {r.system} → {r.lines[0]!.schedule}
              </b>
            ) : r.status === 'held' ? (
              <b className="routing-held">
                {r.owner} · {label(r.reason)}
              </b>
            ) : (
              <span>Skipped</span>
            )}
          </summary>
          <p>
            Recorded schedule · {r.schedule ?? 'Unavailable'}
            <br />
            Claims patient ID · {r.personId ?? 'Unavailable'}
          </p>
          {r.status === 'skipped' ? (
            <p>Requires a decoded, linked submission past intake. Rejected claims are excluded.</p>
          ) : (
            <>
              {r.group && (
                <p>Group {r.group} · System {r.system} · Location {r.location}</p>
              )}
              {r.status === 'held' && (
                <strong>{notes[r.reason]?.[2] ?? guidance[r.reason] ?? 'Check the conflicting routing evidence.'}</strong>
              )}
              {(r.status === 'matched' ? r.lines : r.evidence).map((l, i) => (
                <p key={i}>
                  Line {i + 1} · {l.date} · Roster matches {l.rosterMatches} · Individual matches{' '}
                  {l.individualMatches}
                  {r.status === 'matched' && (
                    <>
                      <br />
                      Plan {r.lines[i]!.plan} · Enrollment {r.lines[i]!.enrollment} · Contract{' '}
                      {r.lines[i]!.contract} · Schedule {r.lines[i]!.schedule} · Funding{' '}
                      {r.lines[i]!.funding}
                    </>
                  )}
                </p>
              ))}
            </>
          )}
          <Link to={'/runs?batch=' + batch.id + '&claim=' + r.id}>View recorded claim</Link>
        </details>
      ))}
    </section>
  );
}
