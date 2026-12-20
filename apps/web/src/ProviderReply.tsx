import { useState } from 'react';
import { ReplyVersion, rosterNotes, rosterOutcome, type LocalCommand, type LocalRuns } from '@rez-claims/contracts';

export function ProviderReply({claim, disabled, submit}: {
  claim: LocalRuns[number]['claims'][number];
  disabled: boolean;
  submit: (command: Extract<LocalCommand,{action:'review_update'}>) => void;
}) {
  const records = claim.updates.flatMap(u => u.roster_record ?? []);
  const last = records.at(-1);
  const pending = last?.step === 'RECEIVED';
  const choices = ReplyVersion.options.filter(v => !records.some(r => r.version === v));
  const [selected, select] = useState('');
  const [confirmed, confirm] = useState(false);
  const result = pending ? rosterOutcome(last.periods,last.date) : 'PENDING';
  const save = () => submit({
    id:claim.id, version:claim.version, action:'review_update', operation:'NOTE', owner:'BENEFITS',
    rosterStep:{version:pending ? last.version : ReplyVersion.parse(selected),
      step:pending ? 'CHECKED' : 'RECEIVED', confirmed:true}, note:rosterNotes[result],
  });
  return <section className="zero-decision provider-reply" aria-label="Provider roster response">
    <strong>{pending ? 'Compare provider evidence' : last ? 'Roster reviewed' : 'Benefits · Provider roster'}</strong>
    {last && <>
      <small>{last.version} · Simulated response</small>
      {pending ? <>
        <div className="provider-source">
          <strong>837 line {last.line} · {last.date}</strong>
          <span>Billing NPI · {last.provider}</span>
          <span>Original roster · No active match</span>
        </div>
        <strong>Updated roster · {last.provider}</strong>
        {last.periods.map(p => <span key={p.end}>{p.start} – {p.end}</span>)}
        <p>{rosterNotes[result]}</p>
        <label className="zero-confirm">
          <input type="checkbox" checked={confirmed} disabled={disabled}
            onChange={e=>confirm(e.target.checked)} />
          <span>I compared the provider and service date with the updated roster.</span>
        </label>
        <button className="run-button" disabled={disabled || !confirmed} onClick={save}>
          Confirm and save finding
        </button>
      </> : <p>{rosterNotes[last.result]}</p>}
    </>}
    {!pending && last?.result !== 'RECHECK_PROVIDER' && choices.length > 0 && <details>
      <summary>Simulate a roster response</summary>
      <label>Sample reply
        <select value={selected} disabled={disabled} onChange={e=>select(e.target.value)}>
          <option value="">Choose a sample</option>
          {choices.map(v=><option key={v} value={v}>{v} · {v === 'SYN-ROSTER-A' ?
            'Active' : v === 'SYN-ROSTER-B' ? 'Expired' : 'Overlapping'}</option>)}
        </select>
      </label>
      <button className="claim-button" disabled={!selected || disabled} onClick={save}>Receive sample roster</button>
    </details>}
    <small>Local simulation only. The original roster and payment hold stay in place.</small>
  </section>;
}
