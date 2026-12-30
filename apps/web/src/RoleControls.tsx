import { useState, type ReactNode } from 'react';
import { reviewTeams, type LocalRuns } from '@rez-claims/contracts';

const actions = {
  ESCALATE: 'Request specialist review',
  ASSIGN: 'Assign without escalating',
  NOTE: 'Add a note',
};

export function RoutingFields({ owner, suggested, disabled }: {
  owner: LocalRuns[number]['claims'][number]['owner'];
  suggested: string[];
  disabled: boolean;
}) {
  const [operation, choose] = useState('ESCALATE');
  const teams = reviewTeams.filter(t => operation === 'ESCALATE' ? t !== 'REVIEWER' : t !== owner);
  const preferred = teams.find(t => suggested[0]?.toUpperCase() === t);
  return <fieldset className="role-fields" disabled={disabled}>
    <label>Next step
      <select value={operation} onChange={e => choose(e.target.value)}>
        {Object.entries(actions).map(([key, label]) => (owner || key !== 'NOTE') &&
          <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    {operation !== 'NOTE' && <label>Assign to role
      <select name="team" key={operation} defaultValue={preferred ?? ''} required>
        <option value="" disabled>Choose a team</option>
        {teams.map(t => <option key={t} value={t}>{t[0]}{t.slice(1).toLowerCase()}</option>)}
      </select>
    </label>}
    <label>Internal note · synthetic only
      <input name="note" required minLength={3} maxLength={240} pattern="[a-zA-Z .,!?'\x2D]{3,240}"
        placeholder="No patient details or IDs" />
    </label>
    <button className="run-button" value={operation}>{actions[operation as keyof typeof actions]}</button>
  </fieldset>;
}

const replies = ['999_ACCEPTED', '999_REJECTED', 'TA1_REJECTED'] as const;
type Reply = typeof replies[number];
export function ReplyChoice({ pending, sandbox, children }: {
  pending: Reply | undefined;
  sandbox: boolean;
  children: (response: Reply) => ReactNode;
}) {
  const [selection, choose] = useState('');
  if (pending) return children(pending);
  if (sandbox) return <>{replies.map(children)}</>;
  const selected = replies.find(r => r === selection);
  return <details className="role-fields reply-evidence">
    <summary>Test controls · Simulate gateway reply</summary>
    <label>Simulated 835 response
      <select value={selection} onChange={e => choose(e.target.value)}>
        <option value="">Choose a response</option>
        <option value="999_ACCEPTED">999 · Accepted</option>
        <option value="999_REJECTED">999 · Transaction rejected</option>
        <option value="TA1_REJECTED">TA1 · Interchange rejected</option>
      </select>
    </label>
    {selected && children(selected)}
  </details>;
}
