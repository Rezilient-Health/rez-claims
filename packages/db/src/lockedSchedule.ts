import type { Prisma } from './generated/prisma/client.js';

// Keep the projection and field order identical for Pricing and Finance.
export async function lockedSchedule(tx: Prisma.TransactionClient, version: string) {
  // A comparison cannot be confirmed concurrently with a change to its rates.
  await tx.$queryRaw`SELECT id FROM fee_schedules WHERE version=${version} FOR UPDATE`;
  await tx.$queryRaw`SELECT entry_id FROM fee_schedule_entries WHERE schedule_id IN (SELECT id FROM fee_schedules WHERE version=${version}) ORDER BY entry_id FOR SHARE`;
  const row = await tx.fee_schedules.findUnique({
    where: { version },
    include: { entries: { orderBy: { entry_id: 'asc' } } },
  });
  return (
    row && {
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
    }
  );
}
