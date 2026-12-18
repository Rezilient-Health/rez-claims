import { InvestigationPlan, type InvestigationContext } from './InvestigationPlan.js';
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
export function Investigation({
  reasons,
  context,
}: {
  reasons: string[];
  context?: InvestigationContext;
}) {
  const [enabled, setEnabled] = useState(preference);
  const topics = [...new Set(reasons.map((r) => aliases.get(r) ?? r))].filter(
    (r): r is keyof typeof guides => Object.hasOwn(guides, r),
  );
  const first = topics[0];
  const [started, start] = useState(false);
  return (
    <section className="investigation" aria-label="AI investigation">
      <div className="investigation-heading">
        <strong>AI assistance</strong>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Show AI investigation guidance"
          onClick={() => {
            setEnabled(!enabled);
            start(!enabled);
            try {
              localStorage.setItem(storageKey, enabled ? 'off' : 'on');
            } catch {
              /* Session-only when storage is unavailable. */
            }
          }}
        >
          <span aria-hidden="true" className="ai-track" />
          {enabled ? 'On' : 'Off'}
        </button>
      </div>
      {enabled && !first && (
        <small>
          {reasons.length
            ? 'Manual review required for this issue.'
            : 'Available during supported claim reviews and holds.'}
        </small>
      )}
      {enabled && first && (
        <>
          {topics.map((key) => (
            <div className="investigation-note" key={key}>
              <b>{guides[key].question}</b>
              {(!context || started) && (
                <>
                  <p>
                    <strong>Check</strong> {guides[key].check}
                  </p>
                  <p>
                    <strong>Escalation example</strong> {guides[key].escalate}
                  </p>
                </>
              )}
            </div>
          ))}
          {context &&
            (started ? (
              <InvestigationPlan context={context} check={guides[first].check} />
            ) : (
              <div className="investigation-plan">
                <button type="button" disabled={context.disabled} onClick={() => start(true)}>
                  Start investigation
                </button>
              </div>
            ))}
          <small>Prepared with Codex CLI for this sample scenario · Reviewer decides</small>
        </>
      )}
    </section>
  );
}
