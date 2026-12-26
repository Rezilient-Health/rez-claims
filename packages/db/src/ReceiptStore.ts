import { mixedDetail } from './mixedDetail.js';
import { MixedQueue, MixedCommand, SiteConfirmation, type EmployeeAudit, type Operator } from '@rez-claims/contracts';
import { isDeepStrictEqual } from 'node:util';
import { inspectFixture837 } from '@rez-claims/x12';
import { patientLinkFindings } from './patientLinkIssues.js';
import { receiptList } from './controlPreview.js';
import { intakeExercise } from './intakeExercise.js';
import { controlManifest } from './controlExamples.js';
import { labReplyReceipts, pendingLabReply, responseIssues } from './responseEvidence.js';
import { mixedIndex } from './mixedIndex.js';
import { createHash } from 'node:crypto';
import { ReceivedFile, scenarios, parseCanonicalClaim } from '@rez-claims/contracts';
import { fixture } from './fixture.js';
import { claimsAdapter } from './claimsAdapter.js';
import { Prisma, PrismaClient } from './generated/prisma/client.js';

type ReceiptInput = { sourceHash: string; sha256: string; size: number; archiveRef: string };

// Check the receipt and the original it references in one statement. An
// existing key alone cannot establish that a previous attempt committed safely.
async function verifiedReceipt(tx: Prisma.TransactionClient, id: string) {
  const [row] = await tx.$queryRaw<{
    receipt_id: string; sha256: string; size: bigint; archive_ref: string;
    duplicate_of: string | null; verified: boolean; linked: boolean;
  }[]>`
    SELECT * FROM intake_history h
    WHERE h.receipt_id=${id}::uuid`;
  if (!row) return null;
  const { verified, linked, ...receipt } = row;
  if (!linked) throw Error('INVALID_DUPLICATE_RECEIPT');
  if (!verified) throw Error('INVALID_CONTROL_SOURCE');
  return receipt;
}

export function createReceiptStore(url: string) {
  const db = new PrismaClient({ adapter: claimsAdapter(url) });
  return {
    ...intakeExercise(db),
    async record({ sourceHash, sha256, size, archiveRef }: ReceiptInput): Promise<'recorded' | 'replayed'> {
      const digest = /^[a-f0-9]{64}$/;
      if (
        !digest.test(sourceHash) ||
        !digest.test(sha256) ||
        archiveRef !== sha256 + '.bin' ||
        !Number.isSafeInteger(size) ||
        size < 0
      )
        throw new Error('INVALID_RECEIPT');

      return db.$transaction(
        async (tx) => {
          // A digest-scoped lock serializes original selection even before the first row exists.
          // READ COMMITTED gives the lookup a fresh snapshot after waiting on another delivery.
          await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${sha256}, 0))`;
          const original = await tx.inbound_files.findFirst({
            where: { sha256 },
            orderBy: { duplicate_of: { sort: 'asc', nulls: 'first' } },
            select: { receipt_id: true, duplicate_of: true, size: true, source_hash: true },
          });
          if (original?.duplicate_of) throw Error('INVALID_DUPLICATE_RECEIPT');
          if (original && original.size !== BigInt(size)) throw new Error('RECEIPT_SIZE_MISMATCH');
          if (original) {
            const source = await verifiedReceipt(tx, original.receipt_id);
            if (!source || source.duplicate_of || source.sha256 !== sha256 || source.size !== BigInt(size))
              throw Error('INVALID_RECEIPT');
            if (original.source_hash === sourceHash) return 'replayed' as const;
          }
          const [receipt] = await tx.inbound_files.createManyAndReturn({
            data: [
              {
                source_hash: sourceHash,
                sha256,
                size: BigInt(size),
                archive_ref: archiveRef,
                duplicate_of: original?.receipt_id ?? null,
              },
            ],
            select: { receipt_id: true },
            skipDuplicates: true,
          });
          if (!receipt) {
            const prior = await tx.inbound_files.findUniqueOrThrow({
              where: { source_hash_sha256: { source_hash: sourceHash, sha256 } },
              select: { receipt_id: true },
            });
            const saved = await verifiedReceipt(tx, prior.receipt_id);
            if (!saved || saved.sha256 !== sha256 || saved.size !== BigInt(size) ||
                (saved.duplicate_of ?? saved.receipt_id) !== original?.receipt_id)
              throw Error('INVALID_RECEIPT');
            return 'replayed' as const;
          }
          await tx.audit_events.create({
            data: {
              actor: 'system',
              entity: 'inbound_file',
              entity_id: receipt.receipt_id,
              action: original ? 'DUPLICATE_RECEIVED' : 'FILE_ARCHIVED',
            },
          });
          return 'recorded' as const;
        },
        { isolationLevel: 'ReadCommitted' },
      );
    },

    // A quiescent restore can span many batches. Return only receipt evidence,
    // never a payload, source name or database-supplied filesystem path.
    async *localArchiveEvidence(claimIds?: string[]) {
      if (claimIds?.length === 0) return;
      const scope = claimIds
        ? Prisma.sql`AND c.id IN (${Prisma.join(claimIds.map((id) => Prisma.sql`${id}::uuid`))})`
        : Prisma.empty;
      let after: string | null = null;
      for (;;) {
        const rows: { id: string; sha256: string; size: bigint; linked: boolean }[] =
          await db.$queryRaw`
          SELECT c.id, f.sha256, f.size,
            (f.verified AND f.linked AND
              (c.canonical IS NULL OR
                (c.canonical #>> '{source,receiptId}' = f.receipt_id::text AND
                 c.canonical #>> '{source,sha256}' = f.sha256))) AS linked
          FROM local_claims c JOIN local_batches b ON b.id=c.batch_id
          LEFT JOIN intake_history f ON f.receipt_id=c.receipt_id
          WHERE NOT b.s3_demo ${scope} AND (${after}::uuid IS NULL OR c.id > ${after}::uuid)
          ORDER BY c.id LIMIT 100`;
        for (const row of rows) {
          yield {
            id: row.id,
            evidence: row.linked ? { sha256: row.sha256, size: row.size } : null,
          };
          after = row.id;
        }
        if (rows.length < 100) return;
      }
    },

    // Only the isolated HTTP/SFTP lab has a dedicated response archive.
    async *labResponseEvidence() {
      // Starting from events alone misses a lost acknowledgment event. Check
      // the payment, document and independent audit before reading the files.
      if ((await responseIssues(db)).size) throw Error('LOCAL_ARCHIVE_MISMATCH');
      let after: string | undefined;
      for (;;) {
        const events = await db.local_events.findMany({
          where: {
            action: { in: ['999_ACCEPTED', '999_REJECTED', 'TA1_REJECTED'] },
            ...(after ? { id: { gt: after } } : {}),
          },
          orderBy: { id: 'asc' },
          take: 100,
          select: {
            id: true, action: true, actor: true, evidence_ref: true, claim_id: true,
            claim: { select: { documents: {
              where: { kind: '835' }, select: { id: true, sha256: true, sent_at: true },
            } } },
          },
        });
        const receiptFor = await labReplyReceipts(db,
          events.flatMap((event) => event.claim.documents.map((doc) => doc.id)),
        );
        for (const event of events) {
          const [doc] = event.claim.documents;
          if (
            event.actor !== 'synthetic exchange' || !event.evidence_ref ||
            event.claim.documents.length !== 1 || !doc?.sent_at || !doc.sha256
          ) throw Error('LOCAL_ARCHIVE_MISMATCH');
          const receipt = receiptFor(doc.id, event.claim_id, doc.sha256, event.action);
          if (receipt?.receipt_id !== event.evidence_ref) throw Error('LOCAL_ARCHIVE_MISMATCH');
          yield { sha256: receipt.sha256, size: receipt.size };
          after = event.id;
        }
        if (events.length < 100) return;
      }
    },

    async *pendingLabReplies(claimId?: string) {
      if (claimId && (await responseIssues(db, { claim: claimId })).size)
        throw Error('LOCAL_ARCHIVE_MISMATCH');
      let after: string | undefined;
      for (;;) {
        const docs = await db.local_documents.findMany({
          where: {
            kind: '835', sent_at: { not: null }, responded_at: null,
            claim: { remit_state: 'SENT', batch: { s3_demo: false } },
            ...(claimId ? { claim_id: claimId } : {}),
            ...(after ? { id: { gt: after } } : {}),
          },
          select: { id: true, sha256: true, claim_id: true, claim: { select: { version: true } } },
          orderBy: { id: 'asc' },
          take: 100,
        });
        const lookup = await labReplyReceipts(db, docs.map((d) => d.id));
        for (const doc of docs) {
          after = doc.id;
          if (!doc.sha256) throw Error('LOCAL_ARCHIVE_MISMATCH');
          const pending = pendingLabReply(lookup, { ...doc, sha256: doc.sha256 });
          if (pending === null) throw Error('LOCAL_ARCHIVE_MISMATCH');
          if (!pending) continue;
          const { receipt, response } = pending;
          yield {
            sha256: receipt.sha256, size: receipt.size, receiptId: receipt.receipt_id,
            command: {
              action: 'acknowledge', receiptId: receipt.receipt_id, id: doc.claim_id, version: doc.claim.version,
              documentId: doc.id, response,
            },
          };
        }
        if (docs.length < 100) return;
      }
    },

    async *localPublicationEvidence() {
      let after: string | undefined;
      for (;;) {
        const rows: {
          id: string;
          sha256: string | null;
          sent_at: Date | null;
          payload: Prisma.JsonValue;
          publications: number;
          worker: boolean | null;
        }[] = await db.$queryRaw`
          SELECT d.id,d.sha256,d.sent_at,d.payload,a.publications,a.worker
          FROM local_documents d
          JOIN local_claims c ON c.id=d.claim_id
          JOIN local_batches b ON b.id=c.batch_id
          CROSS JOIN LATERAL (
            SELECT count(*)::int publications,bool_and(entity='local_document' AND actor='worker'
              AND employee_id IS NULL AND employee_role IS NULL AND action='LOCAL_PUBLICATION') worker
            FROM audit_events WHERE entity_id=d.id AND action IN ('LOCAL_PUBLICATION','S3_DEMO_PICKUP')
          ) a
          WHERE NOT b.s3_demo AND (${after ?? null}::uuid IS NULL OR d.id>${after ?? null}::uuid)
          ORDER BY d.id LIMIT 100`;
        for (const row of rows) {
          const digest = createHash('sha256').update(JSON.stringify(row.payload)).digest('hex');
          const sent = row.sent_at !== null;
          if (
            row.publications !== (sent ? 1 : 0) ||
            (sent && !row.worker) ||
            row.sha256 !== (sent ? digest : null)
          )
            throw Error('LOCAL_PUBLICATION_MISMATCH');
          yield { id: row.id, digest, sent };
          after = row.id;
        }
        if (rows.length < 100) return;
      }
    },

    async batchReceived(expected: { source_hash: string; sha256: string }[]) {
      // An archive can be visible before the worker writing its receipt commits.
      if (!expected.length) return false;
      const matches = await db.inbound_files.findMany({
        where: { OR: expected },
        select: { duplicate_of: true },
      });
      // A replay from a different source cannot become this batch's original.
      if (matches.some((row) => row.duplicate_of)) throw Error('BATCH_SOURCE_CONFLICT');
      return matches.length === expected.length;
    },
    async delivery(source_hash: string, sha256: string) {
      return db.inbound_files.findUniqueOrThrow({
        where: { source_hash_sha256: { source_hash, sha256 } },
        select: { receipt_id: true, duplicate_of: true },
      });
    },
    indexMixed: mixedIndex(db, 'index'),
    verifyMixed: mixedIndex(db, 'verify'),
    async *mixedReceipts() {
      // Include the audit side too. A restore missing an entire receipt index must fail.
      let after: string | null = null;
      for (;;) {
        const rows: { id: string }[] = await db.$queryRaw`
        SELECT id FROM (
          SELECT receipt_id AS id FROM local_mixed_claims
          UNION SELECT entity_id FROM audit_events
            WHERE entity='inbound_file' AND action='MIXED_CLAIMS_INDEXED'
        ) evidence WHERE (${after}::uuid IS NULL OR id>${after}::uuid) ORDER BY id LIMIT 100`;
        for (const row of rows) {
          after = row.id;
          yield row.id;
        }
        if (rows.length < 100) return;
      }
    },
    async pendingTestControls() {
      const examples = controlManifest;
      const rows = await db.inbound_files.findMany({
        where: { OR: examples, duplicate_of: null, test_control: null },
        select: { receipt_id: true, source_hash: true, received_at: true },
        orderBy: [{ received_at: 'asc' }, { receipt_id: 'asc' }],
      });
      // Earlier receipts take precedence. Break timestamp ties by manifest order.
      const rank = new Map(examples.map((item, i) => [item.source_hash, i]));
      return rows.sort((a, b) =>
        a.received_at.getTime() - b.received_at.getTime() ||
        rank.get(a.source_hash)! - rank.get(b.source_hash)!,
      );
    },

    // Only verified originals enter this test registry. A losing receipt keeps
    // its own audit event and a permanent link to the first verified receipt.
    async registerTestControl(receiptId: string, sha256: string, scopeHash: string) {
      if (!/^[a-f0-9]{64}$/.test(scopeHash)) throw Error('INVALID_CONTROL_SCOPE');
      return db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${scopeHash}, 1))`;
        const source = await verifiedReceipt(tx, receiptId);
        if (!source || source.duplicate_of || source.sha256 !== sha256 || source.archive_ref !== sha256 + '.bin')
          throw Error('INVALID_CONTROL_SOURCE');
        const controls = tx.test_interchange_controls;
        const owner = await controls.findFirst({
          where: { scope_hash: scopeHash, conflict_with: null },
          include: { receipt: true },
        });
        if (owner && (owner.receipt.duplicate_of || owner.receipt.sha256 !== owner.sha256 ||
            owner.receipt.archive_ref !== owner.sha256 + '.bin' ||
            (owner.receipt_id === receiptId) !== (owner.sha256 === sha256)))
          throw Error('INVALID_CONTROL_OWNER');
        const conflict = owner && owner.receipt_id !== receiptId ? owner.receipt_id : null;
        if (conflict && !(await verifiedReceipt(tx, conflict))) throw Error('INVALID_CONTROL_OWNER');
        const prior = await controls.findUnique({ where: { receipt_id: receiptId } });
        if (prior) {
          if (prior.scope_hash !== scopeHash || prior.sha256 !== sha256 || prior.conflict_with !== conflict)
            throw Error('CONTROL_EVIDENCE_MISMATCH');
          return conflict;
        }
        await controls.create({
          data: { receipt_id: receiptId, sha256, scope_hash: scopeHash, conflict_with: conflict },
        });
        await tx.audit_events.create({
          data: {
            entity: 'inbound_file', entity_id: receiptId, actor: 'system',
            action: conflict ? 'TEST_837_CONTROL_REUSED' : 'TEST_837_CONTROL_REGISTERED',
          },
        });
        return conflict;
      }, { isolationLevel: 'ReadCommitted' });
    },

    // Check both directions. A restore can leave an event without a registration
    // or a registration without the corresponding intake and control events.
    async testControlEvidence() {
      const invalid = await db.$queryRaw<{ invalid: number }[]>`
        SELECT 1 AS invalid FROM test_interchange_controls c
        LEFT JOIN intake_event_history f ON f.receipt_id = c.receipt_id
        LEFT JOIN test_interchange_controls owner ON owner.receipt_id = c.conflict_with
        WHERE f.verified IS NOT TRUE
          OR (c.conflict_with IS NOT NULL AND
              (owner.receipt_id IS NULL OR owner.conflict_with IS NOT NULL
               OR owner.sha256 = c.sha256 OR owner.scope_hash <> c.scope_hash))
          OR EXISTS (SELECT 1 FROM intake_event_history d
                     WHERE (d.duplicate_of = c.receipt_id OR
                            (d.sha256 = c.sha256 AND d.receipt_id <> c.receipt_id))
                       AND (NOT d.verified OR d.duplicate_of IS DISTINCT FROM c.receipt_id
                            OR d.sha256 <> c.sha256 OR d.size <> f.size OR d.archive_ref <> f.archive_ref))
        UNION ALL
        SELECT 1 FROM audit_events a
        WHERE a.action IN ('TEST_837_CONTROL_REGISTERED', 'TEST_837_CONTROL_REUSED')
          AND NOT EXISTS (SELECT 1 FROM test_interchange_controls c WHERE c.receipt_id = a.entity_id)
        LIMIT 1`;
      if (invalid.length) throw Error('INVALID_CONTROL_EVIDENCE');
      return db.test_interchange_controls.findMany({
        select: { receipt_id: true, scope_hash: true, sha256: true },
      });
    },

    async archiveMetadata(id: string) {
      return verifiedReceipt(db, id);
    },
    async mixedQueue(role: Operator) {
      const team = MixedQueue.shape.role.parse(role);
      return db.$transaction(async tx => {
        const rows: MixedQueue['rows'] = [];
        const originals = await tx.inbound_files.findMany({
          where:{duplicate_of:null,mixed_claims:{some:{}}},
          orderBy:[{received_at:'asc'},{receipt_id:'asc'}],
        });
        for (const receipt of originals) {
          if (receipt.archive_ref !== receipt.sha256 + '.bin') throw Error('RECEIPT_MISMATCH');
          const file = await mixedDetail(tx, db, receipt.receipt_id, receipt,
            team === 'admin' || team === 'benefits' || team === 'reviewer', team);
          if (file.format !== 'MIXED_837') throw Error('RECEIPT_MISMATCH');
          for (const c of file.claims) {
            const outcome = c.eligibility?.outcome;
            // Specialist work can change hands. Only use the eligibility owner
            // for direct assignments, never to override a current handoff.
            const owner = c.eligibility?.owner;
            if (!c.work && outcome && outcome !== 'Rate comparison' &&
                ((team === 'benefits' && owner === 'Benefits') ||
                 (team === 'admin' && owner === 'Admin') ||
                 (team === 'reviewer' && owner === 'Claims Review'))) {
              rows.push({claim:c.claimId,receipt:receipt.receipt_id,reference:c.claimReference,
                received:receipt.received_at.toISOString(),outcome});
              continue;
            }
            if (c.work?.team !== team) continue;
            rows.push({claim:c.claimId,receipt:receipt.receipt_id,reference:c.claimReference,
              received:receipt.received_at.toISOString(),outcome:c.work.outcome,
              stage:c.work.stage, action:c.work.requests.find(r=>r.current)?.action});
          }
        }
        return MixedQueue.parse({role:team,rows});
      },{isolationLevel:'RepeatableRead',timeout:15000});
    },
    async requestMixed(input: MixedCommand, role: Operator, employee?: EmployeeAudit,
      authorized?: () => Promise<boolean>) {
      const request = MixedCommand.parse(input);
      if ((employee && employee.role !== role) || !MixedQueue.shape.role.safeParse(role).success ||
          (request.action === 'record_reply' ? !['benefits','admin'].includes(role) :
            !['finance','pricing'].includes(role))) throw Error('FORBIDDEN');
      await db.$transaction(async tx => {
        const receipt = await tx.inbound_files.findUniqueOrThrow({where:{receipt_id:request.receipt}});
        if (receipt.duplicate_of || receipt.archive_ref !== receipt.sha256 + '.bin') throw Error('ORIGINAL_REQUIRED');
        await mixedDetail(tx,db,request.receipt,receipt,role==='admin'||role==='benefits',role,undefined,{request,employee});
        if ((authorized || employee) && !(await authorized?.())) throw Error('SERVICE_DENIED');
      },{isolationLevel:'Serializable'});
    },
    async confirmSite(input: SiteConfirmation, role: Operator, employee?: EmployeeAudit,
      authorized?: () => Promise<boolean>) {
      const command = SiteConfirmation.parse(input);
      if (!['reviewer', 'benefits', 'sandbox'].includes(role) ||
          (employee && employee.role !== role)) throw Error('FORBIDDEN');
      await db.$transaction(async tx => {
        const receipt = await tx.inbound_files.findUniqueOrThrow({where:{receipt_id:command.receipt}});
        if (receipt.duplicate_of) throw Error('ORIGINAL_REQUIRED');
        if (receipt.archive_ref !== receipt.sha256 + '.bin') throw Error('RECEIPT_MISMATCH');
        await mixedDetail(tx, db, command.receipt, receipt, true, role, { command, employee });
        if ((authorized || employee) && !(await authorized?.())) throw Error('SERVICE_DENIED');
      }, { isolationLevel: 'Serializable' });
    },
    async detail(id: string, withCoverage = false, siteRole?: Operator) {
      // Resolve the delivery, canonical claim and registry findings against one snapshot.
      const snapshot = await db.$transaction(async tx => {
        const receipt = await tx.inbound_files.findUnique({ where: { receipt_id: id } });
        if (!receipt) return null;
        const original = receipt.duplicate_of ?? id;
        if (receipt.archive_ref !== receipt.sha256 + '.bin') throw Error('RECEIPT_MISMATCH');
        if (receipt.duplicate_of) {
          if (await tx.local_claims.findUnique({ where: { receipt_id: id }, select: { id: true } }))
            throw Error('RECEIPT_MISMATCH');
          const source = await tx.inbound_files.findUnique({ where: { receipt_id: original } });
          if (!source || source.duplicate_of || source.sha256 !== receipt.sha256 ||
              source.size !== receipt.size || source.archive_ref !== receipt.archive_ref)
            throw Error('RECEIPT_MISMATCH');
        }
        const row = await tx.local_claims.findUnique({
          where: { receipt_id: original },
          select: {
            id: true,
            person_id: true,
            batch_id: true,
            batch: { select: { s3_demo: true, replay_of: true } },
            scenario: true,
            canonical: true,
            claim_state: true,
            reasons: true,
          },
        });
        const problems = row ? (await patientLinkFindings(tx, undefined, row.id)).get(row.id) : undefined;
        if (problems?.some(p => p === 'RECEIPT' || p === 'ARCHIVE' || p === 'DUPLICATE_RECEIPT'))
          throw Error('CLAIM_MISMATCH');
        return { receipt, original, row, problems };
      }, { isolationLevel: 'RepeatableRead' });
      if (!snapshot) return null;
      const { receipt, original, row, problems } = snapshot;
      if (!row) {
        if (
          !(await db.local_mixed_claims.findFirst({
            where: { receipt_id: original },
            select: { id: true },
          }))
        )
          return null;
        return db.$transaction(async tx => {
          const file = await mixedDetail(tx,db,original,receipt,withCoverage,siteRole);
          if (id !== original && file.format === 'MIXED_837') {
            for (const claim of file.claims) {
              if (claim.work) { claim.work.options = []; claim.work.canRespond = false; }
              for (const line of claim.eligibility?.lines ?? []) {
                if (line.site) { line.site.canConfirm=false; line.site.choices=[]; }
              }
            }
          }
          return file;
        }, { isolationLevel: 'RepeatableRead' });
      }
      const scenario = scenarios.find((s) => s === row.scenario);
      if (!scenario) throw Error('UNKNOWN_FIXTURE');
      // Only regenerate known synthetic inputs. Never fetch an archive path or an S3 key.
      const correction = row.batch.replay_of
        ? (
            await db.local_claims.findUniqueOrThrow({
              where: { id: row.batch.replay_of },
              select: { scenario: true },
            })
          ).scenario
        : undefined;
      const json = fixture(row.batch_id, scenario, correction).toString();
      const { companion: expected, envelope } = JSON.parse(json);
      const text: string = row.batch.s3_demo ? envelope : json;
      if (
        BigInt(Buffer.byteLength(text)) !== receipt.size ||
        createHash('sha256').update(text).digest('hex') !== receipt.sha256
      )
        throw Error('RECEIPT_MISMATCH');
      // Never project a changed database value into the received-file view.
      // S3 fixtures carry only the envelope. Their companion is generated locally.
      let claim = null;
      if (row.canonical) {
        const parsed = inspectFixture837(Buffer.from(envelope));
        claim = parseCanonicalClaim({
          ...expected,
          claimReference: parsed.claimReference,
          billedCents: parsed.billedCents,
          source: { ...parsed.source, receiptId: original, sha256: receipt.sha256 },
        });
      }
      const recordedClaimDiffers = !!claim && !isDeepStrictEqual(row.canonical, claim);
      return ReceivedFile.parse({
        claimId: row.id,
        claimsPatientId: claim && !problems && !recordedClaimDiffers ? row.person_id : null,
        ...(problems && { patientLinkProblems: problems }),
        ...(recordedClaimDiffers && { recordedClaimDiffers: true }),
        scenario,
        format: row.batch.s3_demo ? '837' : 'JSON',
        text,
        state: row.claim_state,
        reasons: row.reasons,
        claim,
      });
    },

    async list() {
      return db.$transaction(receiptList, { isolationLevel: 'RepeatableRead' });
    },

    close: () => db.$disconnect(),
  };
}
