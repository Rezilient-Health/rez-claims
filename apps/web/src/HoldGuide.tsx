import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { LocalRuns } from '@rez-claims/contracts';
import { notes, human, suggestedRoles } from './ReviewReason.js';

// Build handoff §8, S3 pricing and decisions. A reference entry does not mean
// its rule is enabled or that a real partner case has passed.
const inventory = [
  'MEMBER_NOT_FOUND',
  'NOT_ELIGIBLE_ON_DOS',
  'PROVIDER_NOT_ON_LIST',
  'CODE_NOT_ON_SCHEDULE',
  'AMBIGUOUS_CODE_MATCH',
  'POTENTIAL_DUPLICATE',
  'BILLED_LESS_THAN_ALLOWED',
  'INPATIENT_METHOD_UNSET',
  'SCHEDULE_NOT_SIGNED',
  'UNSUPPORTED_BILL_TYPE',
  'AI_DISAGREES',
  'AI_LOW_CONFIDENCE',
  'BALANCE_ERROR',
] as const;
export function HoldGuide({ batch }: { batch: LocalRuns[number] }) {
  const [filter, select] = useState('All reasons');
  const held = batch.claims.filter((c) => c.claim === 'HELD');
  const rows = inventory.map((code) => ({
    code,
    claims: held.filter((c) => c.reasons.includes(code)),
  }));
  const active = rows.filter((row) => row.claims.length);
  const other = held.filter((c) => !inventory.some((code) => c.reasons.includes(code)));
  const visible = rows.filter(
    (row) => filter === 'All reasons' || (filter === 'In this run') === !!row.claims.length,
  );
  const claimLink = (c: LocalRuns[number]['claims'][number]) => (
    <Link className="op-line" key={c.id} to={'/runs?batch=' + batch.id + '&claim=' + c.id}>
      <strong>{human(c.scenario.toUpperCase().replaceAll('-', '_'))}</strong>
      <span>{c.owner ? human(c.owner) : 'Unassigned'} · Open claim →</span>
    </Link>
  );
  return (
    <section className="panel" aria-label="Hold reasons">
      <div className="tools">
        <h2>Hold reasons</h2>
        <select
          aria-label="Show hold reasons"
          value={filter}
          onChange={(e) => select(e.target.value)}
        >
          {['All reasons', 'In this run', 'Not in this run'].map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      </div>
      <p>
        {active.length} of {inventory.length} documented reasons appear on current holds. A claim
        can have several reasons. This count describes the selected run and does not measure partner
        acceptance.
      </p>
      {visible.map(({ code, claims }) => {
        const [title, description, action] = notes[code]!;
        const suggested = suggestedRoles([code]);
        return (
          <details className="routing-row" key={code}>
            <summary>
              <strong>{title}</strong>
              <span>{claims.length ? claims.length + ' held' : 'Not observed'}</span>
              <b>{suggested.length ? 'Suggested · ' + suggested[0] : 'Reviewer guidance'}</b>
            </summary>
            <p>{description}</p>
            <p>
              <strong>Next step</strong> · {action}
            </p>
            {claims.map(claimLink)}
            <small>
              Internal code · <code>{code}</code>
            </small>
          </details>
        );
      })}
      {!visible.length && <p>No matching reasons.</p>}
      {filter !== 'Not in this run' && other.length > 0 && (
        <details className="routing-row">
          <summary>
            <strong>Other local holds</strong>
            <span>{other.length} held</span>
            <b>Open claims</b>
          </summary>
          {other.map(claimLink)}
        </details>
      )}
    </section>
  );
}
