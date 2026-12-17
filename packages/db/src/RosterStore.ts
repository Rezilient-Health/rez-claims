import { createHash } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { CsvBundle, parseRoster, Roster } from '@rez-claims/contracts';
import { PrismaClient } from './generated/prisma/client.js';

export function createRosterStore(url: string) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  return {
    async load(input: unknown) {
      const files = CsvBundle.safeParse(input);
      if (!files.success) throw new Error('INVALID_ROSTER_FILES');
      const records = parseRoster(files.data);
      const source_hash = createHash('sha256').update(JSON.stringify(files.data)).digest('hex');
      return db.$transaction(async (tx) => {
        const [created] = await tx.roster_snapshots.createManyAndReturn({
          data: [{ source_hash, records }],
          skipDuplicates: true,
        });
        if (!created)
          return (await tx.roster_snapshots.findUniqueOrThrow({ where: { source_hash } })).id;
        await tx.audit_events.create({
          data: {
            actor: 'system',
            action: 'ROSTER_IMPORTED',
            entity: 'roster_snapshot',
            entity_id: created.id,
          },
        });
        return created.id;
      });
    },
    async read(id: string) {
      const row = await db.roster_snapshots.findUnique({ where: { id } });
      if (!row) return null;
      const records = Roster.safeParse(row.records);
      if (!records.success) throw new Error('INVALID_STORED_ROSTER');
      return { id, sourceHash: row.source_hash, records: records.data };
    },
    close: () => db.$disconnect(),
  };
}
