import { Prisma } from './generated/prisma/client.js';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { CanonicalClaim, scenarios } from '@rez-claims/contracts';
import { fixture } from './fixture.js';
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
type SourceRow = {
  scenario: string;
  canonical: unknown;
  batch_id: string;
  receipt_id: string;
  receipt: { size: bigint };
};
type SourceBatch = { s3_demo: boolean; replay_of: string | null };

// A changed charge and offsetting adjustment can still balance. Use the same
// independent source check for worklists, reporting and decisions.
export function originalSubmission(row: SourceRow, batch: SourceBatch, replay?: ReplayCheck) {
  if ((batch.replay_of || replay) && (
    replay?.state !== 'VERIFIED' || replay.original_id !== batch.replay_of || !replay.scenario
  )) return;
  const scenario = scenarios.find((s) => s === row.scenario);
  const parsed = CanonicalClaim.safeParse(row.canonical);
  if (!scenario || !parsed.success) return;
  const claim = parsed.data;
  const bytes = fixture(row.batch_id, scenario, replay?.scenario ?? undefined);
  const { envelope, companion } = JSON.parse(bytes.toString());
  const received = batch.s3_demo ? envelope : bytes;
  if (BigInt(Buffer.byteLength(received)) !== row.receipt.size) return;
  const sha = createHash('sha256')
    .update(received)
    .digest('hex');
  const { source, claimReference, billedCents, ...fields } = claim;
  const [isa, gs, st, clm] = envelope.split('~');
  if (
    source.receiptId !== row.receipt_id ||
    sha !== source.sha256 ||
    !isDeepStrictEqual(fields, companion) ||
    clm !== 'CLM*' + claimReference + '*' + billedCents ||
    source.interchange !== isa.split('*')[13] ||
    source.group !== gs.split('*')[6] ||
    source.transaction !== st.split('*')[2] ||
    source.version !== st.split('*')[3] ||
    source.claimSegment !== 4
  )
    return;
  return claim;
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
