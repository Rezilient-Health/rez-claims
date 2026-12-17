import { createHash } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { Schedule } from '@rez-claims/contracts';
import { PrismaClient } from './generated/prisma/client.js';

export function createScheduleStore(url: string) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  return {
    async importProposal(input: unknown) {
      const parsed = Schedule.safeParse(input);
      if (!parsed.success) throw new Error('INVALID_SCHEDULE');
      const s = parsed.data;
      if (s.status !== 'PROPOSED') throw new Error('HUMAN_SIGN_OFF_REQUIRED');
      const hash = createHash('sha256').update(JSON.stringify(s)).digest('hex');
      return db.$transaction(async (tx) => {
        const [row] = await tx.fee_schedules.createManyAndReturn({
          data: [
            {
              version: s.version,
              status: s.status,
              source_doc_ref: s.sourceDocRef,
              source_sha256: s.sourceSha256,
              import_hash: hash,
              effective_from: new Date(s.effectiveFrom),
              effective_through: new Date(s.effectiveThrough),
            },
          ],
          skipDuplicates: true,
        });
        if (!row) {
          const existing = await tx.fee_schedules.findUniqueOrThrow({
            where: { version: s.version },
          });
          if (existing.import_hash !== hash) throw new Error('SCHEDULE_VERSION_CONFLICT');
          return existing.id;
        }
        await tx.fee_schedule_entries.createMany({
          data: s.entries.map((e) => ({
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
          })),
        });
        await tx.audit_events.create({
          data: {
            actor: 'system',
            action: 'PROPOSAL_IMPORTED',
            entity: 'fee_schedule',
            entity_id: row.id,
          },
        });
        return row.id;
      });
    },
    async effectiveSigned(date: string) {
      const day = new Date(date);
      if (!Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== date)
        throw new Error('INVALID_SERVICE_DATE');
      const rows = await db.fee_schedules.findMany({
        where: { status: 'SIGNED', effective_from: { lte: day }, effective_through: { gte: day } },
        include: { entries: true },
        take: 2,
      });
      if (rows.length > 1) throw new Error('AMBIGUOUS_SCHEDULE');
      return rows[0] ?? null;
    },
    close: () => db.$disconnect(),
  };
}
