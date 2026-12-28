import {
  Certification,
  CertificationLog,
  certificationIdIssue,
  CertificationRecord,
  verifyEntry,
  certificationStream,
  Settings,
  EdiChange,
  EdiVersion,
  ediKey,
  type EmployeeAudit,
} from '@rez-claims/contracts';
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

async function evidence(tx: Prisma.TransactionClient, drafts: EdiVersion[]) {
  const rows = await tx.$queryRaw<
    {
      entry: unknown;
      actor: string;
      at: Date;
      action: string;
      profile_key: string;
      version: number;
      format: string;
      sequence: number;
      employee_id: string | null;
      employee_role: string | null;
    }[]
  >`
 SELECT c.*, a.actor,a.at,a.action,a.employee_id,a.employee_role FROM edi_certification c
 FULL JOIN (SELECT * FROM audit_events WHERE entity='edi_certification') a ON a.entity_id=c.id
 ORDER BY c.profile_key,c.version,c.format,c.sequence`;
  const streams = new Map<string, Certification[]>();
  return CertificationLog.parse(
    rows.map((r) => {
      const entry = CertificationRecord.parse(r.entry);
      const draft = drafts.find(
        (d) => ediKey(d.profile) === r.profile_key && d.version === r.version,
      );
      if (
        !draft ||
        entry.format !== r.format ||
        entry.base !== r.sequence ||
        r.action !== 'CERTIFICATION_' + entry.action.toUpperCase() ||
        (r.employee_id === null
          ? r.employee_role !== null
          : r.actor !== 'admin' || r.employee_role !== 'admin')
      )
        throw Error('INVALID_HISTORY');
      const id = JSON.stringify([r.profile_key, r.version, r.format]);
      const stream = streams.get(id) ?? [];
      const at = r.at.toISOString();
      verifyEntry(draft, stream, entry, at.slice(0, 10), 'history');
      stream.push(entry);
      streams.set(id, stream);
      return { entry, actor: r.actor, at };
    }),
  );
}

// Drafts are never used by intake, outbound or payment processing.
export function ediDrafts(db: PrismaClient) {
  return {
    certificationLog() {
      return db.$transaction(async (tx) => evidence(tx, await history(tx)), {
        isolationLevel: 'RepeatableRead',
      });
    },
    saveCertification(input: Certification, role: 'admin' | 'sandbox', employee?: EmployeeAudit) {
      if (!['admin', 'sandbox'].includes(role) || (employee && employee.role !== role))
        throw Error('FORBIDDEN');
      const entry = Certification.parse(input);
      return db.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${entry.key}, 837))`;
          const drafts = await history(tx);
          const draft = drafts
            .filter((d) => ediKey(d.profile) === entry.key)
            .sort((a, b) => b.version - a.version)[0];
          if (!draft) throw Error('STALE_EDI_DRAFT');
          // Lock the initial empty configuration too. Settings saves increment
          // this revision in the same transaction as the configuration change.
          await tx.$executeRaw`LOCK TABLE local_settings IN SHARE MODE`;
          const settings = await tx.local_settings.findUnique({ where: { id: 1 } });
          if (entry.settingsRevision !== (settings?.version ?? 0)) throw Error('STALE_EDI_DRAFT');
          const log = await evidence(tx, drafts);
          // The advisory lock covers every direction and revision of this profile.
          const stream = certificationStream(log, draft, entry.format, entry.settingsRevision);
          const entries = stream.log.map(e => e.entry);
          const timestamps = await tx.$queryRaw<{ now: Date }[]>`SELECT CURRENT_TIMESTAMP AS now`;
          verifyEntry(draft, entries, entry, timestamps[0]!.now.toISOString().slice(0, 10));
          if ((entry.action !== 'prepare' && stream.conflict) || certificationIdIssue(stream, entry))
            throw Error('INVALID_EVIDENCE');
          const row = await tx.edi_certification.create({
            data: {
              profile_key: entry.key,
              version: entry.version,
              format: entry.format,
              sequence: entry.base,
              entry,
            },
          });
          await tx.audit_events.create({
            data: {
              entity: 'edi_certification',
              entity_id: row.id,
              actor: role,
              action: 'CERTIFICATION_' + entry.action.toUpperCase(),
              ...(employee
                ? { employee_id: employee.employeeId, employee_role: employee.role }
                : {}),
            },
          });
          return evidence(tx, drafts);
        },
        { isolationLevel: 'ReadCommitted' },
      );
    },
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
              at: row.created_at,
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
