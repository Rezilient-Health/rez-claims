import { useState } from 'react';
import type { EmployerDirectory } from '@rez-claims/contracts';
import { coverageLookup } from '@rez-claims/domain/routing-preview';

export function EnrollmentHistory({ people, history }: EmployerDirectory) {
  const [selected, select] = useState('');
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const person = people.find((p) => p.id === selected);
  const terms = history
    .flatMap(({ id, change }) =>
      change.action === 'add_coverage' && change.personId === person?.id ? [{ id, ...change }] : [],
    )
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const lookup = coverageLookup(terms);
  const dates = second ? [first, second] : [first];
  const match = (dates: string[]) => {
    const result = lookup({ personId: selected, dates });
    return 'reason' in result ? result.reason : result.group + ' · ' + result.plan;
  };
  return (
    <section className="panel" aria-label="Enrollment history">
      <div className="tools">
        <h2>Enrollment history</h2>
      </div>
      <p>
        Check coverage across all registered groups. Enter a second service date to check whether
        both lines can be reported under one group and plan. Coverage does not assign identity
        ownership.
      </p>
      <div className="op-fields">
        <label>
          Enrollment member
          <select value={person?.id ?? ''} onChange={(e) => select(e.target.value)}>
            <option value="">Choose a member</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.token} · {p.id.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
        <label>
          First service date
          <input
            type="date"
            max="9999-12-31"
            value={first}
            onChange={(e) => setFirst(e.target.value)}
          />
        </label>
        <label>
          Second service date (optional)
          <input
            type="date"
            max="9999-12-31"
            value={second}
            onChange={(e) => setSecond(e.target.value)}
          />
        </label>
      </div>
      {person && (
        <>
          <div role="status">
            {!first || dates.some((date) => date.length !== 10) ? (
              <p>Enter a valid first service date to check coverage.</p>
            ) : (
              <>
                {dates.map((date, i) => (
                  <div className="op-line" key={i}>
                    <span>{date}</span>
                    <strong>{match([date])}</strong>
                  </div>
                ))}
                {second && <p>Combined claim · {match(dates)}</p>}
              </>
            )}
          </div>
          {terms.length === 0 ? (
            <p>No registered enrollment for this member.</p>
          ) : (
            terms.map((t) => (
              <div className="op-line" key={t.id}>
                <strong>
                  {t.group} · {t.plan}
                </strong>
                <span>
                  {t.start} through {t.end}
                </span>
                <small>
                  {t.eligibilityId} · {t.individual}
                </small>
              </div>
            ))
          )}
        </>
      )}
    </section>
  );
}
