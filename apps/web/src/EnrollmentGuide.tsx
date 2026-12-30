import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { EmployerChange } from '@rez-claims/contracts';
import { planRouteGap } from '@rez-claims/domain/routing-preview';
import { useEmployerDirectory } from './useEmployerDirectory.js';

type Props = { person: { id: string; token: string }; onSaved: () => void };
type Enrollment = Extract<EmployerChange, { action: 'add_coverage' }>;

export function EnrollmentGuide(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <section className="enrollment-guide" aria-label="Patient setup">
      {open ? (
        <Setup {...props} close={() => setOpen(false)} />
      ) : (
        <>
          <strong>No registered enrollment</strong>
          <span>Verify the employer and plan against the eligibility record.</span>
          <button className="claim-button" onClick={() => setOpen(true)}>
            Setup guide
          </button>
        </>
      )}
    </section>
  );
}

function Setup({ person, onSaved, close }: Props & { close: () => void }) {
  const [group, choose] = useState('');
  const [review, preview] = useState<Enrollment>();
  const [error, warn] = useState('');
  const [confirmed, confirm] = useState(false);
  const { directory, save } = useEmployerDirectory(onSaved, (message) => {
    confirm(false);
    warn(message);
    void directory.refetch();
  });
  const { history = [], people = [] } = directory.data ?? {};
  const events = history.filter((e) => e.change.group === group).map((e) => e.change);
  const groups = history.flatMap(({ change: c }) =>
    c.action === 'register_employer' ? [c.group] : [],
  );
  const plans = [...new Set(events.flatMap((c) => (c.action === 'add_route' ? [c.plan] : [])))];
  const verified =
    people.some((p) => p.id === person.id && p.token === person.token) &&
    !history.some(({ change: c }) => c.action === 'add_coverage' && c.personId === person.id);
  const busy = directory.isFetching || save.isPending;
  const stale = review && review.revision !== events.length;
  function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !verified || review) return;
    const parsed = EmployerChange.safeParse({
      ...Object.fromEntries(new FormData(event.currentTarget)),
      group,
      personId: person.id,
      action: 'add_coverage',
      revision: events.length,
    });
    if (!parsed.success || parsed.data.action !== 'add_coverage')
      return warn('Enter both synthetic IDs and valid coverage dates.');
    const entry = parsed.data;
    if (entry.start > entry.end) return warn('Coverage cannot end before it starts.');
    const gap = planRouteGap(events, entry);
    if (gap)
      return warn(
        'No continuous route at one site. Check the plan and location on ' +
          gap +
          ' with Operations.',
      );
    warn('');
    confirm(false);
    preview(entry);
  }
  return (
    <>
      <strong>
        {review ? '2 · Confirm enrollment' : '1 · Match enrollment'} · {person.token}
      </strong>
      {directory.isPending ? (
        <span role="status">Checking patient and plan routes…</span>
      ) : directory.isError ? (
        <button className="claim-button" onClick={() => directory.refetch()}>
          Retry directory check
        </button>
      ) : !verified ? (
        <p role="alert">
          Patient or coverage changed. Refresh the patient registry before continuing.
        </p>
      ) : (
        <>
          <form hidden={!!review} onSubmit={check}>
            <div className="registry-fields">
              <label>
                Employer group
                <select
                  required
                  value={group}
                  onChange={(e) => {
                    choose(e.target.value);
                    warn('');
                  }}
                >
                  <option value="">Choose employer</option>
                  {groups.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              </label>
              {group && plans.length > 0 && (
                <label>
                  Plan
                  <select key={group} name="plan" required>
                    <option value="">Choose plan</option>
                    {plans.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {!groups.length || (group && !plans.length) ? (
              <>
                <p>
                  {group
                    ? 'Add a plan route for this employer first.'
                    : 'Register the employer first.'}
                </p>
                <Link className="claim-button" to="/operations?tab=Employers">
                  Open employer setup
                </Link>
              </>
            ) : (
              group && (
                <fieldset key={group}>
                  <legend>Use synthetic eligibility records only</legend>
                  <div className="registry-fields">
                    <label>
                      Eligibility ID
                      <input name="eligibilityId" required placeholder="SYN-FAMILY" />
                    </label>
                    <label>
                      Individual ID
                      <input name="individual" required placeholder="SYN-IND-0" />
                    </label>
                    <label>
                      Effective from
                      <input name="start" required type="date" />
                    </label>
                    <label>
                      Effective through
                      <input name="end" required type="date" />
                    </label>
                  </div>
                  <button className="claim-button primary" disabled={busy}>
                    Check plan and dates
                  </button>
                </fieldset>
              )
            )}
          </form>
          {review && (
            <>
              <span>
                {review.group} · {review.plan} · {review.start} through {review.end}
              </span>
              <span>
                Eligibility ID · {review.eligibilityId} · Individual ID · {review.individual}
              </span>
              {stale ? (
                <p role="alert">The employer record changed. Go back and check the route again.</p>
              ) : (
                <>
                  <span>
                    Plan route covers the full period. Saving adds enrollment and leaves the
                    original claim and payment unchanged.
                  </span>
                  <label className="enrollment-confirm">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      disabled={busy}
                      onChange={(e) => confirm(e.target.checked)}
                    />
                    I verified the patient, employer and plan against the eligibility record.
                  </label>
                  <button
                    className="claim-button primary"
                    disabled={busy || !confirmed}
                    onClick={() => save.mutate(review)}
                  >
                    Save enrollment
                  </button>
                </>
              )}
              <button
                className="claim-button"
                disabled={busy}
                onClick={() => {
                  preview(undefined);
                  warn('');
                }}
              >
                Back
              </button>
            </>
          )}
        </>
      )}
      {error && <span role="alert">{error}</span>}
      <button className="claim-button" disabled={save.isPending} onClick={close}>
        Cancel
      </button>
    </>
  );
}
