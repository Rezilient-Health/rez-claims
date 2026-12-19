import type { AcknowledgmentProblem, LocalRuns } from '@rez-claims/contracts';
import { label } from './ReviewReason.js';
import './intakeResponses.css';

type Claim = LocalRuns[number]['claims'][number];
type Document = Claim['documents'][number];
const guidance: Record<AcknowledgmentProblem['reason'], [string, string]> = {
  INTAKE: [
    'Intake records disagree',
    'Compare the original receipt with the first event in claim history.',
  ],
  MISSING: [
    'Response missing',
    'Locate the expected response in the delivery journal before considering a retry.',
  ],
  UNEXPECTED: ['Unexpected response', 'Confirm which response belongs to this interchange.'],
  RECEIPT: [
    'Receipt mismatch',
    'Compare the linked receipt with the original 837 before retrying.',
  ],
  CONTENT: ['Outcome mismatch', 'Compare the recorded response with the original intake decision.'],
  DIGEST: [
    'File verification failed',
    'Compare the stored response with the file recorded at publication.',
  ],
  DELIVERY: [
    'Delivery history mismatch',
    'Confirm the delivery time and the worker publication record before retrying.',
  ],
};
export function AcknowledgmentWarnings({ claim }: { claim: Claim }) {
  if (!claim.acknowledgmentProblems?.length) return null;
  return (
    <div className="ack-warnings" role="status">
      {claim.acknowledgmentProblems.map(({ kind, reason }) => (
        <div key={kind + reason}>
          <strong>
            {kind} · {guidance[reason][0]}
          </strong>
          <p>{guidance[reason][1]}</p>
        </div>
      ))}
    </div>
  );
}

function outcome(doc: Document) {
  const result = doc.acknowledgment;
  if (!result) return 'Awaiting verification';
  if (doc.kind === '999') return 'File syntax accepted';
  if (doc.kind === 'TA1') return 'Interchange rejected';
  return result.accepted ? 'Accepted for processing' : 'Claim rejected';
}
export function IntakeResponses({
  claim,
  s3,
  retry,
  disabled,
}: {
  claim: Claim;
  s3: boolean;
  retry: (doc: Document) => void;
  disabled: boolean;
}) {
  const entries = claim.documents
    .filter((d) => d.kind !== '835')
    .sort((a, b) => Number(b.kind === '999') - Number(a.kind === '999'));
  return (
    <section className="ack-panel" aria-label="Intake responses">
      <h3>Intake responses</h3>
      {claim.acknowledgmentIssue && (
        <p>Response content is hidden until Operations verifies the intake records.</p>
      )}
      {entries.map((doc) => {
        const result = doc.acknowledgment;
        const problem = claim.acknowledgmentProblems?.find((p) => p.kind === doc.kind);
        const state = problem
          ? 'Check delivery'
          : doc.failed
            ? 'Delivery failed'
            : doc.sent
              ? s3
                ? 'Pickup verified'
                : 'Published'
              : 'Queued';
        return (
          <details key={doc.id}>
            <summary>
              <span className="ack-kind">{doc.kind}</span> {outcome(doc)}
              <span
                className={
                  'ack-state ' + (problem || doc.failed ? 'attention' : doc.sent ? 'sent' : '')
                }
              >
                {state}
              </span>
            </summary>
            {result && (
              <p>
                {doc.kind === '999'
                  ? 'The file passed syntax checks. The 277CA reports the claim decision.'
                  : doc.kind === 'TA1'
                    ? 'The file stopped before claim processing.'
                    : result.accepted
                      ? 'The claim entered processing. Payment still requires approval.'
                      : 'The claim did not enter pricing.'}
              </p>
            )}
            {result?.errors.map((code) => (
              <strong key={code}>{label(code)}</strong>
            ))}
            {doc.sentAt && <p>Recorded delivery · {new Date(doc.sentAt).toLocaleString()}</p>}
            {doc.failedAt && s3 && (
              <button
                className="link"
                disabled={disabled || !!claim.acknowledgmentIssue}
                onClick={() => retry(doc)}
              >
                Retry pickup
              </button>
            )}
            <dl>
              <dt>Receipt</dt>
              <dd>{claim.receipt}</dd>
              <dt>Document</dt>
              <dd>{doc.id}</dd>
              {doc.sha256 && (
                <>
                  <dt>SHA-256</dt>
                  <dd>{doc.sha256}</dd>
                </>
              )}
            </dl>
          </details>
        );
      })}
    </section>
  );
}
