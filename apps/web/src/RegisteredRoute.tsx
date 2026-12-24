import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { EmployerDirectory, LocalRuns } from '@rez-claims/contracts';
import { registeredRoute, routingOwner } from '@rez-claims/domain/routing-preview';
import { human, label, notes } from './ReviewReason.js';

export function RegisteredRoute({
  events,
  group,
  batch,
  selection,
}: {
  events: EmployerDirectory['history'];
  group: string;
  batch: LocalRuns[number] | null | undefined;
  selection: ReactNode;
}) {
  const [claimId, chooseClaim] = useState('');
  const [siteId, chooseSite] = useState('');
  const sites = new Map(
    events.flatMap(({ change: c }) =>
      c.action === 'add_route' && c.group === group
        ? [[c.system + ' · ' + c.location, { system: c.system, location: c.location }] as const]
        : [],
    ),
  );
  const site = sites.get(siteId);
  const claim = batch?.claims.find((c) => c.id === claimId);
  const result = site && claim ? registeredRoute(events, group, site, claim) : null;
  return (
    <section className="panel">
      <div className="tools">
        <h2>Check a recorded claim</h2>
        {selection}
      </div>
      <p>
        Compare the selected group and location against the claim’s existing person ID and service
        dates. This comparison leaves the recorded price, assignment and payment unchanged.
      </p>
      <div className="op-fields">
        <label>
          Recorded submission
          <select value={claim?.id ?? ''} onChange={(e) => chooseClaim(e.target.value)}>
            <option value="">Choose a submission</option>
            {batch?.claims.map((c) => (
              <option key={c.id} value={c.id}>
                {human(c.scenario.toUpperCase().replaceAll('-', '_'))} ·{' '}
                {c.personId?.slice(0, 8) ?? 'No identity'}
              </option>
            ))}
          </select>
        </label>
        <label>
          Test service location
          <select value={site ? siteId : ''} onChange={(e) => chooseSite(e.target.value)}>
            <option value="">Choose system and location</option>
            {[...sites.keys()].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
      </div>
      {claim && result && (
        <div aria-live="polite">
          <div className="op-line">
            <Link to={'/runs?batch=' + batch!.id + '&claim=' + claim.id}>View recorded claim</Link>
            <span>Recorded schedule · {claim.review?.schedule ?? 'Unavailable'}</span>
          </div>
          {result.status === 'matched' ? (
            <>
              {'reason' in result.attribution && (
                <p role="status">
                  Benefits review · {result.attribution.reason}. Check enrollment history before
                  assigning funding. The line matches below are for comparison only.
                </p>
              )}
              {result.lines.map((l, i) => (
                <div className="op-line" key={i}>
                  <strong>Route matched · Line {i + 1}</strong>
                  <span>
                    {l.date} · {l.plan} · {l.contract}
                  </span>
                  {!('reason' in result.attribution) && (
                    <span>
                      Proposed schedule {l.schedule} · Funding {l.funding}
                    </span>
                  )}
                </div>
              ))}
            </>
          ) : result.status === 'held' ? (
            <div className="op-line">
              <strong>
                {routingOwner(result.reason)} review · {label(result.reason)}
              </strong>
              {result.date && <span>{result.date}</span>}
              {['CONTRACT_CHANGED', 'SCHEDULE_CHANGED', 'FUNDING_CHANGED'].includes(result.reason) && (
                <span>Compare each effective period with Finance before assigning funds.</span>
              )}
              {notes[result.reason] && <span>{notes[result.reason][2]}</span>}
              {result.reason === 'OVERLAPPING_COVERAGE' && (
                <span>
                  Check the competing enrollments for this service date in Enrollment history.
                </span>
              )}
              {result.reason === 'DIFFERENT_EMPLOYER' && (
                <span>
                  Verify the employer in Enrollment history and select the group that covered this
                  date.
                </span>
              )}
            </div>
          ) : (
            <p>Skipped. Select an accepted and processed claim with a linked claims identity.</p>
          )}
        </div>
      )}
    </section>
  );
}
