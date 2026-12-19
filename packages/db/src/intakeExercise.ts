import type { PrismaClient } from './generated/prisma/client.js';

export function intakeExercise(db: PrismaClient) {
  return {
    async exerciseStatus() {
      const row = await db.local_intake_exercise.findUnique({ where: { singleton: true } });
      return { state: row?.state ?? 'idle', attempt: row?.attempt ?? 0 };
    },
    async requestExercise(restage?: number) {
      return db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(1724, 837)`;
        const table = tx.local_intake_exercise;
        const previous = await table.findUnique({ where: { singleton: true } });
        if (restage !== undefined) {
          if (!previous || previous.state !== 'staged' || previous.attempt !== restage) return;
        } else if (previous && previous.state !== 'blocked') return;
        const row = previous
          ? await table.update({
              where: { id: previous.id }, data: { state: 'queued', attempt: { increment: 1 } },
            })
          : await table.create({ data: { state: 'queued' } });
        await tx.audit_events.create({ data: {
          actor: 'sandbox', entity: 'intake_exercise', entity_id: row.id,
          action: 'TEST_837_PICKUP_REQUESTED',
        } });
      });
    },
    async finishExercise(attempt: number, state: 'staged' | 'blocked') {
      await db.$transaction(async (tx) => {
        const [row] = await tx.local_intake_exercise.updateManyAndReturn({
          where: { singleton: true, state: 'queued', attempt }, data: { state },
        });
        if (row) await tx.audit_events.create({ data: {
          actor: 'system', entity: 'intake_exercise', entity_id: row.id,
          action: state === 'staged' ? 'TEST_837_PICKUP_STAGED' : 'TEST_837_PICKUP_BLOCKED',
        } });
      });
    },
  };
}
