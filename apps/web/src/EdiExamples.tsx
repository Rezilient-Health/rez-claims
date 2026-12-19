import { useState } from 'react';
import type { EdiProfile } from '@rez-claims/contracts';
import { compareExamples, exampleIds } from '@rez-claims/x12/examples';

export function EdiExamples({ profile }: { profile: EdiProfile }) {
  const [simulate, setSimulate] = useState(false);
  const results = compareExamples(simulate ? { ...profile, ...exampleIds } : profile);
  return (
    <section className="edi-examples" aria-label="Route comparison">
      <strong>Test the exchange</strong>
      <p>Compare the template with fixed synthetic envelopes. A match checks routing and payer ID only. It cannot confirm partner acceptance, delivery or payment.</p>
      {profile.environment === 'Test' ? (
        <div className="edi-tabs">
          <button className="claim-button" aria-pressed={!simulate} onClick={() => setSimulate(false)}>Template IDs</button>
          <button className="claim-button" aria-pressed={simulate} onClick={() => setSimulate(true)}>Example IDs</button>
        </div>
      ) : <p>Production expects P. These examples always carry T and cannot verify a production route.</p>}
      <p role="status">{simulate ? 'Using example IDs for this comparison only. Your draft stays unchanged.'
        : 'Comparing template values. Check missing or different values under Identifiers.'}</p>
      {results.map(({ format, outbound, checks, text, status }) => (
        <details key={format} className="edi-result">
          <summary>
            <strong>{format} · {outbound ? 'Outbound' : 'Inbound'}</strong>
            <span data-result={status}>{status}</span>
          </summary>
          {status === 'Excluded' ? <p>Excluded under Transactions. No route evaluated.</p> : <>
            <p>{outbound ? 'Rezilient → ' + profile.partner : profile.partner + ' → Rezilient'}</p>
            {checks.map(({ field, actual, expected, status }) => (
              <div className="edi-comparison" key={field}>
                <strong>{field}</strong>
                <span>{simulate ? 'Simulation' : 'Template'} · {expected || 'Unset'}</span>
                <span>File · {actual}</span>
                <b data-result={status}>{status}</b>
              </div>
            ))}
            <details>
              <summary>View generated {format} segments</summary>
              <p>Abbreviated test data for route checks only.</p>
              <pre>{text.replaceAll('~', '~\n')}</pre>
            </details>
          </>}
        </details>
      ))}
    </section>
  );
}
