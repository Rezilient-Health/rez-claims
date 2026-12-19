import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../packages/db/dist/generated/prisma/client.js';
import { enqueueInTransaction } from '../packages/db/dist/JobStore.js';
import { sandbox } from './lab-db.mjs';

await sandbox(async ({ url, db }) => {
  const { rows } = await db.query(`
    SELECT count(*) FILTER (WHERE t::timestamptz(3)>t)::int AS rounded,
           count(*) FILTER (WHERE date_trunc('milliseconds',t)::timestamptz(3)>t)::int AS delayed
    FROM (SELECT '2026-01-01 UTC'::timestamptz + i * interval '1 microsecond' AS t
          FROM generate_series(0,999) i) samples`);
  assert.deepEqual(rows, [{ rounded: 500, delayed: 0 }]);
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    for (let i = 0; i < 20; i++) {
      await client.$transaction(async (tx) => {
        const id = await enqueueInTransaction(tx, randomBytes(32).toString('hex'), 3);
        const [row] = await tx.$queryRaw`
          SELECT next_attempt_at=date_trunc('milliseconds',transaction_timestamp()) AS immediate
          FROM claim_jobs WHERE id=${id}::uuid`;
        assert.equal(row.immediate, true);
      });
    }
  } finally {
    await client.$disconnect();
  }
});
console.log('All 1000 timestamp offsets and 20 immediate enqueues passed.');
