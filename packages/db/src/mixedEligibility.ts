import { createHash } from 'node:crypto';
import { parseRoster, type Reference, type Roster } from '@rez-claims/contracts';
import { mixedEligibility } from '@rez-claims/domain';
import { mixedEmployerHistory } from './employerEvidence.js';
import { savedReference } from './localReference.js';
import type { Prisma } from './generated/prisma/client.js';

export async function receiptEligibility(tx: Prisma.TransactionClient, people: Set<string>) {
  const history = await mixedEmployerHistory(tx);
  const changes = history?.changes ?? null;
  const snapshots = new Map<string, { id: string; sourceHash: string; records: Roster }>();
  const referenceDigests = new Map<string, string>();
  const references = new Map<string, Reference>();
  if (changes) {
    const groups = new Set(changes.flatMap(c =>
      c.action === 'add_coverage' && people.has(c.personId) ? [c.group] : []));
    const versions = changes.flatMap(c =>
      !groups.has(c.group) ? [] : c.action === 'register_employer' ? [c.roster] :
      c.action === 'add_route' ? [c.schedule] : []);
    const refs = await tx.local_references.findMany({ where: { version: { in: versions } } });
    const audits = await tx.audit_events.findMany({
      where: { entity: 'local_reference', entity_id: { in: refs.map(r => r.id) } },
      select: { entity_id: true, action: true },
    });
    for (const ref of refs) {
      const events = audits.filter(a => a.entity_id === ref.id);
      if (events.length !== 1 || events[0]?.action !== 'DRAFT_IMPORTED') continue;
      try {
        const saved = savedReference({ reference_version: ref.version, reference: ref });
        if (!saved) continue;
        references.set(ref.version, saved);
        referenceDigests.set(ref.version, ref.digest);
        snapshots.set(ref.version, {
          id: ref.id, records: parseRoster(saved.roster),
          sourceHash: createHash('sha256').update(JSON.stringify(saved.roster)).digest('hex'),
        });
      } catch (error) {
        // Isolate a damaged reference without falling back to a default roster.
        if (!(error instanceof Error && (error.message === 'REFERENCE_CHANGED' || error.name === 'ZodError')))
          throw error;
      }
    }
  }
  const compare = mixedEligibility(changes, snapshots);
  const unavailable = mixedEligibility(null, snapshots);
  const assess: typeof compare = (claim, personId) =>
    history?.withheld.has(personId) ? unavailable(claim, personId) : compare(claim, personId);
  return { assess, references, referenceDigests,
    routes: changes?.filter(c => c.action === 'add_route') ?? [] };
}
