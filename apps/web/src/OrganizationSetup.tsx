import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { EmployerChange, type PaymentSetupBoard } from '@rez-claims/contracts';
import { useEmployerDirectory } from './useEmployerDirectory.js';
import { usePaymentBoard } from './PaymentIntegrations.js';
import './organizationSetup.css';

const registration = {
  group: 'Employer group',
  issuer: 'Identifier issuer',
  roster: 'Roster version',
};
const route = {
  plan: 'Plan',
  system: 'Health system',
  location: 'Site',
  contract: 'Contract',
  schedule: 'Fee schedule version',
  funding: 'Funding reference',
};
const sections = ['Organization', 'Plan and funding', 'Connection'];
const settings = '/operations?tab=Settings&section=payments&view=Integration';

export function OrganizationSetup({ payments }: { payments: boolean }) {
  const [selected, pick] = useState('');
  const [error, warn] = useState('');
  const [adding, add] = useState(false);
  const [draft, review] = useState<EmployerChange>();
  const [confirmed, confirm] = useState(false);
  const board = usePaymentBoard(['operations', 'onboarding'], payments);
  function reset() {
    warn('');
    review(undefined);
    confirm(false);
  }
  const { directory, save } = useEmployerDirectory(
    (change) => {
      reset();
      add(false);
      pick(change.group);
    },
    (message) => {
      warn(message);
      confirm(false);
      void directory.refetch();
    },
  );
  const changes = directory.data?.history.map((h) => h.change) ?? [];
  const groups = changes.flatMap((c) => (c.action === 'register_employer' ? [c.group] : []));
  const history = changes.filter((c) => c.group === selected);
  const routes = history.filter((c) => c.action === 'add_route');
  const step = !selected ? 0 : adding || !routes.length ? 1 : 2;
  const locked = save.isPending || directory.isFetching;
  const fields = step === 0 ? registration : route;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || draft || step === 2) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (!values.groupName) delete values.groupName;
    const parsed = EmployerChange.safeParse(
      step === 0
        ? { ...values, action: 'register_employer', revision: 0 }
        : { ...values, action: 'add_route', group: selected, revision: history.length },
    );
    if (!parsed.success)
      return warn('Use uppercase synthetic references beginning with SYN- and valid dates.');
    const change = parsed.data;
    if (change.action === 'register_employer' && groups.includes(change.group))
      return warn('Already registered. Select this employer to resume setup.');
    if (change.action === 'add_route' && change.end < change.start)
      return warn('The end date must be on or after the start date.');
    reset();
    review(change);
  }
  const profiles = board.data?.rows.filter((r) => r.provisionedGroup === selected) ?? [];
  return (
    <section className="panel org-setup" aria-label="Organization onboarding">
      <div className="org-actions">
        <div>
          <h2>Organization onboarding</h2>
          <span>Integration · Synthetic workspace</span>
        </div>
        <Link className="claim-button" to="/operations?tab=Claims&view=Integration">
          Integration queue
        </Link>
      </div>
      <ol>
        {sections.map((s, i) => (
          <li key={s} aria-current={step === i ? 'step' : undefined}>
            <b>{i < step ? '✓' : i + 1}</b>
            {s}
          </li>
        ))}
      </ol>
      {directory.isError ? (
        <div role="alert">
          Employer history unavailable.{' '}
          <button className="claim-button" onClick={() => directory.refetch()}>
            Retry
          </button>
        </div>
      ) : directory.isPending ? (
        <p role="status">Loading employer history…</p>
      ) : (
        <>
          <label>
            Start or resume
            <select
              value={selected}
              disabled={locked || !!draft}
              onChange={(e) => {
                reset();
                add(false);
                pick(e.target.value);
              }}
            >
              <option value="">New employer group</option>
              {groups.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </label>
          {step !== 2 ? (
            <form key={selected} onSubmit={submit}>
              <h3>{step === 0 ? 'Register an employer group' : 'Add a dated plan route'}</h3>
              <p>
                {step === 0
                  ? 'Use the issuer and roster from the approved eligibility source.'
                  : 'Use approved references for one site. Claim comparison starts off.'}{' '}
                Use synthetic names and SYN- reference codes.
              </p>
              <fieldset disabled={locked || !!draft} className="org-fields">
                {step === 0 && <label>Group name (optional)<input name="groupName" maxLength={80} autoComplete="off" /></label>}
                {Object.entries(fields).map(([name, title]) => (
                  <label key={name}>
                    {title}
                    <input
                      name={name}
                      required
                      autoComplete="off"
                      maxLength={35}
                      placeholder="SYN-"
                    />
                  </label>
                ))}
                {step === 1 && (
                  <>
                    <label>
                      Effective from
                      <input type="date" name="start" required />
                    </label>
                    <label>
                      Effective through
                      <input type="date" name="end" required />
                    </label>
                  </>
                )}
              </fieldset>
              {draft ? (
                <>
                  <label className="org-confirm">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      disabled={locked}
                      onChange={(e) => confirm(e.target.checked)}
                    />
                    I checked these references against the approved records for {draft.group}.
                  </label>
                  <div className="org-actions">
                    <button
                      type="button"
                      className="claim-button"
                      disabled={locked}
                      onClick={reset}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="claim-button primary"
                      disabled={
                        locked || !confirmed || (step === 1 && draft.revision !== history.length)
                      }
                      onClick={() => save.mutate(draft)}
                    >
                      {step === 0 ? 'Register group' : 'Save plan route'}
                    </button>
                  </div>
                  {step === 1 && draft.revision !== history.length && (
                    <p role="alert">Group changed. Edit and review the latest route.</p>
                  )}
                </>
              ) : (
                <div className="org-actions">
                  {adding && (
                    <button
                      className="claim-button"
                      type="button"
                      onClick={() => {
                        reset();
                        add(false);
                      }}
                    >
                      Cancel
                    </button>
                  )}
                  <button className="claim-button primary" disabled={locked}>
                    Review {step === 0 ? 'organization' : 'route'}
                  </button>
                </div>
              )}
              {error && <p role="alert">{error}</p>}
            </form>
          ) : (
            <>
              <div className="org-routes">
                <h3>Saved routes · {selected}</h3>
                {routes.map((r) => (
                  <div key={r.revision}>
                    <strong>
                      {r.plan} · {r.system} · {r.location}
                    </strong>
                    <span>
                      {r.start} through {r.end}
                    </span>
                    <span>
                      Contract {r.contract} · Schedule {r.schedule} · Funding {r.funding}
                    </span>
                  </div>
                ))}
                <div className="org-actions">
                  <button className="claim-button" onClick={() => add(true)}>
                    Add another route
                  </button>
                  <Link className="claim-button" to={'/operations?tab=Employers&group=' + selected}>
                    Review eligibility
                  </Link>
                </div>
              </div>
              <h3>Payment connection</h3>
              {payments && board.isPending ? (
                <p role="status">Checking assigned connections…</p>
              ) : payments && board.isError ? (
                <button className="claim-button" onClick={() => board.refetch()}>
                  Retry connection lookup
                </button>
              ) : profiles.length ? (
                <Connections rows={profiles} />
              ) : (
                <div className="org-routes">
                  <strong>Provisioning required · Integration</strong>
                  <span>
                    Request an approved sandbox account for {selected}. Include the funding
                    reference for each site. Keep bank details and credentials out of claims.
                  </span>
                  {payments && (
                    <button
                      className="claim-button"
                      disabled={board.isFetching}
                      onClick={() => board.refetch()}
                    >
                      Check again
                    </button>
                  )}
                </div>
              )}
              <p>
                Benefits checks enrollment. Finance verifies rates and funding. Registering a route
                does not activate processing or approve a payment.
              </p>
            </>
          )}
        </>
      )}
      {step === 0 && payments && board.isSuccess && !!board.data.rows.length && (
        <div>
          <h3>Existing connections</h3>
          <p>Continue an assigned connection without registering another group.</p>
          <Connections rows={board.data.rows} />
        </div>
      )}
    </section>
  );
}

function Connections({ rows }: { rows: PaymentSetupBoard }) {
  return (
    <div className="org-connections">
      {rows.map((r) => (
        <Link key={r.id} to={settings + '&connection=' + r.id}>
          <div>
            <strong>
              {r.stripe
                ? r.stripe.payer + ' · Stripe Connect'
                : r.provider === 'sandbox-bank'
                  ? 'Test bank'
                  : 'Alternate test bank'}
            </strong>
            <span>
              {r.organization} · {r.provisionedGroup} · {r.account.slice(0, 8)} · {r.destination}
            </span>
          </div>
          <b>
            {!r.available
              ? 'Unavailable'
              : r.current
                ? 'Active'
                : r.status === 'tested'
                  ? 'Finance review'
                  : r.status === 'verified'
                    ? 'Activate connection'
                    : r.status === 'new'
                      ? 'Start setup'
                      : 'Review connection'}
          </b>
        </Link>
      ))}
    </div>
  );
}
