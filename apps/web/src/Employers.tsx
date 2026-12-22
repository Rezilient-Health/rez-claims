import {
  immediateCommand,
  useWorkspaceEvidence,
  useWorkspaceSubmit,
  saveDirectoryChange,
} from './commandAccess.js';
import { planRouteGap } from '@rez-claims/domain/routing-preview';
import { EmployerReadiness } from './EmployerReadiness.js';
import { EnrollmentHistory } from './EnrollmentHistory.js';
import { RegisteredRoute } from './RegisteredRoute.js';
import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EmployerChange, EmployerDirectory, type Operator } from '@rez-claims/contracts';

function field(name: string, label: string, value: string) {
  return (
    <label key={name}>
      {label}
      <input
        name={name}
        required
        pattern={'SYN-[A-Z0-9][A-Z0-9\\-]{0,30}'}
        defaultValue={value}
        maxLength={35}
      />
    </label>
  );
}
function dates() {
  return (
    <>
      <label>
        Effective from
        <input name="start" type="date" required defaultValue="2026-01-01" />
      </label>
      <label>
        Effective through
        <input name="end" type="date" required defaultValue="2026-12-31" />
      </label>
    </>
  );
}
export function Employers({
  role,
  batch,
  selection,
}: Pick<React.ComponentProps<typeof RegisteredRoute>, 'batch' | 'selection'> & { role: Operator }) {
  const submitAction = useWorkspaceSubmit();
  const client = useQueryClient();
  const [forms, setForms] = useState('');
  const [selected, select] = useState('');
  const [error, setError] = useState('');
  const key = ['operations', 'employers'];
  const { read: readEvidence } = useWorkspaceEvidence();
  const directory = useQuery({
    queryKey: key,
    queryFn: async () => {
      const response = await readEvidence('/api/employers');
      if (response.status === 409) throw Error('employer_history');
      if (!response.ok) throw Error();
      return EmployerDirectory.parse(await response.json());
    },
    retry: false,
  });
  const save = useMutation({
    ...immediateCommand,
    mutationFn: async (change: EmployerChange) => {
      const res = await saveDirectoryChange(submitAction, 'operations', change);
      if (res.status === 409 && (await res.json()).reason === 'employer_history') {
        await client.invalidateQueries({ queryKey: key });
        throw Error('Verify employer history before saving.');
      }
      if (!res.ok)
        throw Error(
          res.status === 409
            ? 'Save conflict. Check for a duplicate group, overlapping dates or a plan without a route for the whole period. Refresh and verify the history.'
            : 'Unable to save. Check your administrator session.',
        );
    },
    onSuccess: async (_, change) => {
      await client.invalidateQueries({ queryKey: key });
      setForms('');
      select(change.group);
    },
    onError: (e) => setError(e.message),
  });
  if (directory.isError)
    return (
      <p role="alert">
        {directory.error.message === 'employer_history'
          ? 'Employer history needs verification. Check the original group revisions and audit records before continuing.'
          : 'Unable to load groups. Check administrator access.'}
      </p>
    );
  if (!directory.data) return <p>Loading groups…</p>;
  const { history, people } = directory.data;
  const groups = history.flatMap((e) =>
    e.change.action === 'register_employer' ? [e.change.group] : [],
  );
  const group = selected || groups[0] || '';
  const events = history.filter((e) => e.change.group === group);
  const plans = [
    ...new Set(events.flatMap((e) => (e.change.action === 'add_route' ? [e.change.plan] : []))),
  ];
  function submit(event: FormEvent<HTMLFormElement>, action: EmployerChange['action']) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const network = fields.network;
    delete fields.network;
    const confirmed = fields.confirmed === 'on';
    delete fields.confirmed;
    const parsed = EmployerChange.safeParse({
      ...(action === 'add_route' && forms ? { comparison: { network, forms, confirmed } } : {}),
      ...fields,
      action,
      ...(action === 'register_employer' ? { revision: 0 } : { group, revision: events.length }),
    });
    if (!parsed.success)
      return setError(
        'Use uppercase synthetic codes beginning with SYN- and complete every field.',
      );
    if (action !== 'register_employer' && String(fields.start) > String(fields.end))
      return setError('The end date must be on or after the start date.');
    if (parsed.data.action === 'add_coverage') {
      const gap = planRouteGap(
        events.map((e) => e.change),
        parsed.data,
      );
      if (gap)
        return setError(
          'Coverage needs a continuous route at one site. Check the plan and location on ' +
            gap +
            ' before saving.',
        );
    }
    setError('');
    save.mutate(parsed.data);
  }
  const disabled = save.isPending || directory.isFetching;
  return (
    <>
      <section className="panel">
        <div className="tools">
          <h2>Employer groups</h2>
          {groups.length > 0 && (
            <select
              aria-label="Selected employer"
              value={group}
              onChange={(e) => {
                setForms('');
                select(e.target.value);
                setError('');
                save.reset();
              }}
              disabled={disabled}
            >
              {groups.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          )}
        </div>
        <p>
          Synthetic setup only. Register a group, add plan routes and record coverage. These records
          do not assign identity ownership or change pricing.
        </p>
        <details open={!groups.length}>
          <summary>Register a group</summary>
          <form className="op-fields" onSubmit={(e) => submit(e, 'register_employer')}>
            {field('group', 'Group code', 'SYN-A')}
            {field('issuer', 'Identifier issuer', 'SYN-ISSUER')}
            {field('roster', 'Roster version', 'SYN-LAB-1')}
            <small>
              Use the exact imported Reference data version for mixed-file eligibility. The roster
              employer must match the group code.
            </small>
            <button className="run-button" disabled={disabled}>
              Register employer
            </button>
          </form>
        </details>
      </section>
      {group && (
        <EmployerReadiness
          key={'setup-' + group}
          history={history}
          group={group}
          groups={groups}
          role={role}
        />
      )}
      {group && (
        <div className="op-grid" key={group}>
          <section className="panel">
            <div className="tools">
              <h2>Plan routes</h2>
            </div>
            <p>
              Use one dated route per site. Comparison only checks the selected claim types. Payment
              and live processing stay off.
            </p>
            <form
              className="op-fields"
              onChange={(event) => {
                const form = event.currentTarget;
                const checkbox = form.querySelector<HTMLInputElement>('input[name="confirmed"]');
                if (checkbox && event.target !== checkbox) checkbox.checked = false;
              }}
              onSubmit={(e) => submit(e, 'add_route')}
            >
              {field('plan', 'Plan code', 'SYN-BASIC')}
              {field('system', 'Health system', 'SYN-X')}
              {field('location', 'Location', 'SYN-NORTH')}
              {field('contract', 'Contract', 'SYN-AX')}
              {field('schedule', 'Schedule version', 'SYN-V1')}
              {field('funding', 'Funding account', 'SYN-FA')}
              <label>
                Claim comparison
                <select value={forms} onChange={(e) => setForms(e.target.value)}>
                  <option value="">Off</option>
                  <option value="PB">Professional</option>
                  <option value="HB_OUTPATIENT">Hospital outpatient</option>
                  <option value="BOTH">Professional and hospital outpatient</option>
                </select>
              </label>
              {forms && field('network', 'Provider network version', '')}
              {dates()}
              {forms && (
                <label key={forms + events.length} className="route-confirm">
                  <input type="checkbox" name="confirmed" required />
                  <span>I verified the network and claim types for this route.</span>
                </label>
              )}
              <button className="run-button" disabled={disabled}>
                Add route
              </button>
            </form>
          </section>
          <section className="panel">
            <div className="tools">
              <h2>Member coverage</h2>
            </div>
            <p>
              Coverage can span consecutive route versions for the same plan, system and location.
            </p>
            {!people.length ? (
              <p>Run the local scenarios to create synthetic claims identities.</p>
            ) : !plans.length ? (
              <p>Add a plan route to enable enrollment.</p>
            ) : (
              <form className="op-fields" onSubmit={(e) => submit(e, 'add_coverage')}>
                <label>
                  Claims person
                  <select name="personId" required>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.token} · {p.id.slice(0, 8)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Coverage plan
                  <select name="plan" required>
                    {plans.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </label>
                {field('eligibilityId', 'Eligibility ID', 'SYN-FAMILY')}
                {field('individual', 'Individual ID', 'SYN-IND-0')}
                {dates()}
                <button className="run-button" disabled={disabled}>
                  Add coverage
                </button>
              </form>
            )}
          </section>
        </div>
      )}
      {people.length > 0 && <EnrollmentHistory people={people} history={history} />}
      {plans.length > 0 && (
        <RegisteredRoute
          key={'comparison-' + group}
          events={history}
          group={group}
          batch={batch}
          selection={selection}
        />
      )}
      {error && <p role="alert">{error}</p>}
      {save.isSuccess && !error && <p role="status">Saved to {save.variables.group} history</p>}
      {group && (
        <section className="panel">
          <div className="tools">
            <h2>Group history · {group}</h2>
          </div>
          {events
            .slice()
            .reverse()
            .map(({ id, at, change: c }) => (
              <div className="op-line" key={id}>
                <strong>
                  {c.action === 'register_employer'
                    ? 'Registered'
                    : c.action === 'add_route'
                      ? 'Route added'
                      : 'Coverage added'}
                </strong>
                <span>
                  {c.action === 'register_employer'
                    ? c.issuer + ' · ' + c.roster
                    : c.action === 'add_route'
                      ? [
                          c.plan,
                          c.system,
                          c.location,
                          c.contract,
                          c.schedule,
                          c.funding,
                          ...(c.comparison ? [c.comparison.network] : []),
                        ].join(' · ')
                      : [
                          people.find((p) => p.id === c.personId)?.token,
                          c.plan,
                          c.eligibilityId,
                          c.individual,
                        ].join(' · ')}
                </span>
                {c.action !== 'register_employer' && (
                  <span>
                    {c.start} through {c.end}
                  </span>
                )}
                <small>
                  {new Date(at).toLocaleString()} · Audit {id}
                </small>
              </div>
            ))}
        </section>
      )}
    </>
  );
}
