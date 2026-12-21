import { Settings, EdiChange, EdiVersion, ediKey, type EmployeeAudit } from '@rez-claims/contracts';
import type { Prisma, PrismaClient, edi_drafts } from './generated/prisma/client.js';

function present(row: edi_drafts) {
  const version = EdiVersion.parse({
    profile: row.profile,
    version: row.version,
    author: row.author,
    at: row.created_at.toISOString(),
  });
  if (ediKey(version.profile) !== row.profile_key) throw Error('INVALID_PROFILE');
  return version;
}

// Match each stored revision to its own employee event in one snapshot.
async function history(tx: Prisma.TransactionClient, key?: string) {
  const rows = await tx.$queryRaw<
    (edi_drafts & {
      actor: string | null;
      action: string | null;
      employee_id: string | null;
      employee_role: string | null;
    })[]
  >`
    SELECT d.*,a.actor,a.action,a.employee_id,a.employee_role FROM edi_drafts d
    FULL JOIN (SELECT * FROM audit_events WHERE entity='edi_draft') a ON a.entity_id=d.id
    WHERE ${key ?? null}::text IS NULL OR d.profile_key=${key ?? null}::text
    ORDER BY d.created_at DESC, d.version DESC`;
  const revisions = new Map<string, Set<number>>();
  for (const row of rows) {
    const seen = revisions.get(row.profile_key) ?? new Set<number>();
    if (
      !row.id ||
      row.actor !== row.author ||
      row.action !== 'EDI_DRAFT_SAVED' ||
      (row.employee_id === null
        ? row.employee_role !== null
        : row.employee_role !== 'admin' || row.author !== 'admin') ||
      seen.has(row.version)
    )
      throw Error('INVALID_PROFILE_HISTORY');
    seen.add(row.version);
    revisions.set(row.profile_key, seen);
  }
  if (rows.some((row) => row.version > revisions.get(row.profile_key)!.size))
    throw Error('INVALID_PROFILE_HISTORY');
  return rows.map(present);
}

// Drafts are never used by intake, outbound or payment processing.
export function ediDrafts(db: PrismaClient) {
  return {
    async ediSnapshot(key: string) {
      return db.$transaction(
        async (tx) => {
          const config = await tx.local_settings.findUniqueOrThrow({ where: { id: 1 } });
          return {
            drafts: await history(tx, key),
            settings: Settings.parse(config.settings),
            version: config.version,
          };
        },
        { isolationLevel: 'RepeatableRead' },
      );
    },
    async ediVersions() {
      return history(db);
    },
    async saveEdi(input: EdiChange, role: 'admin' | 'sandbox', employee?: EmployeeAudit) {
      const { profile, base } = EdiChange.parse(input);
      if (!['admin', 'sandbox'].includes(role) || (employee && employee.role !== role))
        throw Error('FORBIDDEN');
      const key = ediKey(profile);
      return db.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${key}, 837))`;
          const last = (await history(tx, key)).sort((a, b) => b.version - a.version)[0];
          if ((last?.version ?? 0) !== base) throw Error('STALE_EDI_DRAFT');
          if (last && JSON.stringify(last.profile) === JSON.stringify(profile)) return last;
          const row = await tx.edi_drafts.create({
            data: { profile_key: key, version: base + 1, profile, author: role },
          });
          await tx.audit_events.create({
            data: {
              actor: role,
              entity: 'edi_draft',
              entity_id: row.id,
              action: 'EDI_DRAFT_SAVED',
              ...(employee
                ? { employee_id: employee.employeeId, employee_role: employee.role }
                : {}),
            },
          });
          return present(row);
        },
        { isolationLevel: 'ReadCommitted' },
      );
    },
  };
}
