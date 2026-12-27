import { createHash } from 'node:crypto';
import { LocalReview, parseCanonicalClaim, RecoveryCase } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';
import { priceLocal } from '@rez-claims/domain';
import { verifiedRoster, verifiedSchedule } from './localReference.js';
import { bankFindings } from './bankEvidence.js';
import { jobKey } from './JobStore.js';
import { responseIssues, type PendingReply } from './responseEvidence.js';
import { requireRunLedger } from './localLedger.js';
import { requireOriginalSubmission } from './originalSubmission.js';
import { identityEvidence } from './remittanceEvidence.js';
import { monitorAlert } from './serviceMonitor.js';

type Tx = Prisma.TransactionClient;
const digest = (facts: unknown[]) =>
  createHash('sha256').update(JSON.stringify(facts)).digest('hex');

async function verifiedClaim(tx: Tx, batch: string, claim: string) {
  const row = await tx.local_claims.findFirstOrThrow({
    where: { id: claim, batch_id: batch, batch: { ready: true, s3_demo: false } },
    include: {
      ...identityEvidence,
      batch: { select: { replay_of: true, s3_demo: true, replenished_at: true } },
      job: { include: { dead_letter: true } },
      events: true,
    },
  });
  await requireOriginalSubmission(tx, row);
  const input = parseCanonicalClaim(row.canonical);
  if (
    !row.job ||
    row.job.idempotency_key !==
      jobKey(row.receipt_id, input.source.transaction, input.claimReference)
  )
    throw Error('INCIDENT_JOB_CHANGED');
  return { ...row, job: row.job };
}

// A restored job can still say DONE when its stored pricing evidence has changed.
async function verifyPricing(tx: Tx, row: Awaited<ReturnType<typeof verifiedClaim>>) {
  const review = LocalReview.parse(row.review);
  const { schedule, reference } = await verifiedSchedule(tx, row.batch_id, review.schedule);
  const roster = await verifiedRoster(tx, reference, review.roster);
  const fresh = priceLocal(parseCanonicalClaim(row.canonical), [], roster, schedule);
  if (JSON.stringify(LocalReview.parse(fresh.review)) !== JSON.stringify(review))
    throw Error('INCIDENT_PRICING_CHANGED');
  return review;
}

async function verifyEvent(tx: Tx, row: Awaited<ReturnType<typeof verifiedClaim>>, action: string) {
  const event = row.events.find((e) => e.action === action);
  const audit = await tx.audit_events.findMany({
    where: { entity: 'local_claim', entity_id: row.id, action },
  });
  if (!event || audit.length !== 1 || audit[0]!.actor !== event.actor)
    throw Error('INCIDENT_HISTORY_CHANGED');
  return event;
}

// Reconstruct the original alert even after the live overdue query drops it.
// The trusted host pins the original document and, for pending replies, receipt.
async function remittanceRecovery(tx: Tx, scope: Extract<RecoveryCase, { documentId: string }>) {
  const { employer, batch, claim, documentId, reason } = scope;
  const row = await verifiedClaim(tx, batch, claim);
  const doc = await tx.local_documents.findFirstOrThrow({
    where: { id: documentId, claim_id: claim, kind: '835' },
  });
  const pending = new Map<string, PendingReply>();
  if (!doc.sent_at || !doc.sha256 || (await responseIssues(tx, { claim }, pending)).size)
    throw Error('RESPONSE_EVIDENCE_MISMATCH');
  const publication = await verifyEvent(tx, row, 'REMITTANCE_SENT');
  const reply = doc.response_kind
    ? await verifyEvent(tx, row, doc.response_kind + '_' + doc.response_result)
    : null;
  const receipt = pending.get(claim)?.receiptId ?? reply?.evidence_ref;
  let opened = doc.sent_at;
  const finance = reason === 'Reconciliation overdue';
  let resolution: 'WAITING_REPLY' | 'CONFIRM_REPLY' | 'REPLY_ACCEPTED' | 'REPLY_REJECTED' |
    'REJECTION_REVIEWED' | 'MATCH_REQUIRED' | 'MATCH_VERIFIED';
  const facts = [documentId, doc.sha256, publication.id, receipt, reply?.id, doc.responded_at];
  if (reason === '835 confirmation overdue') {
    if (scope.receiptId !== receipt) throw Error('RESPONSE_EVIDENCE_MISMATCH');
    const archived = await tx.inbound_files.findUniqueOrThrow({ where: { receipt_id: scope.receiptId } });
    opened = archived.received_at;
    facts.push(archived.sha256);
  }
  if (finance) {
    if (reply?.action !== '999_ACCEPTED' || !doc.responded_at ||
        !['SETTLED', 'RECONCILED'].includes(row.payment_state) || row.events.some(e => e.action === 'PAYMENT_RETURNED'))
      throw Error('INVALID_RECONCILIATION');
    const settled = await verifyEvent(tx, row, 'SETTLE');
    const bank = await bankFindings(tx, { claim });
    if (bank.approvalAudit.has(claim) || bank.issues.has(claim)) throw Error('INVALID_RECONCILIATION');
    await requireRunLedger(tx, batch);
    opened = new Date(Math.max(settled.at.getTime(), doc.responded_at.getTime()));
    const match = row.payment_state === 'RECONCILED' ? await verifyEvent(tx, row, 'RECONCILE') : null;
    facts.push(settled.id, match?.id);
    resolution = match ? 'MATCH_VERIFIED' : 'MATCH_REQUIRED';
  } else if (!reply) {
    resolution = receipt ? 'CONFIRM_REPLY' : 'WAITING_REPLY';
  } else if (reply.action === '999_ACCEPTED') {
    resolution = 'REPLY_ACCEPTED';
  } else {
    const action = doc.response_kind + '_REJECTION_REVIEWED';
    const review = row.events.some(e => e.action === action) ? await verifyEvent(tx, row, action) : null;
    if (review && (review.evidence_ref !== documentId || review.revision <= reply.revision))
      throw Error('RESPONSE_EVIDENCE_MISMATCH');
    facts.push(review?.id);
    resolution = review ? 'REJECTION_REVIEWED' : 'REPLY_REJECTED';
  }
  const signal = monitorAlert(employer, {
    batch, claim, kind: reason, team: finance ? 'Finance' : 'Operations', since: opened.toISOString(),
  });
  const resolved = ['REPLY_ACCEPTED', 'REJECTION_REVIEWED', 'MATCH_VERIFIED'].includes(resolution);
  return { ...signal, resolved, alert: { ...signal.alert!, recovery: resolution,
    digest: digest([signal.alert!.digest, ...facts, resolution]) } };
}

// A terminal event alone cannot establish that the worker exhausted or completed
// the recorded attempts. Alert delivery is independent of the attempt lifecycle.
async function verifiedJobOutcome(
  tx: Tx,
  job: { id: string; attempts: number; max_attempts: number },
  outcome: 'JOB_DEAD' | 'JOB_DONE',
) {
  const events = await tx.audit_events.findMany({
    where: { entity: 'claim_job', entity_id: job.id, action: { not: 'JOB_ALERTED' } },
    select: { id: true, action: true, actor: true },
  });
  const count = (action: string) => events.filter((e) => e.action === action).length;
  const terminal = events.filter((e) => e.action === outcome);
  if (
    job.attempts < 1 ||
    job.attempts > job.max_attempts ||
    events.some((e) => e.actor !== 'system') ||
    events.length !== 2 * job.attempts + 1 ||
    count('JOB_QUEUED') !== 1 ||
    count('JOB_STARTED') !== job.attempts ||
    count('JOB_RETRY') + count('JOB_RECOVERED') !== job.attempts - 1 ||
    terminal.length !== 1
  )
    throw Error('INCIDENT_HISTORY_CHANGED');
  return terminal[0]!.id;
}

// Preserve the original alert key after it disappears from the live alert list.
// No monetary amounts, patient data or raw evidence leave the host.
export async function incidentRecovery(tx: Tx, input: RecoveryCase) {
  const scope = RecoveryCase.parse(input);
  if ('documentId' in scope) return remittanceRecovery(tx, scope);
  const { employer, batch, claim, failure } = scope;
  const row = await verifiedClaim(tx, batch, claim);
  if (scope.reason === 'Funding wait') {
    const short = await verifyEvent(tx, row, 'FUNDING_SHORTFALL');
    const approved = await verifyEvent(tx, row, 'APPROVE');
    if (
      short.id !== failure ||
      approved.revision >= short.revision ||
      !approved.amount ||
      row.claim_state !== 'APPROVED' ||
      row.job.status !== 'DONE'
    )
      throw Error('INVALID_SHORTFALL');
    const pricing = await verifyPricing(tx, row);
    if (pricing.total !== approved.amount) throw Error('INVALID_SHORTFALL');
    await requireRunLedger(tx, batch);
    const signal = monitorAlert(employer, {
      batch,
      claim,
      kind: scope.reason,
      team: 'Finance',
      since: short.at.toISOString(),
    });
    const resolved = row.payment_state !== 'AWAITING_FUNDS';
    const reserve = resolved ? await verifyEvent(tx, row, 'RESERVE') : null;
    if (reserve) {
      const bank = await bankFindings(tx, { claim });
      if (
        !approved.consumed_at ||
        reserve.revision <= short.revision ||
        reserve.amount !== approved.amount ||
        bank.approvalAudit.has(claim) ||
        bank.issues.has(claim)
      )
        throw Error('INVALID_RESERVATION');
      await tx.local_ledger_entries.findFirstOrThrow({
        where: {
          batch_id: batch,
          claim_id: claim,
          source_event: reserve.id,
          kind: 'PAYMENT_RESERVED',
          amount_cents: approved.amount,
        },
      });
    } else if (approved.consumed_at || row.events.some((e) => e.action === 'RESERVE')) {
      throw Error('INVALID_SHORTFALL');
    }
    const recovery = reserve ? 'RESERVED' : row.batch.replenished_at ? 'REPLENISHED' : 'SHORTFALL';
    const proof = digest([
      signal.alert!.digest,
      failure,
      approved.id,
      approved.amount,
      reserve?.id,
      recovery,
    ]);
    return { ...signal, resolved, alert: { ...signal.alert!, digest: proof, recovery } } as const;
  }
  const job = row.job;
  const dead = job.dead_letter;
  const stop = await verifyEvent(tx, row, 'PRICING_EXHAUSTED');
  if (
    job.id !== failure ||
    !dead ||
    job.status !== 'DEAD' ||
    job.attempts !== job.max_attempts ||
    !row.reasons.includes('JOB_EXHAUSTED') ||
    row.claim_state !== 'HELD' ||
    row.payment_state !== 'NONE'
  )
    throw Error('INVALID_DEAD_LETTER');
  const failureEvent = await verifiedJobOutcome(tx, job, 'JOB_DEAD');
  const lastFailure = job.last_error;
  if (lastFailure !== 'TRANSIENT' && lastFailure !== 'LEASE_EXPIRED')
    throw Error('INVALID_DEAD_LETTER');
  const signal = monitorAlert(employer, {
    batch,
    claim,
    kind: scope.reason,
    team: 'Engineering',
    since: dead.created_at.toISOString(),
    job: {
      status: 'DEAD',
      attempts: job.attempts,
      limit: job.max_attempts,
      lastFailure,
      deadLetterRecorded: true,
    },
  });
  const facts = [signal.alert!.digest, failure, stop.id, failureEvent];
  if (scope.replay) {
    const start = await tx.local_replay_starts.findFirstOrThrow({
      where: {
        batch_id: scope.replay,
        original_id: claim,
        original_batch: batch,
        receipt_id: row.receipt_id,
        sha256: row.receipt.sha256,
        scenario: row.scenario,
      },
    });
    const target = await tx.local_claims.findFirstOrThrow({
      where: { batch_id: start.batch_id, scenario: row.scenario },
    });
    const replay = await verifiedClaim(tx, start.batch_id, target.id);
    if (
      replay.batch.replay_of !== claim ||
      replay.job.status !== 'DONE' ||
      replay.receipt_id === row.receipt_id ||
      replay.reasons.includes('JOB_EXHAUSTED')
    )
      throw Error('UNVERIFIED_REPLAY');
    await verifyPricing(tx, replay);
    const result = await verifyEvent(
      tx,
      replay,
      replay.events.some((e) => e.action === 'REVIEW_HELD') ? 'REVIEW_HELD' : 'REVIEW_REQUIRED',
    );
    const done = await verifiedJobOutcome(tx, replay.job, 'JOB_DONE');
    facts.push(start.event_id, replay.receipt.sha256, result.id, done);
  }
  return {
    ...signal,
    resolved: !!scope.replay,
    alert: {
      ...signal.alert!,
      digest: digest(facts),
      recovery: scope.replay ? 'REPLAYED' : 'EXHAUSTED',
    },
  } as const;
}
