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
const decisions = {
  OPEN: 'Opened',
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
  const closed = last.decision === 'NO_CHANGE';
  return (
    <div className="coding-request">
      <b>
        {reasons[record.reason]} · ${(record.amount / 100).toFixed(2)}
      </b>
      <span>
        Owner · {record.owner} · Contract {record.contract}
      </span>
      <span>Response due {record.deadline}</span>
      {record.events.map((e) => (
        <small key={e.reference}>
          {decisions[e.decision]} · {e.reference} · {new Date(e.recordedAt).toLocaleString()}
        </small>
      ))}
      {closed ? (
        <b>Dispute closed · Payment held</b>
      ) : last.decision === 'ESCALATE' && last.mine ? (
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
            save({
              action: 'DISPUTE_DECISION',
              taskId: row.taskId,
              requestId: record.requestId,
              fingerprint: row.fingerprint,
              sequence: record.events.length,
              decision: data.get('decision') as 'ESCALATE' | 'NO_CHANGE',
              reference: String(data.get('reference')),
              confirmed: true,
            });
          }}
        >
          <label>
            Dispute decision
            <select name="decision" required defaultValue="">
              <option value="">Choose a decision</option>
              {last.decision === 'OPEN' && (
                <option value="ESCALATE">Escalate for independent review</option>
              )}
              <option value="NO_CHANGE">Close without adjustment</option>
            </select>
          </label>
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
