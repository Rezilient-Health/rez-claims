import { PrismaPg } from '@prisma/adapter-pg';

// Use UTC for every pooled session so application timestamps retain their
// instant even when the PostgreSQL host has a regional time zone.
export function claimsAdapter(connectionString: string) {
  // Prisma can submit several relation reads on one transaction connection.
  // Use pg's ordered pipeline instead of its deprecated implicit query queue.
  return new PrismaPg({ connectionString, options: '-c timezone=UTC', pipeline: true });
}
