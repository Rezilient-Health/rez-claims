import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { LocalRuns } from '@rez-claims/contracts';
import { notes, human, suggestedRoles } from './ReviewReason.js';

import { documentedHolds as inventory, HoldChecks } from '@rez-claims/contracts';
import { useMutation } from '@tanstack/react-query';
export function HoldGuide({ batch }: { batch: LocalRuns[number] }) {
  const run = useMutation({
    mutationFn: async () => {
      const response = await fetch('/api/hold-checks', { cache: 'no-store' });
      if (!response.ok) throw Error('unavailable');
      return HoldChecks.parse(await response.json());
    },
  });
  const passed = run.data?.checks.filter((c) => c.detected && c.approvalBlocked).length;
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
      <p>
        Test each reason with a separate synthetic claim and simulated advice. These checks leave
        the run unchanged.
      </p>
      <button disabled={run.isPending} onClick={() => run.mutate()}>
        {run.isPending ? 'Checking…' : 'Run hold checks'}
      </button>
      {run.isError && <p role="alert">Checks unavailable. Try again.</p>}
      {run.data && (
        <p role="status">
          {passed} of {inventory.length} checks detected the expected hold and blocked approval.
          Clean claim {run.data.controlPassed ? 'passed' : 'failed'} preflight.
        </p>
      )}
      {visible.map(({ code, claims }) => {
        const [title, description, action] = notes[code]!;
        const check = run.data?.checks.find((c) => c.code === code);
        const suggested = suggestedRoles([code]);
        return (
          <details className="routing-row" key={code}>
            <summary>
              <strong>{title}</strong>
              <span>{claims.length ? claims.length + ' held' : 'Not observed'}</span>
              <b>{suggested.length ? 'Suggested · ' + suggested[0] : 'Reviewer guidance'}</b>
            </summary>
            {check && (
              <p>
                <strong>Synthetic check</strong> ·{' '}
                {!check.detected
                  ? 'Expected hold missing'
                  : check.approvalBlocked
                    ? 'Hold detected · Approval blocked'
                    : 'Approval was not blocked'}
              </p>
            )}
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
