import { useState } from 'react';
import guides from './investigationNotes.json';
import './investigation.css';

const storageKey = 'rez-claims:synthetic-guidance';
const aliases = new Map([
  ['Potential duplicate', 'POTENTIAL_DUPLICATE'],
  ['Eligibility gap', 'NOT_ELIGIBLE_ON_DOS'],
  ['Provider unmatched', 'PROVIDER_NOT_ON_LIST'],
  ['Rate missing', 'CODE_NOT_ON_SCHEDULE'],
  ['Manual review', 'MANUAL_REVIEW'],
]);
function preference() {
  try {
    return localStorage.getItem(storageKey) !== 'off';
  } catch {
    return true;
  }
}
export function Investigation({ reasons }: { reasons: string[] }) {
  const [enabled, setEnabled] = useState(preference);
  const topics = [...new Set(reasons.map((r) => aliases.get(r) ?? r))].filter(
    (r): r is keyof typeof guides => Object.hasOwn(guides, r),
  );
  if (!topics.length) return null;
  return (
    <section className="investigation" aria-label="AI investigation">
      <div className="investigation-heading">
        <strong>AI investigation</strong>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Show AI investigation guidance"
          onClick={() => {
            setEnabled(!enabled);
            try {
              localStorage.setItem(storageKey, enabled ? 'off' : 'on');
            } catch {
              /* Session-only when storage is unavailable. */
            }
          }}
        >
          {enabled ? 'On' : 'Off'}
        </button>
      </div>
      {enabled && (
        <>
          {topics.map((key) => (
            <div className="investigation-note" key={key}>
              <b>{guides[key].question}</b>
              <p>
                <strong>Check</strong> {guides[key].check}
              </p>
              <p>
                <strong>Escalation example</strong> {guides[key].escalate}
              </p>
            </div>
          ))}
          <small>Prepared with Claude CLI for this sample scenario · Reviewer decides</small>
        </>
      )}
    </section>
  );
}
