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

export function needsVerification(row: Pick<Receipt, 'preview' | 'controlExample'>) {
  return !!row.controlExample && (!row.preview || row.preview === 'UNVERIFIED');
}

export function IntakePreview({ row }: { row: Receipt }) {
  if (!row.controlExample) return null;
  const [title, detail] = previews[row.preview ?? 'UNVERIFIED'];
  return (
    <section className="intake-preview" aria-label="Simulated response">
      <small>Simulated response · Nothing sent</small>
      <strong>{title}</strong>
      <p>{detail}</p>
    </section>
  );
}
