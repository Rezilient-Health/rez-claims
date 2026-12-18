import { useState } from 'react';
import example from './mixedReceipt.json';
import { money } from './demoModel.js';

export function MixedReceipt() {
  const [resolved, setResolved] = useState<string[]>([]);
  const waiting = example.filter((row) => row.hold && !resolved.includes(row.reference));
  const held = waiting.reduce((sum, row) => sum + row.billed, 0);
  const billed = example.reduce((sum, row) => sum + row.billed, 0);
  return (
    <section className="panel mixed-receipt" aria-label="Mixed 837 rehearsal">
      <details>
        <summary>Explore a mixed 837 file · {example.length} claims</summary>
        <p>
          Replay a synthetic receipt across two employers. Changes stay in this example. Routing
          checks do not approve payment.
        </p>
        <div className="op-line" role="status">
          <strong>
            {example.length - waiting.length} routed · {waiting.length} held
          </strong>
          <span>
            {money(billed)} billed · {money(held)} on hold
          </span>
        </div>
        {example.map((row) => {
          const done = resolved.includes(row.reference);
          const hold = row.hold;
          const identity = hold?.reason === 'IDENTITY_INCOMPLETE';
          return (
            <details key={row.reference} className="routing-row">
              <summary>
                <strong>
                  Claim {row.reference} · {row.type}
                </strong>
                <span>
                  {row.group} · {money(row.billed)}
                </span>
                {hold && !done ? (
                  <b className="routing-held">
                    {hold.owner} · {identity ? 'Missing individual ID' : 'Missing location route'}
                  </b>
                ) : (
                  <b>Routed · {row.schedule}</b>
                )}
              </summary>
              <p>
                System {row.system} · Location {row.location}
              </p>
              {hold && done && (
                <p>
                  {identity
                    ? 'Benefits verified the individual ID against enrollment.'
                    : 'Pricing verified the location and effective contract.'}{' '}
                  This simulated claim can proceed to pricing.
                </p>
              )}
              {hold && !done && (
                <p>
                  {identity ? (
                    <>
                      The family ID matches {hold.rosterMatches} people. Benefits needs the
                      individual ID to confirm which member received care.
                    </>
                  ) : (
                    <>
                      Pricing needs a contract for this location on the service date. Verify the
                      location and effective dates before selecting a schedule.
                    </>
                  )}
                </p>
              )}
              {hold && (
                <SpecialistCheck
                  row={row}
                  hold={hold}
                  done={done}
                  confirm={() =>
                    setResolved((current) =>
                      done
                        ? current.filter((ref) => ref !== row.reference)
                        : [...current, row.reference],
                    )
                  }
                />
              )}
              {(!hold || done) && (
                <p>
                  <strong>
                    Plan {row.plan} · Contract {row.contract}
                  </strong>
                  <br />
                  Fee schedule {row.schedule} · Funding {row.funding}
                </p>
              )}
              <p>
                Transaction {row.transaction} · Claim segment {row.segment}
              </p>
              {row.services.map((line) => (
                <div className="op-line" key={line.line}>
                  <span>
                    Line {line.line} · {line.code} · {line.date}
                  </span>
                  <strong>{money(line.billed)}</strong>
                </div>
              ))}
            </details>
          );
        })}
        <p>
          Archive verified. The second delivery matched the original file and created no additional
          claims.
        </p>
      </details>
    </section>
  );
}

type Row = (typeof example)[number];
const blocked: Record<string, string> = {
  PERSON_UNVERIFIED: 'No individual match on the service date. Request dated enrollment evidence.',
  ENROLLMENT_AMBIGUOUS: 'Two enrollments match. Benefits must verify which record applies.',
  ROUTE_MISSING: 'No contract covers the service date. Request the effective agreement.',
  ROUTE_AMBIGUOUS: 'Two contracts match. Pricing must confirm the applicable schedule.',
};

function SpecialistCheck({
  row, hold, done, confirm,
}: {
  row: Row;
  hold: NonNullable<Row['hold']>;
  done: boolean;
  confirm: () => void;
}) {
  const [sample, select] = useState('');
  const check = hold.checks.find((item) => item.sample === sample);
  const identity = hold.reason === 'IDENTITY_INCOMPLETE';
  const source = identity ? 'enrollment' : 'contract';
  const verified = check?.status === 'matched' && check.reason === null &&
    check.dates.length === row.services.length &&
    check.dates.every((line, i) =>
      line.date === row.services[i].date && line.individualMatches === 1 && line.date <= check.end,
    );
  return (
    <section className="routing-check" aria-label={hold.owner + ' evidence'}>
      <strong>{hold.owner} · {done ? 'Confirmed in this rehearsal' : 'Compare evidence'}</strong>
      {!done && (
        <select
          aria-label={'Sample ' + source}
          value={sample}
          onChange={(event) => select(event.target.value)}
        >
          <option value="">Choose a sample {source}</option>
          <option value="expired">Expired {source}</option>
          <option value="overlap">Overlapping {source}s</option>
          <option value="verified">One effective {source}</option>
        </select>
      )}
      {check && (
        <div aria-live="polite">
          {check.dates.map((line, i) => (
            <div className="op-line" key={i}>
              <span>Service date · {line.date}</span>
              <span>{identity ? 'Enrollment' : 'Contract'} ends · {check.end}</span>
              <span>Individual matches · {line.individualMatches}</span>
            </div>
          ))}
          {!verified ? (
            <p><b>Keep on hold · </b>{blocked[check.reason ?? ''] ?? 'Verify the source records.'}</p>
          ) : !done && (
            <p>
              {identity
                ? 'One enrollment matches the individual ID and service date.'
                : 'One contract covers this system and location on the service date.'}{' '}
              Proposed route · {row.group} · {row.plan} · {row.contract} · {row.schedule}
            </p>
          )}
        </div>
      )}
      {(done || verified) && (
        <button
          type="button"
          className={done ? 'claim-button' : 'run-button'}
          onClick={() => {
            if (done) select('');
            confirm();
          }}
        >
          {done ? 'Restore hold' : identity ? 'Confirm individual match' : 'Confirm location contract'}
        </button>
      )}
    </section>
  );
}
