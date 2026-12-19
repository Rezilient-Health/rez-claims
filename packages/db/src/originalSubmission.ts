import { Prisma } from './generated/prisma/client.js';
import { verifiedSubmission } from './duplicateEvidence.js';
import { verifyClaimIdentity } from './remittanceEvidence.js';

type Tx = Prisma.TransactionClient;

export type ReplayCheck = {
  id: string;
  state: 'VERIFIED' | 'UNVERIFIED' | 'CONFLICT';
  original_id: string | null;
  scenario: string | null;
};
export async function replayChecks(tx: Tx, batches?: string[]) {
  const rows = await tx.$queryRaw<ReplayCheck[]>`SELECT id, state, original_id, scenario
    FROM local_replay_checks
    ${batches ? Prisma.sql`WHERE id = ANY(${batches}::uuid[])` : Prisma.empty}`;
  return new Map(rows.map((row) => [row.id, row]));
}
type SourceRow = Parameters<typeof verifiedSubmission>[0] & { receipt: { size: bigint } };
type SourceBatch = { s3_demo: boolean; replay_of: string | null };

// A changed charge and offsetting adjustment can still balance. Use the same
// independent source check for worklists, reporting and decisions.
export function originalSubmission(row: SourceRow, batch: SourceBatch, replay?: ReplayCheck) {
  if ((batch.replay_of || replay) && (
    replay?.state !== 'VERIFIED' || replay.original_id !== batch.replay_of || !replay.scenario
  )) return;
  return verifiedSubmission(row, batch.s3_demo, {
    correction: replay?.scenario ?? undefined, size: row.receipt.size,
  });
}

export async function requireOriginalSubmission(tx: Tx, row: Parameters<typeof verifyClaimIdentity>[0] &
  SourceRow & { batch: SourceBatch }) {
  verifyClaimIdentity(row);
  const replay = (await replayChecks(tx, [row.batch_id])).get(row.batch_id);
  if (!originalSubmission(row, row.batch, replay)) throw Error('SUBMISSION_MISMATCH');
}

export function changedSource(row: SourceRow & {claim_state: string}, batch: SourceBatch, replay?: ReplayCheck) {
  // A malformed envelope can be rejected before a canonical claim exists.
  return !(row.canonical === null && row.claim_state === 'REJECTED' && row.scenario === 'bad-isa' && replay?.scenario !== 'bad-isa') &&
    !originalSubmission(row, batch, replay);
}

export async function changedSources(tx: Tx, batch?: string, claimIds?: string[]) {
  if (claimIds?.length === 0) return new Set<string>();
  const rows = await tx.local_claims.findMany({
    where: { ...(batch && { batch_id: batch }), ...(claimIds ? { id: { in: claimIds } } : { batch: { ready: true } }) },
    select: {
      id: true, scenario: true, canonical: true, batch_id: true, receipt_id: true, claim_state: true,
      receipt: { select: { size: true } }, batch: { select: { s3_demo: true, replay_of: true } },
    },
  });
  const replay = await replayChecks(tx, claimIds ? [...new Set(rows.map(c => c.batch_id))] : batch ? [batch] : undefined);
  return new Set(rows.filter(c => changedSource(c, c.batch, replay.get(c.batch_id))).map(c => c.id));
}
