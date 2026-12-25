import { checkStoredSource } from './lockedSchedule.js';
import { verifySource, type SourceProof } from './scheduleSource.js';
import { matchesImportedTerms } from './localReference.js';
import { createHash, type KeyObject } from 'node:crypto';
import { claimsAdapter } from './claimsAdapter.js';
import { Schedule } from '@rez-claims/contracts';
import { PrismaClient } from './generated/prisma/client.js';

export function createScheduleStore(url: string, trust: KeyObject | 'synthetic-fixtures') {
  const sourceKey = trust === 'synthetic-fixtures' ? undefined : trust;
  if (
    trust !== 'synthetic-fixtures' &&
    (sourceKey?.type !== 'public' || sourceKey.asymmetricKeyType !== 'ed25519')
  )
    throw Error('SOURCE_KEY_REQUIRED');
  const db = new PrismaClient({ adapter: claimsAdapter(url) });
  return {
    async importProposal(input: unknown, proof?: SourceProof) {
      const parsed = Schedule.safeParse(input);
      if (!parsed.success) throw new Error('INVALID_SCHEDULE');
      const s = parsed.data;
      if (s.status !== 'PROPOSED') throw new Error('HUMAN_SIGN_OFF_REQUIRED');
      if (!sourceKey && proof) throw Error('SOURCE_KEY_REQUIRED');
      const verified = sourceKey ? verifySource(s, sourceKey, proof) : undefined;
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
        const saveOrder = async (schedule_id: string) => {
          const entry_ids = s.entries.map((e) => e.id);
          await tx.schedule_source_orders.createMany({
            data: [{ schedule_id, entry_ids }],
            skipDuplicates: true,
          });
          const saved = await tx.schedule_source_orders.findUniqueOrThrow({
            where: { schedule_id },
          });
          if (
            saved.entry_ids.length !== entry_ids.length ||
            saved.entry_ids.some((id, i) => id !== entry_ids[i])
          )
            throw Error('SOURCE_CONFLICT');
        };
        if (!row) {
          const existing = await tx.fee_schedules.findUniqueOrThrow({
            where: { version: s.version },
          });
          if (existing.import_hash !== hash) throw new Error('SCHEDULE_VERSION_CONFLICT');
          if (verified) {
            const stored = await tx.schedule_sources.findUnique({
              where: { schedule_id: existing.id },
            });
            if (
              !stored ||
              stored.proposal_digest !== hash ||
              stored.key_digest !== verified.key_digest ||
              !verified.signature.equals(stored.signature)
            )
              throw Error('SOURCE_CONFLICT');
            const proposal = await tx.fee_schedules.findUniqueOrThrow({
              where: { id: existing.id },
              include: { entries: true },
            });
            if (proposal.status !== 'PROPOSED' && !proposal.signed_by?.trim())
              throw Error('INVALID_SIGNER');
            if (!matchesImportedTerms(proposal, s)) throw Error('PROPOSAL_CHANGED');
            await saveOrder(existing.id);
            await checkStoredSource(tx, proposal, sourceKey);
          }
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
        const audit = await tx.audit_events.create({
          data: {
            actor: 'system',
            action: 'PROPOSAL_IMPORTED',
            entity: 'fee_schedule',
            entity_id: row.id,
          },
        });
        if (verified)
          await tx.schedule_sources.create({
            data: { schedule_id: row.id, event_id: audit.id, proposal_digest: hash, ...verified },
          });
        if (verified) await saveOrder(row.id);
        return row.id;
      });
    },
    async effectiveSigned(date: string) {
      const day = new Date(date);
      if (!Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== date)
        throw new Error('INVALID_SERVICE_DATE');
      return db.$transaction(
        async (tx) => {
          const rows = await tx.fee_schedules.findMany({
            where: {
              status: 'SIGNED',
              effective_from: { lte: day },
              effective_through: { gte: day },
            },
            include: { entries: true },
            take: 2,
          });
          if (rows.length > 1) throw new Error('AMBIGUOUS_SCHEDULE');
          const row = rows[0];
          if (!row) return null;
          if (!row.signed_by?.trim()) throw Error('INVALID_SIGNER');
          await checkStoredSource(tx, row, sourceKey);
          return row;
        },
        { isolationLevel: 'RepeatableRead' },
      );
    },
    close: () => db.$disconnect(),
  };
}
