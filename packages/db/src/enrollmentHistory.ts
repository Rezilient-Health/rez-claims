import { randomUUID, createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  PayeeDirectory,
  StoredEnrollment,
  PayeeEnrollment,
  EnrollmentCommand,
  VerifiedEmployee,
} from '@rez-claims/contracts';
import { claimsAdapter } from './claimsAdapter.js';
import { PrismaClient, type Prisma } from './generated/prisma/client.js';

type Access = { employee: VerifiedEmployee; directory: unknown };
type Target = Pick<PayeeEnrollment, 'scope' | 'mapping' | 'payee'>;
function transition(
  history: PayeeEnrollment[],
  target: Target,
  command: EnrollmentCommand,
  employee: string,
): PayeeEnrollment {
  const prior = history.at(-1);
  if (command.base !== history.length) throw Error('STALE_ENROLLMENT');
  if (command.step === 'prepare') {
    if (command.start > command.end || history.some((h) => h.revision === command.revision))
      throw Error('INVALID_ENROLLMENT_VERSION');
    return {
      ...target,
      revision: command.revision,
      start: command.start,
      end: command.end,
      preparedBy: employee,
      status: 'pending',
    };
  }
  if (!prior || prior.status === 'revoked' || command.revision !== prior.revision)
    throw Error('STALE_ENROLLMENT');
  if (command.step === 'revoke') return { ...prior, status: 'revoked' };
  if (
    !isDeepStrictEqual(target, {
      scope: prior.scope,
      mapping: prior.mapping,
      payee: prior.payee,
    }) ||
    prior.status !== 'pending' ||
    prior.preparedBy.toLowerCase() === employee.toLowerCase()
  )
    throw Error('INDEPENDENT_APPROVAL_REQUIRED');
  return {
    ...prior,
    status: 'approved',
    decision: {
      reviewer: employee,
      role: 'finance',
      revision: prior.revision,
      confirmed: true,
      evidence: command.evidence,
    },
  };
}

// Test host only. The directory and session come from the same trusted scope.
// No bank credentials, routing instructions or disbursement commands.
export function createEnrollmentHistory(url: string, authorize: () => Promise<Access | null>) {
  const db = new PrismaClient({ adapter: claimsAdapter(url) });
  async function review(mapping: string, input?: unknown) {
    const pinned = await enrollmentAccess(mapping, authorize);
    return db.$transaction((tx) =>
      reviewEnrollment(
        tx,
        pinned,
        async () => isDeepStrictEqual(pinned, await enrollmentAccess(mapping, authorize)),
        input,
      ),
    );
  }
  return { review, close: () => db.$disconnect() };
}

async function enrollmentAccess(mapping: string, authorize: () => Promise<Access | null>) {
  const value = await authorize();
  const employee = VerifiedEmployee.parse(value?.employee);
  if (employee.role !== 'finance' || employee.expiresAt <= Date.now())
    throw Error('FINANCE_REQUIRED');
  const { scope, rows } = PayeeDirectory.parse(value?.directory);
  const row = rows.find((r) => r.mapping === mapping);
  if (!row) throw Error('UNKNOWN_MAPPING');
  return { employee, scope, row };
}

export async function reviewEnrollment(
  tx: Prisma.TransactionClient,
  pinned: Awaited<ReturnType<typeof enrollmentAccess>>,
  authorized: () => Promise<boolean>,
  input?: unknown,
  context?: { task: string; fingerprint: string; expected?: string },
) {
  const command = input === undefined ? undefined : EnrollmentCommand.parse(input);
  const { scope, row, employee } = pinned;
  const mapping = row.mapping;
  if (employee.role !== 'finance' || employee.expiresAt <= Date.now())
    throw Error('FINANCE_REQUIRED');
  const { organization, group, contract, plan, location } = scope;
  const stream = [organization, group, contract, plan, location, mapping].join('/');
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('payee_history'),hashtext(${stream}))`;
  const scopeKey = createHash('sha256').update(stream).digest('hex');
  // A missing tail leaves an apparently complete sequence. Check from
  // the audit side too, before reads or writes can reuse an older approval.
  // A legacy orphan has no trustworthy scope, so Finance must reconcile
  // it before any enrollment can be relied on.
  const orphan = await tx.$queryRaw<{ id: string }[]>`
    SELECT a.id FROM audit_events a
    WHERE a.entity = 'payee_history'
      AND (a.enrollment_scope = ${scopeKey} OR a.enrollment_scope IS NULL)
      AND NOT EXISTS (
        SELECT 1 FROM local_payee_history h WHERE h.id = a.entity_id
          AND (a.enrollment_scope IS NULL OR h.stream = ${stream})
      )
    LIMIT 1`;
  if (orphan.length) throw Error('INVALID_ENROLLMENT_HISTORY');
  const events = await tx.local_payee_history.findMany({
    where: { stream },
    orderBy: { sequence: 'asc' },
    include: { audit: true },
  });
  // The FK identifies the linked event, but a restore may also contain
  // another decision claiming the same history row. Check the whole stream.
  if (events.length && await tx.audit_events.count({
    where: { entity: 'payee_history', entity_id: { in: events.map(e => e.id) } },
  }) !== events.length) throw Error('INVALID_ENROLLMENT_HISTORY');
  const history: PayeeEnrollment[] = [];
  const fingerprint = createHash('sha256').update(JSON.stringify({ scope, row })).digest('hex');
  const decisions: { step: EnrollmentCommand['step']; at: string; evidence: string }[] = [];
  function track({ step, evidence }: EnrollmentCommand, at: Date) {
    // Project only the latest revision. Employee IDs stay in the audit store.
    if (step === 'prepare') decisions.length = 0;
    decisions.push({ step, evidence, at: at.toISOString() });
  }
  // Bind the displayed decision to the locked history. Sequence and revision
  // alone cannot distinguish two restorations with different supporting evidence.
  let reviewFingerprint = context?.fingerprint ?? fingerprint;
  function bindDecision(id: string, at: Date, actor: string, entry: unknown) {
    // Parse before hashing to normalize the key order across JSONB round trips.
    reviewFingerprint = createHash('sha256')
      .update(JSON.stringify([reviewFingerprint, id, at, actor, StoredEnrollment.parse(entry)]))
      .digest('hex');
  }
  let currentDigest = '';
  for (const { sequence, id, entry, audit } of events) {
    const parsed = StoredEnrollment.safeParse(entry);
    if (!parsed.success) throw Error('INVALID_ENROLLMENT_HISTORY');
    const stored = parsed.data;
    const { command: previous, record } = stored;
    const { revision, ...oldScope } = record.scope;
    if (
      sequence !== history.length + 1 ||
      (audit.enrollment_scope !== null && audit.enrollment_scope !== scopeKey) ||
      audit.actor !== 'Finance' ||
      audit.entity !== 'payee_history' ||
      audit.entity_id !== id ||
      audit.employee_role !== 'finance' ||
      !audit.employee_id ||
      audit.action !== 'ENROLLMENT_' + previous.step ||
      record.mapping !== mapping ||
      !isDeepStrictEqual(oldScope, {
        organization,
        group,
        contract,
        plan,
        location,
        enabled: true,
      })
    )
      throw Error('INVALID_ENROLLMENT_HISTORY');
    // Only replay failures belong to the saved mapping. Preserve live command
    // errors (including stale revisions and independent approval requirements).
    let expected;
    try {
      expected = transition(
        history,
        { scope: record.scope, mapping, payee: record.payee },
        previous,
        audit.employee_id,
      );
    } catch {
      throw Error('INVALID_ENROLLMENT_HISTORY');
    }
    if (!isDeepStrictEqual(record, expected)) throw Error('INVALID_ENROLLMENT_HISTORY');
    if (previous.step === 'prepare') currentDigest = stored.fingerprint;
    bindDecision(id, audit.at, audit.employee_id, stored);
    track(previous, audit.at);
    if (currentDigest !== stored.fingerprint || !currentDigest)
      throw Error('INVALID_DIRECTORY_HISTORY');
    history.push(record);
  }
  if (!(await authorized()) || employee.expiresAt <= Date.now()) throw Error('ACCESS_CHANGED');
  const approved = row.status === 'approved' && row.approvalRevision === scope.revision;
  if (command) {
    if (context && context.expected !== reviewFingerprint) throw Error('STALE_DIRECTORY');
    if (command.step !== 'revoke' && !approved) throw Error('DIRECTORY_APPROVAL_REQUIRED');
    if (context && command.step !== 'prepare' && currentDigest !== fingerprint)
      throw Error('DIRECTORY_CHANGED');
    if (command.step === 'prepare') currentDigest = fingerprint;
    if (command.step === 'approve' && currentDigest !== fingerprint)
      throw Error('DIRECTORY_CHANGED');
    const record = transition(
      history,
      { scope, mapping, payee: row.payee },
      command,
      employee.employeeId,
    );
    const id = randomUUID();
    const event = await tx.audit_events.create({
      data: {
        id,
        actor: 'Finance',
        enrollment_scope: scopeKey,
        entity: 'payee_history',
        entity_id: id,
        employee_id: employee.employeeId,
        employee_role: employee.role,
        action: 'ENROLLMENT_' + command.step,
      },
    });
    const entry = {
      record, command, fingerprint: currentDigest,
      ...(context && { context: { task: context.task, fingerprint: reviewFingerprint } }),
    };
    await tx.local_payee_history.create({
      data: {
        id,
        stream,
        sequence: history.length + 1,
        entry,
      },
    });
    if (!(await authorized()) || employee.expiresAt <= Date.now()) throw Error('ACCESS_CHANGED');
    bindDecision(id, event.at, employee.employeeId.toLowerCase(), entry);
    track(command, event.at);
    history.push(record);
  }
  const latest = history.at(-1);
  return {
    history,
    reviewFingerprint,
    decisions,
    reference: decisions.at(-1)?.evidence,
    current:
      approved &&
      currentDigest === fingerprint &&
      latest?.scope.revision === scope.revision &&
      latest.payee === row.payee
        ? latest
        : null,
    paymentAllowed: false as const,
  };
}
