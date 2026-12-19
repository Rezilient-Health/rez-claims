import { EdiChange, EdiVersion, ediKey, type EmployeeAudit } from '@rez-claims/contracts';
import type { PrismaClient, edi_drafts } from './generated/prisma/client.js';

function present(row: edi_drafts) {
  const version = EdiVersion.parse({
    profile: row.profile, version: row.version, author: row.author, at: row.created_at.toISOString(),
  });
  if (ediKey(version.profile) !== row.profile_key) throw Error('INVALID_PROFILE');
  return version;
}

// Drafts are never used by intake, outbound or payment processing.
export function ediDrafts(db: PrismaClient) {
  return {
    async ediVersions() {
      const rows = await db.edi_drafts.findMany({
        orderBy: [{ created_at: 'desc' }, { version: 'desc' }],
      });
      return rows.map(present);
    },
    async saveEdi(input: EdiChange, role: 'admin' | 'sandbox', employee?: EmployeeAudit) {
      const { profile, base } = EdiChange.parse(input);
      if (!['admin', 'sandbox'].includes(role) || (employee && employee.role !== role))
        throw Error('FORBIDDEN');
      const key = ediKey(profile);
      return db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${key}, 837))`;
        const last = await tx.edi_drafts.findFirst({
          where: { profile_key: key }, orderBy: { version: 'desc' },
        });
        if ((last?.version ?? 0) !== base) throw Error('STALE_EDI_DRAFT');
        if (last && JSON.stringify(present(last).profile) === JSON.stringify(profile))
          return present(last);
        const row = await tx.edi_drafts.create({
          data: { profile_key: key, version: base + 1, profile, author: role },
        });
        await tx.audit_events.create({ data: {
          actor: role, entity: 'edi_draft', entity_id: row.id, action: 'EDI_DRAFT_SAVED',
          ...(employee ? { employee_id: employee.employeeId, employee_role: employee.role } : {}),
        } });
        return present(row);
      }, { isolationLevel: 'ReadCommitted' });
    },
  };
}
