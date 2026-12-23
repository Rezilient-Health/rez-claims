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
  events: number | null;
  actor: string | null;
  action: string | null;
};

// Read both sides in one statement, including orphaned audit entries. A
// concurrent registration must never appear as a partially restored group.
async function inspectHistory(tx: Prisma.TransactionClient) {
  const entries = await tx.$queryRaw<Entry[]>`
  SELECT h.*,a.actor,a.action,a.events FROM local_employer_history h
  FULL JOIN (SELECT entity_id,min(actor) AS actor,min(action) AS action,count(*)::int AS events FROM audit_events
    WHERE entity='local_operations' AND action IN ('REGISTER_EMPLOYER','ADD_ROUTE','ADD_COVERAGE')
    GROUP BY entity_id
  ) a ON h.id=a.entity_id
  ORDER BY h.group_code,h.revision`;
  const groups = new Map<string, EmployerChange[]>();
  try {
    const disputed = new Set<string>();
    const history = entries.map((row) => {
      const change = EmployerChange.parse(row.change);
      const prior = groups.get(change.group) ?? [];
      if (
        row.group_code !== change.group ||
        row.revision !== change.revision ||
        row.person_id !== (change.action === 'add_coverage' ? change.personId : null)
      )
        throw Error();
      if (row.events !== 1 || row.actor !== 'simulated admin' || row.action !== change.action.toUpperCase())
        disputed.add(change.group);
      checkEmployerChange(prior, change);
      prior.push(change);
      groups.set(change.group, prior);
      return { id: row.id, at: row.created_at.toISOString(), change };
    });
    return { history, disputed };
  } catch {
    throw Error('EMPLOYER_EVIDENCE_MISMATCH');
  }
}

export async function verifiedEmployerHistory(tx: Prisma.TransactionClient) {
  const { history, disputed } = await inspectHistory(tx);
  if (disputed.size) throw Error('EMPLOYER_EVIDENCE_MISMATCH');
  return history;
}

// Only a structurally valid directory can identify all affected individuals.
// Never fall back to another employer for someone linked to a disputed group.
export async function mixedEmployerHistory(tx: Prisma.TransactionClient) {
  try {
    const { history, disputed } = await inspectHistory(tx);
    const withheld = new Set<string>();
    const changes = history.flatMap(({ change }) => {
      if (!disputed.has(change.group)) return [change];
      if (change.action === 'add_coverage') withheld.add(change.personId);
      return [];
    });
    return { changes, withheld };
  } catch (error) {
    if (error instanceof Error && error.message === 'EMPLOYER_EVIDENCE_MISMATCH') return null;
    throw error;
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
