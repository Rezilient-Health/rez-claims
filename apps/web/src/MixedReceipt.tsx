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
                <button
                  type="button"
                  className="run-button"
                  onClick={() =>
                    setResolved((current) =>
                      done
                        ? current.filter((ref) => ref !== row.reference)
                        : [...current, row.reference],
                    )
                  }
                >
                  {done
                    ? 'Restore hold'
                    : identity
                      ? 'Simulate verified ID'
                      : 'Simulate verified contract'}
                </button>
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
