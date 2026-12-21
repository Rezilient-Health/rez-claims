import { compareAmendment, verifiedSettlement } from './managedEvidence.js';
import type { ScheduleCommand } from '@rez-claims/contracts';
import {
  digest,
  currentPolicy,
  scheduleWorkspace,
  type ScheduleHost,
} from './scheduleWorkspace.js';
import {
  ProcessingPolicy,
  scheduleOutcomes,
  submissionTasks,
  type decisionLibrary,
  type EmployeeAudit,
  type ManagedSettings,
} from '@rez-claims/contracts';
import {
  submissionGate,
  replacementGate,
  followupRoute,
  type FollowupEvidence,
} from '@rez-claims/domain';
import { indexClaimArchive, inspectTestSubmissions, type ClaimRoute } from '@rez-claims/x12';
import { controlScope } from './controlExamples.js';
import { PrismaClient } from './generated/prisma/client.js';
import { claimsAdapter } from './claimsAdapter.js';

type Review = {
  taskId: string;
  fingerprint: string;
  confirmed: true;
  outcome: (typeof scheduleOutcomes)[number];
};
const roles: Record<string, string> = {
  'Claims Review': 'reviewer',
  Pricing: 'pricing',
  Benefits: 'benefits',
  Finance: 'finance',
  Operations: 'admin',
};

// Worker-only boundary. Configuration and authenticated employee come from the
// host. Every action reopens the original and re-evaluates the pinned schedule.
export function createScheduleTasks(
  url: string,
  library: ReturnType<typeof decisionLibrary>,
  readHistory?: (
    receiptId: string,
    ordinal: number,
    policy: ProcessingPolicy,
  ) => Promise<FollowupEvidence>,
  assignments?: ReadonlyMap<string, ManagedSettings['receipts'][number]>,
  guide?: ManagedSettings['guidance'],
) {
  const db = new PrismaClient({ adapter: claimsAdapter(url) });
  const store = {
    workspace(host: ScheduleHost) {
      return scheduleWorkspace(db, store.evaluate, host);
    },
    sessions: {
      async revoked(digest: string) {
        const result = await db.$queryRaw<
          Array<{ revoked: boolean }>
        >`SELECT EXISTS (SELECT 1 FROM local_employee_signouts WHERE session_digest = ${digest}) AS revoked`;
        return result[0]?.revoked !== false;
      },
      async end(digest: string, actor: EmployeeAudit) {
        await db.$executeRaw`INSERT INTO local_employee_signouts(session_digest, employee_id, employee_role)
          VALUES (${digest}, ${actor.employeeId}::uuid, ${actor.role}) ON CONFLICT DO NOTHING`;
      },
    },
    close: () => db.$disconnect(),
    async evaluate(
      receiptId: string,
      ordinal: number,
      source: Uint8Array,
      route: ClaimRoute,
      configuration: unknown,
      sign?: {
        employee: EmployeeAudit;
        review: Review | Extract<ScheduleCommand, { action: 'STEP' }>;
      },
    ) {
      const policy = ProcessingPolicy.parse(configuration);
      const bytes = Buffer.from(source);
      const profile = structuredClone(route);
      const submission = sign && structuredClone(sign);
      if (profile.direction !== 'inbound' || profile.usage !== 'T')
        throw Error('TEST_INBOUND_ONLY');
      return db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${receiptId}, 3))`;
          const pinned = await currentPolicy(tx, policy);
          if (pinned && pinned.policy_hash !== digest(policy)) throw Error('STALE_POLICY');
          const receipt = await tx.inbound_files.findUniqueOrThrow({
            where: { receipt_id: receiptId },
            include: { test_control: true },
          });
          const assignment = assignments?.get(receiptId + '/' + ordinal);
          if (assignments && assignment?.sha256 !== receipt.sha256)
            throw Error('UNASSIGNED_RECEIPT');
          const control = receipt.test_control;
          if (
            receipt.duplicate_of ||
            receipt.archive_ref !== receipt.sha256 + '.bin' ||
            !control ||
            control.conflict_with ||
            control.sha256 !== receipt.sha256
          )
            throw Error('CONTROL_REQUIRED');
          const index = indexClaimArchive(
            bytes,
            { sha256: receipt.sha256, size: Number(receipt.size) },
            profile,
          );
          if (controlScope(profile, index.interchange) !== control.scope_hash)
            throw Error('CONTROL_MISMATCH');
          const item = inspectTestSubmissions(bytes)[ordinal - 1];
          if (
            !item ||
            item.ordinal !== ordinal ||
            index.entries[item.transaction - 1]?.format !== item.form
          )
            throw Error('UNKNOWN_CLAIM');
          if (assignments && item.group !== policy.group) throw Error('GROUP_MISMATCH');
          const plan = submissionTasks(item, library);
          // A comparison cannot be confirmed concurrently with a change to its rates.
          await tx.$queryRaw`SELECT id FROM fee_schedules WHERE version=${policy.scheduleVersion} FOR UPDATE`;
          await tx.$queryRaw`SELECT entry_id FROM fee_schedule_entries WHERE schedule_id IN (SELECT id FROM fee_schedules WHERE version=${policy.scheduleVersion}) ORDER BY entry_id FOR SHARE`;
          const row = await tx.fee_schedules.findUnique({
            where: { version: policy.scheduleVersion },
            include: { entries: { orderBy: { entry_id: 'asc' } } },
          });
          const schedule = row && {
            version: row.version,
            status: row.status,
            signedBy: row.signed_by,
            sourceDocRef: row.source_doc_ref,
            sourceSha256: row.source_sha256,
            effectiveFrom: row.effective_from.toISOString().slice(0, 10),
            effectiveThrough: row.effective_through.toISOString().slice(0, 10),
            entries: row.entries.map((e) => ({
              id: e.entry_id,
              setting: e.setting,
              codeSystem: e.code_system,
              codeStart: e.code_start,
              codeEnd: e.code_end,
              modifiers: e.modifiers,
              basis: e.basis,
              rateCents: e.rate_cents,
              percentBps: e.percent_bps,
            })),
          };
          let gate = submissionGate(item, plan, policy, schedule);
          const primary =
            gate.reason === 'GROUP_MISMATCH'
              ? 'Benefits'
              : gate.reason === 'PROCESSING_DISABLED'
                ? 'Operations'
                : ['INTAKE_REVIEW', 'NON_ORIGINAL', 'SPECIAL_REVIEW'].includes(gate.reason)
                  ? plan.primary.owner
                  : 'Pricing';
          const history =
            gate.reason === 'NON_ORIGINAL' && readHistory
              ? await readHistory(receiptId, ordinal, structuredClone(policy))
              : undefined;
          const followup =
            gate.reason === 'NON_ORIGINAL'
              ? followupRoute(item, policy, history ?? { history: [] })
              : undefined;
          const owner = followup?.role ?? roles[primary];
          if (!owner) throw Error('UNKNOWN_OWNER');
          const unpaid = assignment?.unpaidOriginal;
          const replacement =
            unpaid &&
            followup?.step === 'COMPARE_REPLACEMENT' &&
            'original' in followup &&
            followup.original === unpaid.original &&
            item.prior[0] === unpaid.payerControl &&
            item.form === unpaid.form
              ? unpaid
              : undefined;
          if (replacement) gate = replacementGate(item, plan, policy, schedule);
          const amendment =
            gate.reason === 'RATE_MISSING'
              ? compareAmendment(item, gate.line, policy, assignment?.amendment)
              : null;
          const settlement = verifiedSettlement(item, assignment?.prior, followup?.step);
          const guidance =
            amendment && policy.assistance && guide
              ? {
                  version: guide.version,
                  provider: guide.provider,
                  action: (amendment.matches ? guide.signed : guide.missing).action,
                }
              : null;
          const evidence = {
            ...(assignment
              ? {
                  amendment,
                  guidance,
                  settlement,
                  ...(replacement
                    ? {
                        replacement: {
                          original: replacement.original,
                          payerControl: replacement.payerControl,
                          billed: replacement.billed,
                          reason: gate.reason,
                        },
                      }
                    : {}),
                  assignmentHash: digest(assignment),
                  group: policy.group,
                }
              : {}),
            organization: policy.organization,
            archive: receipt.sha256,
            schedule: policy.scheduleVersion,
            scheduleHash: digest(schedule),
            ...(followup ? { followup: followup.step, historyHash: digest(history ?? null) } : {}),
            lines: item.lines.map((l) => ({
              line: l.number,
              billedCents: l.cents,
              units: l.units,
              dates: l.dates,
            })),
            form: item.form,
            owner,
            gate,
            plan,
          };
          const policyHash = digest(policy);
          const fingerprint = digest({ receiptId, policyHash, evidence });
          const latest = await tx.local_schedule_tasks.findFirst({
            where: { receipt_id: receiptId, ordinal },
            orderBy: { revision: 'desc' },
            include: { review: true },
          });
          if (latest && assignments) {
            const saved = latest.evidence as { group?: string };
            if (saved.group && saved.group !== policy.group) throw Error('STALE_POLICY');
          }
          if (
            latest &&
            (latest.policy_revision > policy.revision ||
              (latest.policy_revision === policy.revision && latest.policy_hash !== policyHash) ||
              (latest.evidence as { organization: string }).organization !== policy.organization)
          )
            throw Error('STALE_POLICY');
          if (submission) {
            const { employee, review } = submission;
            if (
              !latest ||
              latest.review ||
              latest.id !== review.taskId ||
              latest.fingerprint !== fingerprint ||
              review.fingerprint !== fingerprint
            )
              throw Error('STALE_REVIEW');
            if (
              !employee.employeeId ||
              employee.role !== owner ||
              review.confirmed !== true ||
              ('outcome' in review &&
                (!scheduleOutcomes.includes(review.outcome) ||
                  (review.outcome === 'CONFIRM_COMPARISON' && gate.status !== 'REVIEW_REQUIRED')))
            )
              throw Error('REVIEW_NOT_ALLOWED');
            const prior = await tx.local_schedule_steps.findMany({
              where: { task_id: latest.id },
              include: { event: true },
            });
            const has = (key: string) => prior.some((r) => r.step === key);
            if ('step' in review) {
              const { step } = review;
              const pricing = ['INSPECT', 'ACCEPT_GUIDANCE', 'DECLINE_GUIDANCE'].includes(step);
              if (pricing) {
                const signed = prior.some(
                  (r) => r.step === 'INSPECT' && r.event.employee_id === employee.employeeId,
                );
                if (
                  !guidance ||
                  !policy.assistance ||
                  !amendment ||
                  owner !== 'pricing' ||
                  has('ACCEPT_GUIDANCE') ||
                  has('DECLINE_GUIDANCE') ||
                  (step === 'INSPECT' ? signed : !signed)
                )
                  throw Error('REVIEW_NOT_ALLOWED');
              } else {
                const next = has('REVERSE')
                  ? 'STAGE_835'
                  : has('MATCH_SETTLEMENT')
                    ? 'REVERSE'
                    : 'MATCH_SETTLEMENT';
                if (
                  owner !== 'finance' ||
                  !settlement ||
                  step !== next ||
                  has(step) ||
                  (step !== 'MATCH_SETTLEMENT' && !settlement.authorized)
                )
                  throw Error('REVIEW_NOT_ALLOWED');
              }
              const event = await tx.audit_events.create({
                data: {
                  actor: owner,
                  employee_id: employee.employeeId,
                  employee_role: owner,
                  entity: 'schedule_task',
                  entity_id: latest.id,
                  action: step,
                },
              });
              await tx.local_schedule_steps.create({
                data: {
                  event_id: event.id,
                  task_id: latest.id,
                  step,
                  original_key: pricing
                    ? null
                    : digest([
                        policy.organization,
                        policy.group,
                        settlement!.original,
                        ...(step === 'MATCH_SETTLEMENT' ? [latest.id] : []),
                      ]),
                  delta_cents: step === 'REVERSE' ? -BigInt(settlement!.amount) : null,
                  document: step === 'STAGE_835' ? assignment!.prior!.correction!.document : null,
                },
              });
            } else {
              if (has('REVERSE') || has('STAGE_835')) throw Error('REVIEW_NOT_ALLOWED');
              const event = await tx.audit_events.create({
                data: {
                  actor: owner,
                  employee_id: employee.employeeId,
                  employee_role: owner,
                  entity: 'schedule_task',
                  entity_id: latest.id,
                  action: review.outcome,
                },
              });
              await tx.local_schedule_reviews.create({
                data: {
                  event_id: event.id,
                  task_id: latest.id,
                  outcome: review.outcome,
                  confirmed: true,
                },
              });
            }
          }
          const task =
            latest?.fingerprint === fingerprint
              ? latest
              : await tx.local_schedule_tasks.create({
                  data: {
                    receipt_id: receiptId,
                    ordinal,
                    revision: (latest?.revision ?? 0) + 1,
                    policy_revision: policy.revision,
                    policy_hash: policyHash,
                    fingerprint,
                    evidence: JSON.parse(JSON.stringify(evidence)),
                  },
                });
          return {
            taskId: task.id,
            revision: task.revision,
            fingerprint,
            evidence,
            outcome:
              (submission && 'outcome' in submission.review ? submission.review.outcome : null) ??
              (latest?.id === task.id ? (latest.review?.outcome ?? null) : null),
          };
        },
        { isolationLevel: 'ReadCommitted' },
      );
    },
  };
  return store;
}
