import { useState } from 'react';
import { LocalCommand, type LocalRuns, type LineProposal } from '@rez-claims/contracts';
import { previewLineProposal } from '@rez-claims/domain/line-proposal';
import { money } from './demoModel.js';

type Claim = LocalRuns[number]['claims'][number];

export function ProposalSummary({ proposal: p }: { proposal: LineProposal }) {
  return (
    <div className="proposal-impact">
      <strong>
        Line {p.lineNo} · {p.code}
      </strong>
      <span>
        Payable {money(p.original)} → {money(p.proposed)}
      </span>
      <span>
        Billed {money(p.billed)} · Proposed adjustment {money(p.adjustment)}
      </span>
      <strong>
        Claim total {money(p.originalTotal)} → {money(p.proposedTotal)}
      </strong>
      <small>For review only. The original price remains in effect.</small>
    </div>
  );
}

export function LineProposalForm({
  claim,
  disabled,
  send,
}: {
  claim: Claim;
  disabled: boolean;
  send: (command: LocalCommand) => void;
}) {
  const [index, choose] = useState(0);
  const [value, edit] = useState('');
  const [reason, describe] = useState('');
  const { submission, review } = claim;
  const line = submission?.lines[index];
  const priced = review?.lines[index];
  if (!submission || !review || !line || !priced || priced.paid === null) return null;
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(value.trim());
  const cents = match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : -1;
  let proposal: LineProposal | undefined;
  if (match) {
    try {
      proposal = previewLineProposal(submission, review, line.lineNo, cents);
    } catch {
      proposal = undefined;
    }
  }
  const command = LocalCommand.safeParse({
    action: 'propose_line',
    id: claim.id,
    version: claim.version,
    lineNo: line.lineNo,
    amountCents: cents,
    reason,
  });
  return (
    <details className="line-proposal">
      <summary>Propose a line change</summary>
      <form
        className="run-controls"
        onSubmit={(e) => {
          e.preventDefault();
          if (proposal && command.success && !disabled) send(command.data);
        }}
      >
        <p>
          Ask Pricing to review a different amount. Approval pauses until a specialist returns the
          claim.
        </p>
        <label>
          Service line
          <select
            value={index}
            onChange={(e) => {
              choose(Number(e.target.value));
              edit('');
              describe('');
            }}
          >
            {submission.lines.map((l, i) => (
              <option value={i} key={l.lineNo}>
                Line {l.lineNo} · {l.code} · {money(l.billedCents)} billed
              </option>
            ))}
          </select>
        </label>
        <label>
          Proposed payable ($)
          <input
            type="text"
            inputMode="decimal"
            required
            maxLength={13}
            value={value}
            onChange={(e) => edit(e.target.value)}
            placeholder={'Current ' + money(priced.paid)}
          />
        </label>
        <div aria-live="polite">
          {proposal ? (
            <ProposalSummary proposal={proposal} />
          ) : (
            value && (
              <p>
                {cents === priced.paid
                  ? 'Enter an amount different from the current price.'
                  : 'Enter an amount from $0.00 to ' +
                    money(priced.billed) +
                    ' with up to two decimal places.'}
              </p>
            )
          )}
        </div>
        <label>
          Reason for Pricing
          <input
            required
            maxLength={240}
            value={reason}
            onChange={(e) => describe(e.target.value)}
            placeholder="Explain the rate discrepancy"
          />
        </label>
        <small>
          Use a synthetic reason with at least three characters. Omit names, identifiers and
          numbers.
        </small>
        {reason && proposal && !command.success && (
          <p>Use letters, spaces and basic punctuation.</p>
        )}
        <button className="run-button" disabled={!proposal || !command.success || disabled}>
          Send to Pricing
        </button>
      </form>
    </details>
  );
}
