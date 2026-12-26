import { createHash } from 'node:crypto';
import { claimsAdapter } from './claimsAdapter.js';
import { PrismaClient, type Prisma } from './generated/prisma/client.js';

type Tx = Prisma.TransactionClient;
type Lease = { id: string; lease: string };
type Job = Lease & { idempotency_key: string; attempts: number; max_attempts: number };
type Policy = { maxAttempts: number; backoffMs: number; maxDelayMs: number; staleMs: number };

function requireId(value: unknown, reason = 'INVALID_JOB_ID'): asserts value is string {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value))
    throw Error(reason);
}

// Capture both fields before any await. Undefined Prisma filters would widen a write.
function captureLease(job: Lease): Lease {
  const id = job?.id, lease = job?.lease;
  requireId(id, 'STALE_LEASE');
  requireId(lease, 'STALE_LEASE');
  return { id, lease };
}

export function jobKey(receiptId: string, transactionControl: string, claimReference: string) {
  const parts = [receiptId, transactionControl, claimReference];
  if (parts.some((v) => !v.trim())) throw new Error('INVALID_JOB_KEY');
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function audit(tx: Tx, id: string, action: string) {
  return tx.audit_events.create({
    data: { actor: 'system', entity: 'claim_job', entity_id: id, action },
  });
}

// Allocate inside the transaction that persists the corresponding outbound record.
export async function nextControl(tx: Tx, scope: string, limit: bigint) {
  if (!/^[a-zA-Z0-9_.:-]{1,80}$/.test(scope) || limit < 1n || limit > 9223372036854775807n)
    throw new Error('INVALID_CONTROL_SCOPE_OR_LIMIT');
  const [row] = await tx.$queryRaw<{ last_value: bigint }[]>`
    INSERT INTO control_number_sequences(scope,last_value) VALUES (${scope},1)
    ON CONFLICT(scope) DO UPDATE SET last_value=control_number_sequences.last_value+1
    WHERE control_number_sequences.last_value < ${limit} RETURNING last_value`;
  if (!row) throw new Error('CONTROL_EXHAUSTED');
  return row.last_value;
}

export function createJobStore(url: string, policy: Policy) {
  const { maxAttempts, backoffMs, maxDelayMs, staleMs } = policy;
  if (
    ![maxAttempts, backoffMs, maxDelayMs, staleMs].every(
      (n) => Number.isSafeInteger(n) && n > 0 && n <= 2147483647,
    ) ||
    maxAttempts > 30 ||
    maxDelayMs < backoffMs
  )
    throw new Error('INVALID_JOB_POLICY');
  const db = new PrismaClient({ adapter: claimsAdapter(url) });
  async function lockCurrent(tx: Tx, job: Lease) {
    // Compare with the database clock after acquiring the lock, including any lock wait.
    const [locked] = await tx.$queryRaw<Job[]>`
      WITH owned AS MATERIALIZED (
        SELECT * FROM claim_jobs WHERE id=${job.id}::uuid AND lease=${job.lease}::uuid
          AND status='RUNNING' FOR UPDATE
      )
      SELECT * FROM owned WHERE locked_at > clock_timestamp() - ${staleMs} * interval '1 millisecond'`;
    if (!locked) throw Error('STALE_LEASE');
    return locked;
  }
  async function retry(tx: Tx, job: Job, reason: 'LEASE_EXPIRED' | 'TRANSIENT') {
    const dead = job.attempts === job.max_attempts;
    const delay = Math.min(maxDelayMs, backoffMs * 2 ** (job.attempts - 1));
    if (dead) await tx.dead_letters.create({ data: { job_id: job.id } });
    await audit(
      tx,
      job.id,
      dead ? 'JOB_DEAD' : reason === 'LEASE_EXPIRED' ? 'JOB_RECOVERED' : 'JOB_RETRY',
    );
    // Audit or dead-letter storage can block past the worker deadline. Fence
    // the final write so those records roll back with an expired attempt.
    // Recovery alone may settle an expired lease, never a replacement lease.
    const changed = await tx.$executeRaw`
      UPDATE claim_jobs SET status=${dead ? 'DEAD' : 'READY'},last_error=${reason},
        locked_at=NULL,locked_by=NULL,lease=NULL,
        next_attempt_at=clock_timestamp()+${delay} * interval '1 millisecond'
      WHERE id=${job.id}::uuid AND lease=${job.lease}::uuid AND status='RUNNING'
        AND (locked_at <= clock_timestamp() - ${staleMs} * interval '1 millisecond')
          = ${reason === 'LEASE_EXPIRED'}`;
    if (changed !== 1) throw Error('STALE_LEASE');
    return dead ? 'DEAD' : 'READY';
  }
  return {
    async enqueue(key: string) {
      if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('INVALID_JOB_KEY');
      return db.$transaction(async (tx) => {
        return enqueueInTransaction(tx, key, maxAttempts);
      });
    },
    async take(worker: string, onlyId?: string) {
      requireId(worker, 'INVALID_WORKER');
      if (arguments.length > 1) requireId(onlyId);
      return db.$transaction(async (tx) => {
        const [job] = await tx.$queryRaw<Job[]>`
          UPDATE claim_jobs SET status='RUNNING', attempts=attempts+1,locked_by=${worker}::uuid,
            locked_at=clock_timestamp(),lease=gen_random_uuid()
          WHERE id=(SELECT id FROM claim_jobs WHERE status='READY' AND next_attempt_at<=now() AND (${onlyId ?? null}::uuid IS NULL OR id=${onlyId ?? null}::uuid)
            ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED)
          RETURNING id,lease,idempotency_key,attempts,max_attempts`;
        if (job) await audit(tx, job.id, 'JOB_STARTED');
        return job;
      });
    },
    // Database effects only. The lease check and completion share a transaction with the effects.
    async complete<T>(input: Lease, persist: (tx: Tx) => Promise<T>) {
      const job = captureLease(input);
      return db.$transaction(async (tx) => {
        await lockCurrent(tx, job);
        const output = await persist(tx);
        await audit(tx, job.id, 'JOB_DONE');
        // A long callback can cross its deadline. Roll back the effects and
        // completion audit together and leave the attempt for recovery.
        const changed = await tx.$executeRaw`
          UPDATE claim_jobs SET status='DONE',last_error=NULL,locked_at=NULL,locked_by=NULL,lease=NULL
          WHERE id=${job.id}::uuid AND lease=${job.lease}::uuid AND status='RUNNING'
            AND locked_at > clock_timestamp() - ${staleMs} * interval '1 millisecond'`;
        if (changed !== 1) throw Error('STALE_LEASE');
        return output;
      });
    },
    async fail(input: Lease) {
      const job = captureLease(input);
      return db.$transaction(async (tx) => {
        const locked = await lockCurrent(tx, job);
        return retry(tx, locked, 'TRANSIENT');
      });
    },
    async recoverOne(onlyId?: string) {
      if (arguments.length) requireId(onlyId);
      return db.$transaction(async (tx) => {
        const [job] = await tx.$queryRaw<Job[]>`SELECT * FROM claim_jobs WHERE status='RUNNING'
          AND (${onlyId ?? null}::uuid IS NULL OR id=${onlyId ?? null}::uuid) AND locked_at<=now()-${staleMs} * interval '1 millisecond'
          ORDER BY locked_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`;
        return job ? retry(tx, job, 'LEASE_EXPIRED') : null;
      });
    },
    pendingAlerts: () =>
      db.dead_letters.findMany({
        where: { alerted_at: null },
        orderBy: [{ created_at: 'asc' }, { job_id: 'asc' }],
        take: 100,
      }),
    async markAlerted(id: string) {
      requireId(id);
      return db.$transaction(async (tx) => {
        const count = await tx.$executeRaw`UPDATE dead_letters SET alerted_at=clock_timestamp()
          WHERE job_id=${id}::uuid AND alerted_at IS NULL`;
        if (count) await audit(tx, id, 'JOB_ALERTED');
        return { count };
      });
    },
    close: () => db.$disconnect(),
  };
}

export async function enqueueInTransaction(tx: Tx, key: string, maxAttempts: number) {
  // TIMESTAMPTZ(3) rounds up. Only immediate jobs should floor the due time.
  const [created] = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO claim_jobs(idempotency_key,max_attempts,next_attempt_at)
    VALUES (${key},${maxAttempts},date_trunc('milliseconds',transaction_timestamp()))
    ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`;
  if (!created)
    return (await tx.claim_jobs.findUniqueOrThrow({ where: { idempotency_key: key } })).id;
  await audit(tx, created.id, 'JOB_QUEUED');
  return created.id;
}
