import { useState } from 'react';
import type { EmployerDirectory, Operator } from '@rez-claims/contracts';
import { employerReadiness } from '@rez-claims/domain/routing-preview';

const actions: Record<string, string> = {
  route: 'Add a plan route covering this date.',
  coverage: 'Add member coverage for each active plan.',
  overlap: 'Review overlapping terms in Enrollment history.',
  duplicateRoute: 'Check conflicting routes for the same plan and location.',
  unrouted: 'Add a route for the enrolled plans listed below.',
  reportingGroup: 'Match the proposed reporting group to this employer.',
  schedule: 'Supply a schedule reference.',
  funding: 'Supply a funding account reference.',
  roster: 'Check the registered roster.',
  plan: 'Supply a plan code.',
};
export function EmployerReadiness({
  history,
  group,
  groups,
  role,
}: {
  history: EmployerDirectory['history'];
  group: string;
  groups: string[];
  role: Operator;
}) {
  const [date, setDate] = useState('2026-01-01');
  const [scope, setScope] = useState('');
  const result = employerReadiness(
    history.map((e) => e.change),
    group,
    date,
    scope || undefined,
    role,
  );
  return (
    <section className="panel" aria-label="Employer setup check">
      <div className="tools">
        <h2>Employer setup check</h2>
      </div>
      <p>
        Check the selected employer’s saved references and enrollment on a service date. The
        proposed reporting group is temporary. This check cannot grant access, verify contract terms
        or move funds.
      </p>
      <div className="op-fields">
        <label>
          Setup service date
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          Proposed reporting group
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="">Choose a group</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
      </div>
      {result.error ? (
        <p role="alert">{result.error}</p>
      ) : (
        <>
          <div role="status">
            <p>
              <strong>
                {result.gaps.length ? 'Setup needs review' : 'Sample setup checks passed'}
              </strong>{' '}
              · {result.group} · {result.date}
            </p>
            {result.gaps.length > 0 && (
              <ul>
                {result.gaps.map((g) => (
                  <li key={g}>{actions[g]}</li>
                ))}
              </ul>
            )}
            {result.unrouted.length > 0 && (
              <p>Plans without a route · {result.unrouted.join(', ')}</p>
            )}
          </div>
          <p>
            Issuer {result.issuer} · Roster {result.roster}
          </p>
          {result.records.map((r, i) => (
            <div key={i} className="op-line">
              <strong>
                {r.plan} · {r.system} · {r.location}
              </strong>
              <span>
                {r.members} active {r.members === 1 ? 'enrollment' : 'enrollments'}
              </span>
              <span>
                Contract {r.contract} · Schedule {r.schedule} · Account {r.funding}
              </span>
              {r.missing.some((g) => g !== 'reportingGroup') && (
                <small>
                  {r.missing
                    .filter((g) => g !== 'reportingGroup')
                    .map((g) => actions[g])
                    .join(' ')}
                </small>
              )}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
