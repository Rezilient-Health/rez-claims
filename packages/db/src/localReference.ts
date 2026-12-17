import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Reference, referenceTemplate, Schedule, parseRoster, Roster } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function savedReference(batch: {
  reference_version: string | null;
  reference: { content: unknown; digest: string } | null;
}) {
  if (batch.reference_version === null && batch.reference === null) return null;
  if (!batch.reference) throw Error('REFERENCE_CHANGED');
  const value = Reference.parse(batch.reference.content);
  if (value.version !== batch.reference_version || digest(value) !== batch.reference.digest)
    throw Error('REFERENCE_CHANGED');
  return value;
}

// This profile is exclusively for generated local runs. Keep the original
// import order for the hash, while checking database rows by their stable IDs.
export function localProposal(input: Reference | null) {
  const { entries, effectiveFrom, effectiveThrough } = input ?? referenceTemplate;
  return Schedule.parse({
    version: input?.version ?? 'SYN-LOCAL-V1',
    status: 'PROPOSED',
    signedBy: null,
    sourceDocRef: 'SYN-FIXTURE',
    sourceSha256: digest(entries),
    effectiveFrom,
    effectiveThrough,
    entries,
  });
}
type Stored = Prisma.fee_schedulesGetPayload<{ include: { entries: true } }>;
export function matchesProposal(row: Stored | null, expected: Schedule) {
  if (
    !row ||
    row.version !== expected.version ||
    row.status !== 'PROPOSED' ||
    row.signed_by !== null ||
    row.source_doc_ref !== expected.sourceDocRef ||
    row.source_sha256 !== expected.sourceSha256 ||
    row.import_hash !== digest(expected) ||
    row.effective_from.valueOf() !== Date.parse(expected.effectiveFrom) ||
    row.effective_through.valueOf() !== Date.parse(expected.effectiveThrough) ||
    row.entries.length !== expected.entries.length
  )
    return false;
  const byId = new Map(row.entries.map((e) => [e.entry_id, e]));
  return expected.entries.every((e) =>
    isDeepStrictEqual(byId.get(e.id), {
      schedule_id: row.id,
      entry_id: e.id,
      setting: e.setting,
      code_system: e.codeSystem,
      code_start: e.codeStart,
      code_end: e.codeEnd,
      modifiers: e.modifiers,
      basis: e.basis,
      rate_cents: e.rateCents,
      percent_bps: e.percentBps,
    }),
  );
}

export async function verifiedSchedule(
  tx: Prisma.TransactionClient,
  batch: string,
  scheduleId: string,
) {
  const run = await tx.local_batches.findUniqueOrThrow({
    where: { id: batch },
    select: { reference_version: true, reference: true },
  });
  const saved = savedReference(run);
  const expected = localProposal(saved);
  const row = await tx.fee_schedules.findUnique({
    where: { id: scheduleId },
    include: { entries: true },
  });
  if (!row || !matchesProposal(row, expected)) throw Error('SCHEDULE_CHANGED');
  return { schedule: row, reference: saved ?? Reference.parse(referenceTemplate) };
}

export async function verifiedRoster(
  tx: Prisma.TransactionClient,
  reference: Reference,
  id: string,
) {
  const row = await tx.roster_snapshots.findUnique({ where: { id } });
  const parsed = Roster.safeParse(row?.records);
  if (
    !row ||
    row.source_hash !== digest(reference.roster) ||
    !parsed.success ||
    !isDeepStrictEqual(parsed.data, parseRoster(reference.roster))
  )
    throw Error('ROSTER_CHANGED');
  return { id, sourceHash: row.source_hash, records: parsed.data };
}
