import type { IntakeResponse } from '@rez-claims/contracts';

type Receipt = IntakeResponse['receipts'][number];

const previews = {
  STRUCTURE: [
    '999 · File structure passed',
    'The professional and facility test transactions passed the envelope checks. The 277CA waits for claim mapping and intake edits.',
  ],
  REUSE: [
    'TA1 · Interchange rejected',
    'The sender reused a control number for different content. Stop before the 999 and 277CA checks.',
  ],
  DUPLICATE: [
    'No new response',
    'The original receipt already covers these bytes. Keep its processing history and skip this resend.',
  ],
  PENDING: [
    'Waiting for the control check',
    'The worker must verify the registered control before a response can be previewed.',
  ],
  UNVERIFIED: [
    'Response withheld',
    'Ask Intake to check the archive record, original receipt and audit events before continuing.',
  ],
} as const;

const issues = {
  ARCHIVE: 'The archive record does not match this example. Ask Intake to verify the saved copy.',
  CONTROL: 'The registered control does not match this file or exchange route. Ask Intake to verify the registration.',
  AUDIT: 'The expected system events are missing or inconsistent. Ask Intake to review the audit record.',
  ORDER: 'The recorded events are out of order. Ask Intake to verify their timestamps.',
  LINK: 'The linked receipt does not match this submission. Ask Intake to check the original.',
  ORIGINAL: 'The linked original has inconsistent evidence. Ask Intake to review its archive and audit record.',
};

const steps = {
  ARCHIVED: 'File archived',
  RESEND: 'Duplicate linked to original',
  REGISTERED: 'Control number registered',
  REUSED: 'Control number reuse detected',
};

export function ReceiptHistory({ row }: { row: Receipt }) {
  if (!row.controlExample || needsVerification(row) || !row.receiptHistory) return null;
  return (
    <section className="receipt-history" aria-label="Receipt audit trail">
      <h3>Receipt audit trail</h3>
      <ol>
        {row.receiptHistory.map(({ step, at }) => (
          <li key={step}>
            <div><strong>{steps[step]}</strong><small>Automation</small></div>
            <time dateTime={at}>{new Date(at).toLocaleString(undefined, {
              dateStyle: 'medium', timeStyle: 'long',
            })}</time>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function needsVerification(row: Pick<Receipt, 'preview' | 'controlExample' | 'receiptHistory' | 'previewIssue'>) {
  return !!row.controlExample && (!row.preview || row.preview === 'UNVERIFIED' || !!row.previewIssue || !row.receiptHistory?.length);
}

export function IntakePreview({ row }: { row: Receipt }) {
  if (!row.controlExample) return null;
  const [title, detail] = previews[needsVerification(row) ? 'UNVERIFIED' : row.preview!];
  return (
    <section className="intake-preview" aria-label="Simulated response">
      <small>Simulated response · Nothing sent</small>
      <strong>{title}</strong>
      <p>{row.previewIssue ? issues[row.previewIssue] : detail}</p>
    </section>
  );
}
