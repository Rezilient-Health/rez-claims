import type { KeyObject } from 'node:crypto';
import { Schedule } from '@rez-claims/contracts';
import { matchesImportedTerms } from './localReference.js';
import { verifyAttestation } from './scheduleSource.js';
import type { Prisma } from './generated/prisma/client.js';

// Keep the projection and field order identical for Pricing and Finance.
export async function lockedSchedule(
  tx: Prisma.TransactionClient,
  version: string,
  key?: KeyObject,
) {
  // A comparison cannot be confirmed concurrently with a change to its rates.
  await tx.$queryRaw`SELECT id FROM fee_schedules WHERE version=${version} FOR UPDATE`;
  await tx.$queryRaw`SELECT entry_id FROM fee_schedule_entries WHERE schedule_id IN (SELECT id FROM fee_schedules WHERE version=${version}) ORDER BY entry_id FOR SHARE`;
  const row = await tx.fee_schedules.findUnique({
    where: { version },
    include: { entries: { orderBy: { entry_id: 'asc' } } },
  });
  if (!row) return null;
  await checkStoredSource(tx, row, key);
  return project(row);
}

type Stored = Prisma.fee_schedulesGetPayload<{ include: { entries: true } }>;
function project(row: Stored) {
  return {
    version: row.version,
    status: row.status,
    signedBy: row.signed_by,
    sourceDocRef: row.source_doc_ref,
    sourceSha256: row.source_sha256,
    effectiveFrom: row.effective_from.toISOString().slice(0, 10),
    effectiveThrough: row.effective_through.toISOString().slice(0, 10),
    entries: row.entries.map((e) => ({
      id: e.entry_id,
      setting: e.setting,
      codeSystem: e.code_system,
      codeStart: e.code_start,
      codeEnd: e.code_end,
      modifiers: e.modifiers,
      basis: e.basis,
      rateCents: e.rate_cents,
      percentBps: e.percent_bps,
    })),
  };
}

export async function checkStoredSource(
  tx: Prisma.TransactionClient,
  row: Stored,
  key?: KeyObject,
) {
  const where = { schedule_id: row.id };
  const proof = await tx.schedule_sources.findUnique({ where });
  if (!proof && !key) return;
  if (!key) throw Error('SOURCE_KEY_REQUIRED');
  if (!proof || proof.proposal_digest !== row.import_hash) throw Error('SOURCE_CONFLICT');
  const event = await tx.audit_events.findFirst({
    where: {
      id: proof.event_id,
      actor: 'system',
      entity: 'fee_schedule',
      entity_id: row.id,
      action: 'PROPOSAL_IMPORTED',
      employee_id: null,
      employee_role: null,
    },
    select: { id: true },
  });
  if (!event) throw Error('SOURCE_CONFLICT');
  const order = await tx.schedule_source_orders.findUnique({ where });
  if (!order) throw Error('SOURCE_ORDER_REQUIRED');
  const terms = project(row);
  const byId = new Map(terms.entries.map((e) => [e.id, e]));
  // Approval is independent of the original signed proposal.
  const proposal = Schedule.safeParse({
    ...terms,
    status: 'PROPOSED',
    signedBy: null,
    entries: order.entry_ids.map((id) => byId.get(id)),
  });
  if (!proposal.success || !matchesImportedTerms(row, proposal.data))
    throw Error('PROPOSAL_CHANGED');
  if (verifyAttestation(proposal.data, key, proof.signature).key_digest !== proof.key_digest)
    throw Error('SOURCE_CONFLICT');
}
