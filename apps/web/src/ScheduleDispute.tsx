import { teamNames } from './claimTasks.js';
import { needsIndependentReviewer } from './scheduleQueue.js';
import { CorrectionReview } from './CorrectionReview.js';
import { useState } from 'react';
import type { ScheduleInbox, ScheduleCommand } from '@rez-claims/contracts';
type Row = ScheduleInbox['rows'][number];
type Case = NonNullable<Row['disputes']>[number];
const reasons = {
  RATE: 'Contract rate',
  CODING: 'Service or modifier',
  PAYMENT: 'Payment amount',
  REMITTANCE: '835 discrepancy',
};
export const adjustmentLabels = {
  SUPPLEMENT: 'Supplemental payment',
  RECOVERY: 'Recovery',
  CORRECT_835: '835 correction',
  CORRECT_POSTING: 'Posting correction',
  BALANCED: 'No difference',
};
const usd = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n / 100);
export function FinancialComparison({
  data, remaining,
}: {
  remaining?: boolean;
  data: import('@rez-claims/contracts').Adjustment;
}) {
  return (
    <div className="finance-comparison">
      <b>
        {remaining ? "Remaining schedule difference" : adjustmentLabels[data.kind]} · {usd(data.amount)}
      </b>
      <span>
        Signed schedule {data.contract} · {usd(data.expected)} expected
      </span>
      {data.entries.map((entry) => (
        <small key={entry.line}>
          Line {entry.line} · Entry {entry.entry} · {usd(entry.allowedCents)}
        </small>
      ))}
      <span>Bank · {usd(data.paid)} paid</span>
      <span>835 · {usd(data.remitted)} remitted</span>
      <span>Posting · {usd(data.posted)} applied</span>
      <small>
        Original {data.original} · Trace {data.trace} · Posting {data.posting}
      </small>
    </div>
  );
}
const decisions = {
  PROPOSE: 'Proposed for Finance review',
  AUTHORIZE: 'Authorized for internal staging',
  DECLINE: 'Adjustment declined',
  OPEN: 'Opened',
  APPEAL: 'Appeal received for independent review',
  ESCALATE: 'Escalated for independent review',
  NO_CHANGE: 'Closed without adjustment',
};
function Reference() {
  return (
    <label>
      Evidence reference
      <input
        name="reference"
        placeholder="SYN-ABCD"
        required
        pattern="SYN-[A-Z0-9]{4,24}"
        maxLength={28}
      />
      <small>Use a new synthetic reference for each decision.</small>
    </label>
  );
}
export function DisputeFields() {
  return (
    <div className="coding-request">
      <label>
        Dispute reason
        <select name="reason" required defaultValue="">
          <option value="">Choose a reason</option>
          {Object.entries(reasons).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        Disputed amount ($)
        <input name="amount" type="number" min="0" max="999999999.99" step="0.01" required />
      </label>
      <label>
        Response deadline
        <input name="deadline" type="date" required min={new Date().toISOString().slice(0, 10)} />
      </label>
      <Reference />
    </div>
  );
}
export function opening(form: HTMLFormElement) {
  const data = new FormData(form);
  return {
    reason: data.get('reason') as Case['reason'],
    amount: Math.round(Number(data.get('amount')) * 100),
    deadline: String(data.get('deadline')),
    reference: String(data.get('reference')),
  };
}
export function ScheduleDispute({
  row,
  record,
  disabled,
  save,
}: {
  row: Row;
  record: Case;
  disabled: boolean;
  save: (cmd: ScheduleCommand) => void;
}) {
  const [checked, set] = useState(false);
  const last = record.events.at(-1)!;
  const [appeal, setAppeal] = useState(false);
  const closed = last.decision === 'NO_CHANGE';
  const pending = last.decision === 'PROPOSE';
  const comparison = row.exposure?.adjustment;
  const proposal = record.events.find((event) => event.decision === 'PROPOSE');
  const declined = record.events.some((event) => event.decision === 'DECLINE');
  const canPropose =
    comparison &&
    comparison.amount > 0 &&
    comparison.amount === record.amount &&
    record.reason !== 'CODING' &&
    !proposal;
  return (
    <div className="coding-request">
      <b>
        {last.adjustment?.kind === "CORRECT_POSTING" ? "Posting discrepancy" : reasons[record.reason]} · ${(record.amount / 100).toFixed(2)}
      </b>
      <span>
        Owner · {teamNames[record.owner as keyof typeof teamNames] ?? record.owner} · Contract {record.contract}
      </span>
      <span>{closed || last.decision === 'AUTHORIZE'
        ? 'Original deadline · '
        : record.deadline < new Date().toISOString().slice(0, 10)
          ? 'Response overdue since '
          : 'Response due '}{record.deadline}</span>
      {record.events.map((e) => (
        <small key={e.reference}>
          {decisions[e.decision]} · {e.reference} · {new Date(e.recordedAt).toLocaleString()}
        </small>
      ))}
      {(pending || last.decision === 'AUTHORIZE') && !last.current && last.adjustment && (
        <>
          <b>Earlier proposal</b>
          <FinancialComparison data={last.adjustment} />
        </>
      )}
      {declined && proposal?.adjustment && (
        <details className="declined-evidence">
          <summary>Declined proposal · {usd(proposal.adjustment.amount)}</summary>
          <small>Recorded at proposal · {proposal.reference} · No adjustment authorized</small>
          <FinancialComparison data={proposal.adjustment} />
        </details>
      )}
      {last.decision === 'AUTHORIZE' ? (
        <>
          <b>{last.adjustment?.kind === 'CORRECT_POSTING' ? 'Posting correction only.' : 'Authorized for internal staging only.'} Payment remains blocked.</b>
          <CorrectionReview
            key={row.fingerprint}
            row={row}
            record={record}
            disabled={disabled}
            save={save}
          />
        </>
      ) : closed ? (
        <b>Dispute closed · Payment held</b>
      ) : needsIndependentReviewer(record) ? (
        <b>Another member of your team must review the response. Payment stays on hold.</b>
      ) : (
        <form
          onChange={(e) => {
            if ((e.target as HTMLInputElement).type !== 'checkbox') set(false);
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!checked) return;
            const data = new FormData(e.currentTarget);
            const decision = String(data.get('decision'));
            const fields = {
              taskId: row.taskId,
              requestId: record.requestId,
              fingerprint: row.fingerprint,
              sequence: record.events.length,
              reference: String(data.get('reference')),
              confirmed: true as const,
            };
            if (decision === 'PROPOSE' || decision === 'AUTHORIZE' || decision === 'DECLINE') {
              save({ ...fields, action: 'ADJUSTMENT', decision });
              return;
            }
            save({
              action: 'DISPUTE_DECISION',
              taskId: row.taskId,
              requestId: record.requestId,
              fingerprint: row.fingerprint,
              sequence: record.events.length,
              decision: data.get('decision') as 'ESCALATE' | 'APPEAL' | 'NO_CHANGE',
              reference: String(data.get('reference')),
              confirmed: true,
            });
          }}
        >
          {pending && !last.current && (
            <b>Evidence changed. Decline this proposal before reviewing the new amounts.</b>
          )}
          <label>
            Dispute decision
            <select name="decision" required defaultValue="" onChange={e => setAppeal(e.target.value === 'APPEAL')}>
              <option value="">Choose a decision</option>
              {pending ? (
                <>
                  {last.current && comparison && (
                    <option value="AUTHORIZE">Authorize for internal staging</option>
                  )}
                  <option value="DECLINE">Decline adjustment</option>
                </>
              ) : (
                <>
                  {canPropose && (
                    <option value="PROPOSE">
                      Propose {adjustmentLabels[comparison.kind].toLowerCase()} · {usd(comparison.amount)}
                    </option>
                  )}
                  {!record.events.some((event) => ['ESCALATE', 'APPEAL'].includes(event.decision)) && (
                    <>
                      <option value="ESCALATE">Escalate for review</option>
                      <option value="APPEAL">Record a received appeal</option>
                    </>
                  )}
                  <option value="NO_CHANGE">Close with no change</option>
                </>
              )}
            </select>
          </label>
          {appeal && <small>Use the appeal evidence reference. Another reviewer on this team will review the dispute by the existing deadline. No external response is sent.</small>}
          <Reference />
          <label className="schedule-check">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => set(e.target.checked)}
              required
            />
            I reviewed the response and confirm this decision. Payment stays on hold.
          </label>
          <button className="claim-button" disabled={disabled || !checked}>
            Save dispute decision
          </button>
        </form>
      )}
    </div>
  );
}
