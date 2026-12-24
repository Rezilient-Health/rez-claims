import { FamilyDeductible, PlanTerms, type FamilyDesign } from './FamilyDeductible.js';
import { standard, high, initial } from './benefitExamples.js';
import { useState } from 'react';
import { LabEvent, type LabOpening, type LabPlan } from '@rez-claims/contracts';
import { openingImpact, sameDayComparison, benefitImpact } from '@rez-claims/domain/benefit-lab';
import { money } from './demoModel.js';

function parseDollars(raw: string) {
  const parts = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(raw);
  return parts ? Number(parts[1]) * 100 + Number((parts[2] ?? '').padEnd(2, '0')) : Number.NaN;
}
const samples: LabEvent[] = [
  { kind: 'service', id: 'SYN-1', member: 'Subscriber', date: '2026-03-10', allowed: 100000 },
  { kind: 'service', id: 'SYN-2', member: 'Dependent', date: '2026-04-10', allowed: 100000 },
];
const signed = (cents: number) => (cents < 0 ? '−' : cents > 0 ? '+' : '') + money(Math.abs(cents));
function CreditChanges({ credits }: { credits: { from: LabOpening; to: LabOpening }[] }) {
  return credits.map(({ from, to }) => (
    <div className="op-line" key={to.year}>
      <strong>{to.year} closing deductible credits</strong>
      {(['Subscriber', 'Dependent'] as const).map(member =>
        from[member] !== to[member] && (
          <span key={member}>{member} {money(from[member])} → {money(to[member])}</span>
        )
      )}
      <small>Family {money(from.Subscriber + from.Dependent)} → {money(to.Subscriber + to.Dependent)}</small>
    </div>
  ));
}

function PlanCard({
  title,
  plan,
  opening,
  events,
}: {
  title: string;
  plan: LabPlan;
  opening: LabOpening[];
  events: LabEvent[];
}) {
  const { result, comparison } = sameDayComparison(plan, opening, events);
  const changed = opening.some((b) =>
    initial.some(
      (o) => b.year === o.year && (o.Subscriber !== b.Subscriber || o.Dependent !== b.Dependent),
    ),
  );
  const correction = changed ? openingImpact(plan, initial, opening, events) : undefined;
  const impact = events.length > samples.length ? benefitImpact(plan, opening, events) : undefined;
  const total = result.rows?.reduce((sum, row) => sum + row.responsibility, 0) ?? 0;
  const amount = result.rows?.reduce((sum, row) => sum + row.allowed, 0) ?? 0;
  return (
    <section className="panel benefit-results" aria-label={title}>
      <div className="tools">
        <h2>{title}</h2>
      </div>
      <PlanTerms plan={plan} />
      {result.hold ? (
        <div role="alert">
          {result.missingYears ? (
            <>
              <strong>Missing opening balances</strong>
              {result.missingYears.map(({ year, services }) => (
                <p key={year}>
                  {year} · {services.join(', ')}
                </p>
              ))}
              <p>Choose Available under Opening balances to recalculate the full comparison.</p>
            </>
          ) : (
            <p>{result.hold}. Restore the inputs to see the split.</p>
          )}
        </div>
      ) : (
        <>
          <div className="op-line">
            <strong>Member {money(total)}</strong>
            <strong>Plan {money(amount - total)}</strong>
            <span>Allowed {money(amount)}</span>
          </div>
          {correction && (
            <section aria-label="Opening balance comparison">
              <h3>Change from sample balances</h3>
              <p>
                Member {signed(correction.memberDelta)} · Plan {signed(correction.planDelta)}
              </p>
              {!correction.changes.length && <p>Service amounts are unchanged.</p>}
              <CreditChanges credits={correction.credits} />
              {correction.changes.map(({ from, to }) => (
                <div key={to.id} className="op-line">
                  <strong>
                    {to.id} · {to.member} · {to.date}
                  </strong>
                  <span>
                    Deductible {money(from.deductible)} → {money(to.deductible)}
                  </span>
                  <span>
                    Member {money(from.responsibility)} → {money(to.responsibility)}
                  </span>
                  <span>
                    Plan {money(from.planShare)} → {money(to.planShare)}
                  </span>
                </div>
              ))}
            </section>
          )}
          {impact && (
            <section aria-label="Latest benefit change" aria-live="polite">
              <h3>Latest change · {impact.event.id}</h3>
              {impact.replay ? (
                <p>Replay ignored. Member and plan amounts are unchanged.</p>
              ) : (
                <>
                  <p>
                    Member {signed(impact.memberDelta)} · Plan {signed(impact.planDelta)}
                  </p>
                  <CreditChanges credits={impact.credits} />
                  {impact.changes.map(({ id, from, to }) => (
                    <div className="op-line" key={id}>
                      <strong>
                        {id} · {to?.member ?? from?.member} ·{' '}
                        {!from ? 'Added' : !to ? 'Reversed' : 'Recalculated'}
                      </strong>
                      <span>
                        Member {money(from?.responsibility ?? 0)} → {money(to?.responsibility ?? 0)}
                      </span>
                      <span>
                        Plan {money(from?.planShare ?? 0)} → {money(to?.planShare ?? 0)}
                      </span>
                      <small>
                        Deductible {money(from?.deductible ?? 0)} → {money(to?.deductible ?? 0)} ·
                        {plan.copay ? 'Copay ' + money(from?.copay ?? 0) + ' → ' + money(to?.copay ?? 0) + ' · ' : ''}
                        Coinsurance {money(from?.coinsurance ?? 0)} → {money(to?.coinsurance ?? 0)}
                      </small>
                    </div>
                  ))}
                </>
              )}
            </section>
          )}
          {comparison && (
            <section aria-label="Same-day comparison">
              <h3>Same-day services</h3>
              <p>Entry order → reverse order for each date. The example keeps entry order.</p>
              <strong>{comparison.memberDelta
                ? `Member change ${signed(comparison.memberDelta)} · Plan change ${signed(comparison.planDelta)}`
                : 'Combined member and plan shares are unchanged.'}</strong>
              {comparison.services.map(({ row, alternative }) => (
                <div className="op-line same-day-service" key={row.id}>
                  <strong>{row.id} · {row.member} · {row.date}</strong>
                  <span>Member</span>
                  <span>{money(row.responsibility)} → {money(alternative.responsibility)}</span>
                  <small>Plan {money(row.planShare)} → {money(alternative.planShare)}</small>
                  <small>Deductible {money(row.deductible)} → {money(alternative.deductible)}</small>
                  {!!plan.copay && <small>Copay {money(row.copay)} → {money(alternative.copay)}</small>}
                  <small>Coinsurance {money(row.coinsurance)} → {money(alternative.coinsurance)}</small>
                </div>
              ))}
              {comparison.credits.length
                ? <CreditChanges credits={comparison.credits} />
                : <p>Closing deductible credits are unchanged.</p>}
            </section>
          )}
          {result.rows.map((r) => (
            <div className="op-line" key={r.id}>
              <strong>
                {r.id} · {r.member} · {r.date}
              </strong>
              <span>
                Deductible {money(r.deductible)}{plan.copay ? ' + copay ' + money(r.copay) : ''} + coinsurance {money(r.coinsurance)}
              </span>
              <span>
                Member {money(r.responsibility)} · Plan {money(r.planShare)}
              </span>
              <small>
                {r.individualRemaining !== null && <>Individual remaining {money(r.individualRemaining)} · </>}
                Family remaining{' '}
                {money(r.familyRemaining)}
              </small>
            </div>
          ))}
          {result.balances.map((b) => (
            <div key={b.year} className="op-line">
              <strong>{b.year} family deductible</strong>
              <span>
                {money(b.Subscriber + b.Dependent)} of {money(plan.family)}
              </span>
              <progress
                aria-label={b.year + ' family deductible'}
                value={b.Subscriber + b.Dependent}
                max={plan.family}
              />
            </div>
          ))}
          <p>
            Replays ignored · {result.replays} · Reversed services · {result.reversed.length}
          </p>
        </>
      )}
    </section>
  );
}
export function BenefitLab() {
  const [events, update] = useState<LabEvent[]>(samples);
  const [design, setDesign] = useState<FamilyDesign>('EMBEDDED');
  const [member, choose] = useState('Subscriber');
  const [date, changeDate] = useState('2026-02-01');
  const [amount, charge] = useState('500.00');
  const [availability, setAvailability] = useState('Available');
  const [copay, setCopay] = useState(0);
  const [hsa, setHsa] = useState(true);
  const [credits, edit] = useState<Record<string, string>>({});
  const credit = (year: LabOpening, member: 'Subscriber' | 'Dependent') =>
    credits[year.year + member] ?? (year[member] / 100).toFixed(2);
  const opening = initial
    .filter((b) => availability !== 'Missing' && availability !== 'Missing ' + b.year)
    .map((b) => ({
      year: b.year,
      Subscriber: parseDollars(credit(b, 'Subscriber')),
      Dependent: parseDollars(credit(b, 'Dependent')),
    }));
  const id = 'SYN-' + (events.length + 1);
  const parsed = LabEvent.safeParse({
    id,
    kind: 'service',
    member,
    date,
    allowed: parseDollars(amount),
  });
  const reversed = new Set(events.flatMap((e) => (e.kind === 'reverse' ? [e.target] : [])));
  const limit = events.length >= 100;
  return (
    <>
      <section className="panel benefit-lab">
        <div className="tools">
          <h2>Benefit comparison</h2>
          <button
            className="claim-button"
            disabled={events !== samples}
            onClick={() => {
              update([
                samples[0]!,
                {
                  kind: 'service',
                  id: 'SYN-2',
                  member: 'Dependent',
                  date: '2026-03-10',
                  allowed: 100000,
                },
              ]);
            }}
          >
            Try same-day services
          </button>
          <button
            className="claim-button"
            disabled={events !== samples}
            onClick={() => {
              update([
                ...samples,
                {
                  kind: 'service',
                  id: 'SYN-3',
                  date: '2027-01-01',
                  member: 'Subscriber',
                  allowed: 50000,
                },
              ]);
              setAvailability('Missing 2027');
            }}
          >
            Try year rollover
          </button>
          <button
            className="claim-button"
            onClick={() => {
              update(samples);
              edit({});
              choose('Subscriber');
              changeDate('2026-02-01');
              charge('500.00');
              setAvailability('Available');
              setHsa(true);
              setCopay(0);
              setDesign('EMBEDDED');
            }}
          >
            Reset examples
          </button>
        </div>
        <p>
          Fictional plans · Two people share a family limit.{" "}
          {design === 'AGGREGATE'
            ? 'Either person can meet the entire family deductible.'
            : 'Each person stops paying toward the deductible when their own or the family limit is met.'}
          {' '}The sample copay and coinsurance apply to the remaining allowance. Examples stay in this tab and never bill
          a member.
        </p>
        <p>
          Sample openings for 2026 are $600 for the subscriber and $200 for the dependent. The 2027
          sample starts at zero. Service date determines the year. Same-day services follow entry
          order.
        </p>
        <div className="op-fields">
          <label>
            Sample member
            <select value={member} onChange={(e) => choose(e.target.value)}>
              <option>Subscriber</option>
              <option>Dependent</option>
            </select>
          </label>
          <label>
            Benefit service date
            <input
              type="date"
              min="2026-01-01"
              max="2027-12-31"
              value={date}
              onChange={(e) => changeDate(e.target.value)}
            />
          </label>
          <label>
            Fictional allowance ($)
            <input
              autoComplete="off"
              inputMode="decimal"
              value={amount}
              onChange={(e) => charge(e.target.value)}
            />
          </label>
          <button
            className="run-button"
            disabled={limit || !parsed.success}
            onClick={() => {
              if (parsed.success) update([...events, parsed.data]);
            }}
          >
            Add sample service
          </button>
          <label>
            Opening balances
            <select value={availability} onChange={(e) => setAvailability(e.target.value)}>
              <option>Available</option>
              <option>Missing 2026</option>
              <option>Missing 2027</option>
              <option value="Missing">Missing both years</option>
            </select>
          </label>
          <FamilyDeductible design={design} change={setDesign} />
          <label>
            Sample copay per service
            <select value={copay} onChange={(e) => setCopay(Number(e.target.value))}>
              <option value={0}>No copay</option>
              <option value={2500}>$25</option>
              <option value={5000}>$50</option>
            </select>
          </label>
          <label>
            High deductible HSA indicator
            <select
              value={hsa ? 'Present' : 'Absent'}
              onChange={(e) => setHsa(e.target.value === 'Present')}
            >
              <option>Present</option>
              <option>Absent</option>
            </select>
          </label>
        </div>
        <details className="benefit-credits">
          <summary>Adjust opening balances</summary>
          <p>
            Enter the deductible already met before these services. Each plan checks the selected deductible limits. Missing years stay unavailable until restored above.
          </p>
          <div className="op-fields">
            {initial.flatMap((b) =>
              (['Subscriber', 'Dependent'] as const).map((member) => {
                const key = b.year + member;
                const raw = credit(b, member);
                const enabled = opening.some((row) => row.year === b.year);
                const cents = parseDollars(raw);
                const invalid = !Number.isSafeInteger(cents) || cents > 100000000;
                return (
                  <label key={key}>
                    {b.year} {member} credit ($)
                    <input
                      autoComplete="off"
                      inputMode="decimal"
                      disabled={!enabled}
                      aria-invalid={enabled && invalid}
                      value={raw}
                      onChange={(e) => edit({ ...credits, [key]: e.target.value })}
                    />
                    {enabled && invalid && (
                      <small>Enter $0 to $1,000,000 with up to two decimal places.</small>
                    )}
                  </label>
                );
              }),
            )}
          </div>
          <button className="claim-button" onClick={() => edit({})}>
            Restore sample credits
          </button>
        </details>
        {!parsed.success && (
          <p role="alert">
            Choose a date in 2026 or 2027 and a positive amount up to $1,000,000 with at most two
            decimals.
          </p>
        )}
        {limit && <p>Reset the example to start another sequence.</p>}
        <p>
          Changing the HSA indicator alone does not determine cost share. This example excludes
          other plan rules and uses half-up rounding to cents.
        </p>
      </section>
      <div className="op-grid">
        <PlanCard title="Standard example" plan={{ ...standard, design, copay }} opening={opening} events={events} />
        <PlanCard
          title="High deductible example"
          plan={{ ...high, hsa, design, copay }}
          opening={opening}
          events={events}
        />
      </div>
      <section className="panel benefit-lab">
        <div className="tools">
          <h2>Event history</h2>
        </div>
        <p>
          Replay sends the same event twice. Reverse removes its effect and recalculates later
          services.
        </p>
        {events.map((e, i) => (
          <div key={i} className="op-line">
            <strong>
              {e.id} ·{' '}
              {events.findIndex((row) => row.id === e.id) !== i
                ? 'Replay'
                : e.kind === 'reverse'
                  ? 'Reversal of ' + e.target
                  : e.member + ' · ' + e.date}
            </strong>
            {e.kind === 'service' && (
              <span>
                {money(e.allowed)} {reversed.has(e.id) && '· Reversed'}
              </span>
            )}
            {i === events.findIndex((row) => row.id === e.id) && (
              <>
                <button className="claim-button" disabled={limit} onClick={() => update([...events, e])}>
                  Replay {e.id}
                </button>
                {e.kind === 'service' && !reversed.has(e.id) && (
                  <button
                    className="claim-button"
                    disabled={limit}
                    onClick={() => update([...events, { id, kind: 'reverse', target: e.id }])}
                  >
                    Reverse {e.id}
                  </button>
                )}
              </>
            )}
          </div>
        ))}
      </section>
    </>
  );
}
