import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';
import type { Audit } from '@rez-claims/domain';
export function createDecisionStore(url: string) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  return {
    async record(row: Audit) {
      await db.ai_decision_log.create({
        data: {
          purpose: row.purpose,
          prompt_version: row.promptVersion,
          input_hash: row.inputHash,
          output_hash: row.outputHash,
          tokens: row.tokens,
          latency_ms: row.latencyMs,
          outcome: row.outcome,
        },
      });
    },
    close: () => db.$disconnect(),
  };
}
