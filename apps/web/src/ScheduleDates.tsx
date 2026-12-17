import { useQuery } from '@tanstack/react-query';
import { ScheduleCoverage } from '@rez-claims/contracts';
import { Link } from 'react-router-dom';
import { human } from './ReviewReason.js';

type Claim = ScheduleCoverage['claims'][number];
function issue(day: Claim['days'][number]) {
  if (day.invalid) return 'Missing signer';
  if (day.signed.length > 1) return 'Overlapping versions';
  if (!day.signed.length) return day.unsigned ? 'Unsigned only' : 'Coverage gap';
  return null;
}
function summary(c: Claim) {
  const flags = [...new Set(c.days.map(issue).filter(Boolean))];
  if (flags.length) return flags.join(' · ');
  return new Set(c.days.flatMap((d) => d.signed)).size > 1 ? 'Spans versions' : null;
}
export function ScheduleDates({
  batch,
  selection,
}: {
  batch: string | undefined;
  selection: React.ReactNode;
}) {
  const query = useQuery({
    queryKey: ['schedule-coverage', batch],
    enabled: !!batch,
    queryFn: async () => {
      const response = await fetch('/api/schedule-coverage?batch=' + batch, { cache: 'no-store' });
      if (!response.ok) throw Error('unavailable');
      const result = ScheduleCoverage.parse(await response.json());
      if (result.batch !== batch) throw Error('wrong batch');
      return result;
    },
  });
  const report = query.data;
  return (
    <section className="panel" aria-label="Schedule dates">
      <div className="tools">
        <h2>Schedule dates</h2>
        {selection}
      </div>
      <p>
        Compare service dates with the local schedule catalog. Date matches do not establish
        employer or provider eligibility. Pricing stays unchanged.
      </p>
      {!batch ? (
        <p>Choose a completed local run to check service dates.</p>
      ) : query.isError ? (
        <p role="alert">Could not verify schedule dates.</p>
      ) : !report ? (
        <p>Checking dates…</p>
      ) : (
        <>
          <p role="status">
            {report.claims.filter((c) => summary(c) !== null).length} of {report.claims.length}{' '}
            accepted claims need date review · {report.rejected} intake rejections excluded
          </p>
          {report.claims.map((c) => (
            <details className="routing-row" key={c.id}>
              <summary>
                <strong>{human(c.scenario.toUpperCase().replaceAll('-', '_'))}</strong>
                <span>
                  {c.days.length} service {c.days.length === 1 ? 'date' : 'dates'}
                </span>
                <b>{summary(c) ?? 'One signed version'}</b>
              </summary>
              {c.days.map((d) => (
                <p key={d.date}>
                  <strong>{d.date}</strong> · {d.lines} {d.lines === 1 ? 'line' : 'lines'} ·{' '}
                  {issue(d) ?? 'One signed version'}
                  <br />
                  {d.signed.length > 0 && (
                    <>
                      Signed · {d.signed.map((id) => id.slice(0, 8)).join(', ')}
                      <br />
                    </>
                  )}
                  {d.unsigned} proposed · {d.invalid} missing signer
                </p>
              ))}
              <Link to={'/runs?batch=' + report.batch + '&claim=' + c.id}>Open claim →</Link>
            </details>
          ))}
        </>
      )}
      {batch && (
        <button disabled={query.isFetching} onClick={() => void query.refetch()}>
          Refresh dates
        </button>
      )}
    </section>
  );
}
