import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Claim, LocalRuns } from '@rez-claims/contracts';
import { money, totals } from './demoModel.js';
import './duplicateReview.css';

type Row = LocalRuns[number]['claims'][number];
type RecordSummary = { reference: string; amount: number; lines: string[]; receipt?: string };

function Comparison({
  current,
  original,
  exact,
  demo = false,
  resolved = false,
}: {
  current: RecordSummary;
  original: RecordSummary;
  exact: boolean;
  demo?: boolean;
  resolved?: boolean;
}) {
  return (
    <section className="duplicate-review" aria-label="Compare submissions">
      <strong>Compare submissions</strong>
      <p>
        {demo
          ? 'Scripted comparison · The earlier submission is an example for this walkthrough.'
          : 'Both 837 submissions match on member, billing provider and service date.'}
      </p>
      <div className="duplicate-pair">
        {[original, current].map((item, i) => (
          <div key={i}>
            <strong>
              {i ? 'Current' : 'Earlier'} · {money(item.amount)}
            </strong>
            <p>Claim reference · {item.reference}</p>
            {item.lines.map((line, index) => (
              <div key={index}>{line}</div>
            ))}
            {item.receipt && (
              <Link className="claim-button" to={(demo ? '/demo/intake?receipt=' : '/operations/intake?receipt=') + item.receipt}>
                Open {i ? 'current' : 'earlier'} 837
              </Link>
            )}
          </div>
        ))}
      </div>
      <p>
        {exact
          ? 'Same reference. The current submission was rejected at intake. No payment is due on this duplicate.'
          : resolved
            ? 'Recorded finding · Separate encounters. The duplicate hold was cleared.'
            : 'Different references and matching services. A different reference alone cannot establish a separate visit. Keep the hold if the encounter is uncertain.'}
      </p>
    </section>
  );
}
export function LocalDuplicate({ claim, rows }: { claim: Row; rows: Row[] }) {
  if (!['possible-duplicate', 'exact-duplicate'].includes(claim.scenario)) return null;
  const original = rows.find((r) => r.id === claim.duplicateOf);
  if (!original?.submission || !claim.submission ||
      [claim, original].some(r => r.referenceIssues?.includes('PATIENT_LINK_MISMATCH')))
    return (
      <p role="alert">
        Comparison unavailable. Ask Operations to verify both patient links, original receipts,
        acknowledgments and review history before continuing.
      </p>
    );
  function summary(r: Row): RecordSummary {
    const s = r.submission!;
    return {
      reference: s.claimReference,
      amount: s.billedCents,
      receipt: r.receipt,
      lines: s.lines.map((l) =>
        [l.serviceDate, l.code ?? l.revenueCode, ...l.modifiers, '× ' + l.units].join(' · '),
      ),
    };
  }
  return (
    <Comparison
      current={summary(claim)}
      original={summary(original)}
      exact={claim.scenario === 'exact-duplicate'}
      resolved={claim.events.some((e) => e.action === 'RESOLVE')}
    />
  );
}

export function DemoDuplicate({ claim, includeResolved = false }: { claim: Claim; includeResolved?: boolean }) {
  const exact = ['rejected','duplicateClosed'].includes(claim.stage);
  if (
    !exact &&
    !(claim.reason === 'Potential duplicate' &&
      ((includeResolved && claim.resolved) || ['review', 'held'].includes(claim.stage)))
  )
    return null;
  const current = {
    reference: claim.id,
    amount: totals(claim).billed,
    lines: [claim.serviceDate + ' · ' + claim.facility, ...claim.lines.map((l) => l.label)],
  };
  return (
    <Comparison
      current={
        exact
          ? current
          : { ...current, lines: [...current.lines, 'Demo visit B · Checked in at 3 PM'] }
      }
      original={{
        ...current,
        reference: exact ? claim.id : 'Example prior reference',
        lines: exact ? current.lines : [...current.lines, 'Demo visit A · Checked in at 9 AM'],
      }}
      exact={exact}
      demo
      resolved={claim.resolved}
    />
  );
}

export function ConfirmEncounter({
  disabled,
  onConfirm,
}: {
  disabled: boolean;
  onConfirm: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  return (
    <div className="encounter-check">
      <label>
        <input
          disabled={disabled}
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        I reviewed both submissions and verified the simulated separate visit.
      </label>
      <button className="run-button" disabled={disabled || !confirmed} onClick={onConfirm}>
        Confirm separate encounter
      </button>
    </div>
  );
}
