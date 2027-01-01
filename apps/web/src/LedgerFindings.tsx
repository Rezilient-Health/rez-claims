import type { LedgerGap } from '@rez-claims/contracts';

export const findings = {
  SETTLEMENT_REFERENCE: {
    label: 'Settlement bank reference missing',
    instruction: 'Match the payment trace and amount to the original bank statement. Ask Operations to verify the posting before reconciliation. Do not repeat the payout.',
  },
  SHORTFALL_ACTOR: {
    label: 'Funding shortfall has no recorded actor',
    instruction: 'Ask Operations to verify the original Finance decision and signer for this run. A deposit cannot establish who recorded the shortfall.',
  },
} satisfies Record<LedgerGap, { label: string; instruction: string }>;

export function LedgerFindings({ gaps }: { gaps: LedgerGap[] }) {
  if (!gaps.length) return null;
  return <div className="approval-evidence">
    {gaps.map(gap => <div key={gap}>
      <strong>{findings[gap].label}</strong>
      <p>{findings[gap].instruction}</p>
    </div>)}
  </div>;
}
