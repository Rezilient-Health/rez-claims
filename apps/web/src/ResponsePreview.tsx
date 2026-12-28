import { useState } from 'react';
import { intakeCases, previewIntake, type EdiProfile } from '@rez-claims/contracts';

export function ResponsePreview({ profile }: { profile: EdiProfile }) {
  const [scenario, select] = useState<keyof typeof intakeCases>('accepted');
  const [elapsed, edit] = useState('0');
  const result = /^\d{1,6}$/.test(elapsed) ? previewIntake(profile, scenario, Number(elapsed)) : null;
  return (
    <details className="edi-result">
      <summary>Preview 837 responses</summary>
      <p>Assume no reply has arrived since the agreed start time. This draft check sends nothing and starts no clock.</p>
      <div className="edi-fields">
        <label>
          Intake outcome
          <select aria-label="Intake outcome" value={scenario} onChange={e => select(e.target.value as typeof scenario)}>
            {Object.entries(intakeCases).map(([key, name]) =>
              <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        <label>
          Minutes elapsed
          <input value={elapsed} inputMode="numeric" maxLength={6} onChange={e => edit(e.target.value)} />
        </label>
      </div>
      {!result ? <p role="alert">Enter a whole number of minutes from 0 to 999999.</p> :
        <div aria-live="polite">
          {result.reason && <p>{result.reason}</p>}
          {result.responses.map(row => (
            <div className="edi-comparison" key={row.label}>
              <strong>{row.label} · {row.rejected ? 'Rejection' : 'Acceptance'}</strong>
              <span>{row.issuer === 'Trading partner' ? profile.partner :
                row.issuer === 'Confirm' ? 'Issuer pending' : row.issuer}</span>
              <span>{row.window ? row.window + ' min window' : 'Window pending'}</span>
              <strong>{row.status}{row.remaining ? ' · ' + Math.abs(row.remaining) + ' min' : ''}</strong>
            </div>
          ))}
          {result.responses.some(row => row.status === 'Overdue') &&
            <p>Integration checks delivery history and follows up with the issuer before any retry.</p>}
          {result.responses.some(row => row.remaining === null) &&
            <p>Admin needs written confirmation of the response rule, issuer and time window.</p>}
        </div>}
    </details>
  );
}
