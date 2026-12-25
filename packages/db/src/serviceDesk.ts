import { isDeepStrictEqual } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import {
  PostingAuditRequest,
  pendingHandoff,
  serviceClock,
  ServicePolicy,
  VerifiedEmployee,
  type ServiceCase,
  type ServiceEvent,
} from '@rez-claims/contracts';
import { claimsAdapter } from './claimsAdapter.js';
import { PrismaClient, type Prisma } from './generated/prisma/client.js';

type Team = ServiceEvent['role'];
type Access = { employee: VerifiedEmployee; team: Team; employer: string };
type Decision = Pick<
  ServiceEvent,
  'step' | 'confirmed' | 'evidence' | 'postingDigest' | 'alertDigest'
> & {
  base: number;
};
function permitted({ employee, team }: Access) {
  return (
    employee.role === team.toLowerCase() ||
    (employee.role === 'admin' && (team === 'Operations' || team === 'Engineering'))
  );
}

type Entry = Prisma.local_service_logGetPayload<{ include: { audit: true } }>;
function replay(
  rows: Entry[],
  item: ServiceCase,
  policy: ServicePolicy,
  access: Access,
  now: string,
) {
  const history: ServiceEvent[] = [];
  for (const [i, row] of rows.entries()) {
    const saved = row.entry as {
      event: ServiceEvent;
      item?: ServiceCase;
      policy?: ServicePolicy;
    };
    if (
      i === 0 &&
      (!isDeepStrictEqual(saved.item, item) || !isDeepStrictEqual(saved.policy, policy))
    )
      throw Error('SERVICE_CHANGED');
    const event = saved.event;
    const a = row.audit;
    if (
      row.sequence !== i + 1 ||
      event.sequence !== row.sequence ||
      a.actor !== event.role ||
      a.employee_id !== event.actor ||
      a.at.toISOString() !== event.at ||
      a.action !== 'SERVICE_' + event.step ||
      a.entity !== 'service_case' ||
      a.entity_id !== row.id ||
      a.employee_role !==
        (['Engineering', 'Operations'].includes(event.role) ? 'admin' : event.role.toLowerCase())
    )
      throw Error('SERVICE_AUDIT');
    history.push(event);
  }
  const before = serviceClock(policy, item, history, now);
  if (access.team !== before.primary && access.team !== before.backup)
    throw Error('SERVICE_DENIED');
  return { clock: before, history };
}

// Pilot only. The trusted host binds an immutable source and policy, and resolves the session
// again inside the transaction. The browser cannot nominate a team, employer or start time.
export function createServiceDesk(url: string, authorize: () => Promise<Access | null>) {
  const db = new PrismaClient({ adapter: claimsAdapter(url) });
  async function apply(
    record: ServiceCase,
    configured: ServicePolicy,
    decision?: Decision,
    expected?: Access,
    recheck?: () => Promise<boolean>,
    exportScope?: {
      request: PostingAuditRequest;
      reversals: number;
      claim: string;
      version: number;
      document: string;
    },
    sessionActive?: () => Promise<boolean>,
  ) {
    const pinned = structuredClone(expected);
    const item = structuredClone(record);
    const policy = ServicePolicy.parse(configured);
    const command = decision && { ...decision };
    serviceClock(policy, item, [], new Date().toISOString());
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${item.employer}),hashtext(${item.key}))`;
      const access = structuredClone(await authorize());
      if (
        !access ||
        (pinned && !isDeepStrictEqual(pinned, access)) ||
        access.employer !== item.employer ||
        !permitted(access)
      )
        throw Error('SERVICE_DENIED');
      const employee = VerifiedEmployee.parse(access.employee);
      // A session can stay active while its employer, role or workspace changes.
      // Recheck the pinned grant inside the transaction after any blocked writes.
      const confirmAccess = async () => {
        if (sessionActive && !(await sessionActive())) throw Error('SERVICE_DENIED');
        if (!isDeepStrictEqual(access, await authorize()) || employee.expiresAt <= Date.now())
          throw Error('SERVICE_DENIED');
      };
      const rows = await tx.local_service_log.findMany({
        where: { employer: item.employer, case_key: item.key },
        include: { audit: true },
        orderBy: { sequence: 'asc' },
      });
      const at = new Date();
      const now = at.toISOString();
      if (employee.expiresAt <= at.getTime()) throw Error('SERVICE_DENIED');
      const { clock: before, history } = replay(rows, item, policy, access, now);
      if (exportScope) {
        const { claim, version, document, reversals } = exportScope;
        if (!Number.isSafeInteger(reversals) || reversals < 0) throw Error('SERVICE_CHANGED');
        const audit = PostingAuditRequest.parse(exportScope.request);
        if (
          audit.key !== item.key ||
          audit.employer !== item.employer ||
          audit.revision !== item.revision
        )
          throw Error('SERVICE_CHANGED');
        if (
          command ||
          !pinned ||
          !recheck ||
          audit.confirmed !== true ||
          employee.role !== 'finance' ||
          access.team !== 'Finance' ||
          item.queue !== 'Payment discrepancy' ||
          before.status !== 'Closed' ||
          history.length !== audit.count ||
          history.at(-1)?.postingDigest !== audit.digest ||
          history.some((e) => e.role !== 'Finance' || !e.postingDigest) ||
          !(await recheck())
        )
          throw Error('SERVICE_DENIED');
        // Lock the exact claim and documents through export preparation. The caller
        // supplies only the displayed digests. The trusted host selects the claim.
        const sources = await tx.$queryRaw<{ payload: unknown }[]>`SELECT d.payload
          FROM local_claims c JOIN local_batches b ON b.id=c.batch_id
          JOIN inbound_files f ON f.receipt_id=c.receipt_id
          JOIN local_documents d ON d.claim_id=c.id
          WHERE NOT b.s3_demo AND c.id=${claim}::uuid AND c.version=${version}
            AND f.archive_ref=f.sha256 || '.bin' AND f.sha256=${audit.source837}
            AND c.canonical #>> '{source,receiptId}'=f.receipt_id::text
            AND c.canonical #>> '{source,sha256}'=f.sha256
            AND d.id=${document}::uuid AND d.kind='835' AND d.sent_at IS NOT NULL
            AND d.sha256=${audit.source835}
            AND (SELECT count(*)=1 AND bool_and(actor='worker') FROM audit_events
              WHERE entity='local_document' AND entity_id=d.id AND action='LOCAL_PUBLICATION')
          FOR SHARE OF c,f,d`;
        if (
          sources.length !== 1 ||
          createHash('sha256').update(JSON.stringify(sources[0]!.payload)).digest('hex') !==
            audit.source835
        )
          throw Error('SERVICE_CHANGED');
        if (!isDeepStrictEqual(access, await authorize()) || employee.expiresAt <= Date.now())
          throw Error('SERVICE_DENIED');
        const request = randomUUID();
        await tx.audit_events.create({
          data: {
            actor: 'finance',
            employee_id: employee.employeeId,
            employee_role: 'finance',
            entity: 'posting_export',
            id: request,
            entity_id: rows.at(-1)!.id,
            action: 'PREPARE_POSTING_AUDIT',
          },
        });
        // Every column is constrained by ServicePolicy and replayed ServiceEvent schemas.
        const csv =
          [
            'request,case,policy,sequence,time,actor,role,reason,action,confirmed,evidence,posting_digest,result,source_837_sha256,remittance_835_sha256,case_verified_reversals',
            ...history.map((e) =>
              [
                request,
                e.key,
                e.revision,
                e.sequence,
                e.at,
                e.actor,
                e.role,
                'Posting discrepancy',
                e.step,
                e.confirmed,
                e.evidence,
                e.postingDigest,
                e.step === 'close' ? 'Closed' : e.step === 'wait' ? 'Waiting' : 'Active',
                audit.source837,
                audit.source835,
                reversals,
              ].join(','),
            ),
          ].join('\r\n') + '\r\n';
        await confirmAccess();
        return { clock: before, history, csv, request };
      }
      if (!command) {
        await confirmAccess();
        return { clock: before, history };
      }
      if (command.base !== history.length) throw Error('SERVICE_CHANGED');
      if (pendingHandoff(history) && command.step === 'transfer') throw Error('HANDOFF_PENDING');
      // A read may have waited behind another employee or a delayed source response.
      if (recheck && !(await recheck())) throw Error('SERVICE_CHANGED');
      if (!isDeepStrictEqual(access, await authorize()) || employee.expiresAt <= Date.now())
        throw Error('SERVICE_DENIED');
      const signedAt = new Date();
      const event: ServiceEvent = {
        employer: item.employer,
        key: item.key,
        revision: item.revision,
        at: signedAt.toISOString(),
        actor: employee.employeeId,
        role: access.team,
        sequence: history.length + 1,
        confirmed: command.confirmed,
        evidence: command.evidence,
        ...(command.alertDigest && { alertDigest: command.alertDigest }),
        ...(command.postingDigest && { postingDigest: command.postingDigest }),
        step: command.step,
      };
      history.push(event);
      const clock = serviceClock(policy, item, history, event.at);
      const id = randomUUID();
      await tx.audit_events.create({
        data: {
          id,
          at: signedAt,
          actor: access.team,
          employee_id: employee.employeeId,
          employee_role: employee.role,
          entity: 'service_case',
          entity_id: id,
          action: 'SERVICE_' + event.step,
        },
      });
      await tx.local_service_log.create({
        data: {
          id,
          employer: item.employer,
          case_key: item.key,
          sequence: event.sequence,
          entry: event.sequence === 1 ? { event, item, policy } : { event },
        },
      });
      // A pilot grant may outlive the browser session while source checks or writes wait.
      // Reject inside the transaction so the signed entry and its audit roll back together.
      await confirmAccess();
      return { clock, history };
    });
  }
  // One snapshot for the authorized board. Saving still locks and replays the case.
  // Check before invoking the host and again on either outcome. A slow
  // source can fail with details that a revoked session must never receive.
  async function readSource<T>(expected: Access, employer: string, read: () => Promise<T>) {
    const pinned = structuredClone(expected);
    const check = async () => {
      if (
        pinned.employer !== employer ||
        !permitted(pinned) ||
        !isDeepStrictEqual(pinned, await authorize()) ||
        VerifiedEmployee.parse(pinned.employee).expiresAt <= Date.now()
      )
        throw Error('SERVICE_DENIED');
    };
    await check();
    try {
      return await read();
    } finally {
      await check();
    }
  }
  async function inspect(records: ServiceCase[], configured: ServicePolicy, expected: Access) {
    const access = structuredClone(expected);
    const policy = ServicePolicy.parse(configured);
    const items = structuredClone(records);
    const employee = VerifiedEmployee.parse(access.employee);
    const check = async () => {
      if (
        !isDeepStrictEqual(access, await authorize()) ||
        !permitted(access) ||
        access.employer !== policy.employer ||
        employee.expiresAt <= Date.now()
      )
        throw Error('SERVICE_DENIED');
    };
    await check();
    for (const item of items) {
      const owner = policy.owners[item.queue];
      if (item.employer !== access.employer || ![owner.primary, owner.backup].includes(access.team))
        throw Error('SERVICE_DENIED');
    }
    const rows = await db.$transaction(
      (tx) =>
        tx.local_service_log.findMany({
          where: { employer: access.employer, case_key: { in: items.map((i) => i.key) } },
          include: { audit: true },
          orderBy: { sequence: 'asc' },
        }),
      { isolationLevel: 'RepeatableRead' },
    );
    const grouped = new Map<string, Entry[]>();
    for (const row of rows) {
      const list = grouped.get(row.case_key) ?? [];
      list.push(row);
      grouped.set(row.case_key, list);
    }
    const now = new Date().toISOString();
    const result = new Map(
      items.map((item) => [
        item.key,
        replay(grouped.get(item.key) ?? [], item, policy, access, now),
      ]),
    );
    await check();
    return result;
  }
  return { apply, inspect, readSource, close: () => db.$disconnect() };
}
