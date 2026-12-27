import { useState } from 'react';
import type { EmployerDirectory, Operator } from '@rez-claims/contracts';
import { employerPeriod } from '@rez-claims/domain/routing-preview';

const actions: Record<string, string> = {
  networkChanged: 'The provider network changed. Check each network period separately.',
  scheduleChanged: 'The fee schedule changed. Verify both versions with Finance.',
  contractChanged: 'The contract changed. Verify the applicable terms with Finance.',
  fundingChanged: 'The funding account changed. Confirm the dated assignment with Finance.',
  comparisonOff: 'Claim comparison is off. Verify the dated site assignment with Admin.',
  claimType: 'This site excludes the selected claim type. Check the approved forms.',
  network: 'The provider network differs. Verify the network version for these dates.',
  site: 'Add a dated route for the required plan and site.',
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
  const [end, setEnd] = useState('');
  const [site, select] = useState('');
  const [form, setForm] = useState<'' | 'PB' | 'HB_OUTPATIENT'>('');
  const [network, setNetwork] = useState('');
  const changes = history.map((e) => e.change);
  const sites = new Map(
    changes.flatMap((c) =>
      c.action === 'add_route' && c.group === group
        ? [[[c.plan, c.system, c.location].join(' · '), c] as const]
        : [],
    ),
  );
  const networks = new Set(changes.flatMap((c) =>
    c.action === 'add_route' && c.group === group && c.comparison ? [c.comparison.network] : [],
  ));
  const result = employerPeriod(
    changes,
    group,
    date,
    end || date,
    scope || undefined,
    role,
    sites.get(site),
    form ? { form, network } : undefined,
  );
  return (
    <section className="panel" aria-label="Employer setup check">
      <div className="tools">
        <h2>Employer setup check</h2>
      </div>
      <p>
        Choose a site and claim type to check whether one network, contract, fee schedule and
        funding account cover all selected dates.
        This checks assignments only. Verify the roster with Benefits and schedule contents with Finance before use. Processing and payments stay off.
      </p>
      <div className="op-fields">
        <label>
          Setup service date
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          Check through (optional)
          <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
        <label>
          Required plan and site
          <select value={site} onChange={(e) => {
            select(e.target.value);
            setForm('');
            setNetwork('');
          }}>
            <option value="">Group checks only</option>
            {[...sites.keys()].map((key) => (
              <option key={key}>{key}</option>
            ))}
          </select>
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
        {site && (
          <label>
            Required claim type
            <select value={form} onChange={(e) => {
              setForm(e.target.value as typeof form);
              setNetwork('');
            }}>
              <option value="">Site only</option>
              <option value="PB">Professional (837P)</option>
              <option value="HB_OUTPATIENT">Hospital outpatient (837I)</option>
            </select>
          </label>
        )}
        {form && networks.size > 0 && (
          <label>
            Required provider network
            <select value={network} onChange={(e) => setNetwork(e.target.value)}>
              <option value="">Any assigned network</option>
              {[...networks].sort().map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
        )}
      </div>
      {result.error ? (
        <p role="alert">{result.error}</p>
      ) : (
        <>
          <div role="status" className="setup-results">
            <p>
              <strong>{result.clear ? (form ? 'Claim comparison setup verified' : 'Sample setup checks passed') : 'Setup needs review'}</strong>{' '}
              · {group}
            </p>
            {site && <p>Selected site · <strong>{site}</strong></p>}
            {result.windows.map((window) => (
              <div key={window.date}>
                <p>
                  <strong>
                    {window.date === window.through
                      ? window.date
                      : window.date + ' through ' + window.through}
                  </strong>{' '}
                  · {window.gaps.length ? 'Needs review' : 'Checked'}
                </p>
                {window.gaps.length > 0 && (
                  <ul>
                    {window.gaps.map((g) => (
                      <li key={g}>
                        {actions[g]}
                        {window.changes[g] && (
                          <strong> {window.changes[g].initial} → {window.changes[g].current}</strong>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {window.unrouted.length > 0 && (
                  <p>Plans without a route · {window.unrouted.join(', ')}</p>
                )}
                <p>
                  Issuer {window.issuer} · Roster {window.roster}
                </p>
                {window.records.map((r, i) => (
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
                    <span>
                      {r.comparison
                        ? r.comparison.network + ' · ' + {
                            PB: 'Professional',
                            HB_OUTPATIENT: 'Hospital outpatient',
                            BOTH: 'Professional and hospital outpatient',
                          }[r.comparison.forms] + ' comparison'
                        : 'Claim comparison off'}
                    </span>
                    {window.records.length > 1 && r.missing.some((g) => g !== 'reportingGroup') && (
                      <small>
                        {r.missing
                          .filter((g) => g !== 'reportingGroup')
                          .map((g) => 'Route check · ' + actions[g])
                          .join(' ')}
                      </small>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
