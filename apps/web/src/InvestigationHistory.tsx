import { PriorPair } from './PriorClaims.js';
import type { LocalRuns } from '@rez-claims/contracts';

type Entry = LocalRuns[number]['claims'][number]['updates'][number];

export function InvestigationHistory({ entry }: { entry: Entry }) {
  if (entry.comparison) return (
    <details>
      <summary>Saved comparison · {entry.comparison.prior.id.slice(0, 8)}</summary>
      <p>Evidence at confirmation · Revision {entry.revision} · Claims reviewer</p>
      <PriorPair {...entry.comparison} />
    </details>
  );
  const evidence = entry.investigation;
  if (!evidence) return null;
  return (
    <details style={{ overflowWrap: 'anywhere' }}>
      <summary>
        AI-assisted {entry.action === 'NOTE' ? 'note' : 'referral'} · Evidence at confirmation
      </summary>
      <div>
        Review revision {entry.revision} · Confirmed by {entry.acting_role}
      </div>
      <div>837 SHA-256 · {evidence.source}</div>
      <div>Eligibility roster · {evidence.roster}</div>
      <div>Fee schedule · {evidence.schedule}</div>
    </details>
  );
}
