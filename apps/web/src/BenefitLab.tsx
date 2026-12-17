import { useState } from 'react';
import { LabEvent, type LabOpening, type LabPlan } from '@rez-claims/contracts';
import { simulateBenefits, benefitImpact } from '@rez-claims/domain/benefit-lab';
import { money } from './demoModel.js';

const standard: LabPlan = { individual: 100000, family: 150000, memberBps: 2000, hsa: false };
const high: LabPlan = { individual: 250000, family: 400000, memberBps: 2000, hsa: true };
const initial: LabOpening[] = [
  { year: 2026, Subscriber: 60000, Dependent: 20000 },
  { year: 2027, Subscriber: 0, Dependent: 0 },
];
const samples: LabEvent[] = [
  { kind: 'service', id: 'SYN-1', member: 'Subscriber', date: '2026-03-10', allowed: 100000 },
  { kind: 'service', id: 'SYN-2', member: 'Dependent', date: '2026-04-10', allowed: 100000 },
];
const signed = (cents: number) => (cents < 0 ? '−' : cents > 0 ? '+' : '') + money(Math.abs(cents));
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
  const result = simulateBenefits(plan, opening, events);
  const impact = events.length > samples.length ? benefitImpact(plan, opening, events) : undefined;
  const ties =
    result.rows?.filter((r, _, rows) =>
      rows.some((other) => other.id !== r.id && r.date === other.date),
    ) ?? [];
  const opposite = ties.length
    ? simulateBenefits(plan, opening, events, 'opposite').rows
    : undefined;
  const total = result.rows?.reduce((sum, row) => sum + row.responsibility, 0) ?? 0;
  const amount = result.rows?.reduce((sum, row) => sum + row.allowed, 0) ?? 0;
  return (
    <section className="panel" aria-label={title}>
      <div className="tools">
        <h2>{title}</h2>
      </div>
      <p>
        {money(plan.individual)} individual · {money(plan.family)} family · {plan.memberBps / 100}%
        member coinsurance
      </p>
      {result.hold ? (
        <p role="alert">{result.hold}. Restore the inputs to see the split.</p>
      ) : (
        <>
          <div className="op-line">
            <strong>Member {money(total)}</strong>
            <strong>Plan {money(amount - total)}</strong>
            <span>Allowed {money(amount)}</span>
          </div>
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
                        Coinsurance {money(from?.coinsurance ?? 0)} → {money(to?.coinsurance ?? 0)}
                      </small>
                    </div>
                  ))}
                </>
              )}
            </section>
          )}
          {opposite && (
            <section aria-label="Same-day comparison">
              <h3>Same-day services</h3>
              <p>
                Member share in entry order → opposite order. The example below keeps entry order.
              </p>
              {ties.map((row) => {
                const alternative = opposite.find((other) => other.id === row.id)!;
                return (
                  <div className="op-line" key={row.id}>
                    <strong>
                      {row.id} · {row.member} · {row.date}
                    </strong>
                    <span>
                      {money(row.responsibility)} → {money(alternative.responsibility)}
                    </span>
                    <small>
                      Deductible {money(row.deductible)} → {money(alternative.deductible)}
                    </small>
                  </div>
                );
              })}
            </section>
          )}
          {result.rows.map((r) => (
            <div className="op-line" key={r.id}>
              <strong>
                {r.id} · {r.member} · {r.date}
              </strong>
              <span>
                Deductible {money(r.deductible)} + coinsurance {money(r.coinsurance)}
              </span>
              <span>
                Member {money(r.responsibility)} · Plan {money(r.planShare)}
              </span>
              <small>
                Individual remaining {money(r.individualRemaining)} · Family remaining{' '}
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
  const [member, choose] = useState('Subscriber');
  const [date, changeDate] = useState('2026-02-01');
  const [amount, charge] = useState('500.00');
  const [available, setAvailable] = useState(true);
  const [hsa, setHsa] = useState(true);
  const opening = available ? initial : [];
  const id = 'SYN-' + (events.length + 1);
  const parts = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(amount);
  const parsed = LabEvent.safeParse({
    id,
    kind: 'service',
    member,
    date,
    allowed: parts ? Number(parts[1]) * 100 + Number((parts[2] ?? '').padEnd(2, '0')) : 0,
  });
  const reversed = new Set(events.flatMap((e) => (e.kind === 'reverse' ? [e.target] : [])));
  const limit = events.length >= 100;
  return (
    <>
      <section className="panel">
        <div className="tools">
          <h2>Benefit comparison</h2>
          <button
            className="link"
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
            className="link"
            onClick={() => {
              update(samples);
              choose('Subscriber');
              changeDate('2026-02-01');
              charge('500.00');
              setAvailable(true);
              setHsa(true);
            }}
          >
            Reset examples
          </button>
        </div>
        <p>
          Fictional plans · Two people share a family limit. Each service uses the smaller remaining
          deductible, then member coinsurance on the rest. Examples stay in this tab and never bill
          a member.
        </p>
        <p>
          Opening amounts applied in 2026 · Subscriber $600 · Dependent $200. Both reset to zero in
          2027. Service date determines the year. Same-day services follow entry order.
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
            <select
              value={available ? 'Available' : 'Missing'}
              onChange={(e) => setAvailable(e.target.value === 'Available')}
            >
              <option>Available</option>
              <option>Missing</option>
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
        <PlanCard title="Standard example" plan={standard} opening={opening} events={events} />
        <PlanCard
          title="High deductible example"
          plan={{ ...high, hsa }}
          opening={opening}
          events={events}
        />
      </div>
      <section className="panel">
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
                <button className="link" disabled={limit} onClick={() => update([...events, e])}>
                  Replay {e.id}
                </button>
                {e.kind === 'service' && !reversed.has(e.id) && (
                  <button
                    className="link"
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
