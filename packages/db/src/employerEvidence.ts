import { EmployerChange } from '@rez-claims/contracts';
import { checkEmployerChange } from '@rez-claims/domain';
import type { Prisma } from './generated/prisma/client.js';

type Entry = {
  id: string;
  group_code: string;
  revision: number;
  person_id: string | null;
  change: unknown;
  created_at: Date;
  actor: string | null;
  action: string | null;
};

// Read both sides in one statement, including orphaned audit entries. A
// concurrent registration must never appear as a partially restored group.
export async function verifiedEmployerHistory(tx: Prisma.TransactionClient) {
  const entries = await tx.$queryRaw<Entry[]>`
  SELECT h.*,a.actor,a.action FROM local_employer_history h
  FULL JOIN (SELECT entity_id,actor,action FROM audit_events
    WHERE entity='local_operations' AND action IN ('REGISTER_EMPLOYER','ADD_ROUTE','ADD_COVERAGE')
  ) a ON h.id=a.entity_id
  ORDER BY h.group_code,h.revision`;
  const groups = new Map<string, EmployerChange[]>();
  try {
    return entries.map((row) => {
      const change = EmployerChange.parse(row.change);
      const prior = groups.get(change.group) ?? [];
      if (
        row.group_code !== change.group ||
        row.revision !== change.revision ||
        row.person_id !== (change.action === 'add_coverage' ? change.personId : null) ||
        row.actor !== 'simulated admin' ||
        row.action !== change.action.toUpperCase()
      )
        throw Error();
      checkEmployerChange(prior, change);
      prior.push(change);
      groups.set(change.group, prior);
      return { id: row.id, at: row.created_at.toISOString(), change };
    });
  } catch {
    throw Error('EMPLOYER_EVIDENCE_MISMATCH');
  }
}

// Keep claim review available without publishing a misleading employer label.
export async function enrollmentEvidence(tx: Prisma.TransactionClient) {
  try {
    return await verifiedEmployerHistory(tx);
  } catch (error) {
    if (error instanceof Error && error.message === 'EMPLOYER_EVIDENCE_MISMATCH') return null;
    throw error;
  }
}
