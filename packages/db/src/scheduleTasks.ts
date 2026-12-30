import { invalidCodingHistory, submittedRateFields } from './codingHistory.js';
import { isDeepStrictEqual } from 'node:util';
import { reserveVoidControls } from './voidControls.js';
import { postingCandidate } from './postingConfirmation.js';
import { invalidVoidHistory } from './voidHistory.js';
import { lockedSchedule } from './lockedSchedule.js';
import { providerEvidence } from './providerEvidence.js';
import { verifyCorrectionChain, stageCorrection, type StageCorrection } from './correctionChain.js';
import { activeDispute, decideDispute, type DisputeDecision } from './dispute.js';
import { DisputeOpening } from '@rez-claims/contracts';
import { recordCodingResponse, type CodingCommand } from './codingResponse.js';
import {
  compareReplacementLines,
  originalLineHold,
  compareAmendment,
  verifiedSettlement,
} from './managedEvidence.js';
import type { ScheduleCommand } from '@rez-claims/contracts';
import {
  digest,
  currentPolicy,
  scheduleWorkspace,
  scheduleTransaction,
  type ScheduleHost,
} from './scheduleWorkspace.js';
import {
  ProcessingPolicy,
  scheduleOutcomes,
  codingRoutes,
  submissionTasks,
  type decisionLibrary,
  type EmployeeAudit,
  type ManagedSettings,
} from '@rez-claims/contracts';
import {
  serviceCodingIssue,
  compareAdjustment,
  correctionReview,
  submissionGate,
  replacementGate,
  competingTerms,
  rateReviewTask,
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
  dispute?: Extract<ScheduleCommand, { action: 'RECORD' }>['dispute'];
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
  sourceKey?: import('node:crypto').KeyObject,
) {
  const db = new PrismaClient({ adapter: claimsAdapter(url) });
  const store = {
    workspace(host: ScheduleHost) {
      return scheduleWorkspace(db, store.evaluate, {...host, sourceKey}, library, guide);
    },
    sessions: {
      async record(event: 'STARTED'|'DENIED'|'ISSUED'|'EXPIRED'|'REVOKED'|'LOGOUT'|'STOPPED',
        actor?: EmployeeAudit, team?: string) {
        await db.audit_events.create({data:{
          entity:'employee_access', entity_id:actor?.employeeId ?? crypto.randomUUID(),
          actor:team ?? 'employee gateway', action:'EMPLOYEE_'+event,
          employee_id:actor?.employeeId ?? null,employee_role:actor?.role ?? null,
        }});
      },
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
        review:
          | Review
          | Extract<ScheduleCommand, { action: 'CONFIRM_POSTING' }>
          | StageCorrection
          | DisputeDecision
          | CodingCommand
          | Extract<ScheduleCommand, { action: 'STEP' }>;
      },
      authorized?: () => Promise<boolean>,
    ) {
      const policy = ProcessingPolicy.parse(configuration);
      const bytes = Buffer.from(source);
      const profile = structuredClone(route);
      let submission = sign && structuredClone(sign);
      if (profile.direction !== 'inbound' || profile.usage !== 'T')
        throw Error('TEST_INBOUND_ONLY');
      return scheduleTransaction(
        db, authorized,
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
          const schedule = await lockedSchedule(tx, policy.scheduleVersion, sourceKey);
          let gate = submissionGate(item, plan, policy, schedule);
          // Benefits checks the full interval before Pricing considers the span.
          // Leave other special cases with their original owner and keep the rate gate held.
          const rosterSpan = policy.providerRoster && gate.reason === 'SPECIAL_REVIEW' &&
            ['submission/professional', 'submission/outpatient'].includes(plan.primary.key) &&
            plan.remaining.some(t => t.key === 'submission/span') &&
            plan.remaining.every(t => ['submission/span', 'submission/modifier', 'submission/units'].includes(t.key));
          const primary = rosterSpan ? 'Pricing' :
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
          let followup =
            gate.reason === 'NON_ORIGINAL'
              ? followupRoute(item, policy, history ?? { history: [] })
              : undefined;
          const policyHash = digest(policy);
          const latest = await tx.local_schedule_tasks.findFirst({
            where: { receipt_id: receiptId, ordinal },
            orderBy: { revision: 'desc' },
            include: { review: true },
          });
          if (latest && assignments) {
            const saved = latest.evidence as { group?: string };
            if (saved.group && saved.group !== policy.group) throw Error('STALE_POLICY');
          }
          // A prior policy may be superseded only when both revision and hash
          // change. A partial restore can leave one of them pointing at today.
          if (
            latest &&
            (latest.policy_revision > policy.revision ||
              (latest.policy_revision === policy.revision && latest.policy_hash !== policyHash) ||
              (latest.policy_revision < policy.revision && latest.policy_hash === policyHash) ||
              (latest.evidence as { organization: string }).organization !== policy.organization)
          )
            throw Error('STALE_POLICY');
          // Receipt bytes and ordinal fix the F8 reference. A later configuration
          // cannot point it at another claim. Check all revisions under the receipt
          // lock, including evidence written before the explicit link was stored.
          const candidate = assignment?.unpaidOriginal ?? assignment?.prior;
          const linkedOriginal = followup && candidate && !item.issues.length &&
            item.form === candidate.form && item.prior.length === 1 &&
            item.prior[0] === candidate.payerControl ? candidate.original : undefined;
          // A settled route may contain only a Finance step. Verify the history
          // identity separately before exposing amounts or recording a link.
          const historyLink = history && followup && correctionReview(item, policy, history.history);
          if (assignment && historyLink && 'original' in historyLink &&
              historyLink.original !== linkedOriginal)
            followup = { step: 'VERIFY_ORIGINAL', role: 'reviewer', paymentAllowed: false };
          const unpaidRoute = followup?.step === 'COMPARE_REPLACEMENT' || followup?.step === 'CONFIRM_VOID';
          // History-only workspaces can also return an unpaid route without
          // a managed receipt assignment. Check the same archived claim there.
          if (latest && (linkedOriginal || unpaidRoute)) {
            // A later "unpaid" snapshot cannot erase a prior bank or 835
            // record, even before any offset, authorization or reviewer action.
            const [saved] = await tx.$queryRaw<Array<{ conflict: boolean | null; financial: boolean | null }>>`
              SELECT bool_or(COALESCE(evidence->>'linkedOriginal', evidence#>>'{replacement,original}',
                evidence#>>'{unpaidVoid,original}', evidence#>>'{settlement,original}',
                evidence#>>'{exposure,adjustment,original}') <> ${linkedOriginal ?? null}::text) AS conflict,
                bool_or(jsonb_typeof(evidence->'settlement') = 'object' OR
                  jsonb_typeof(evidence->'exposure') = 'object' OR
                  evidence->>'handoffTeam' = 'finance') AS financial
              FROM local_schedule_tasks
              WHERE receipt_id = ${receiptId}::uuid AND ordinal = ${ordinal}`;
            if (saved?.conflict)
              followup = { step: 'VERIFY_ORIGINAL', role: 'reviewer', paymentAllowed: false };
            else if (saved?.financial && unpaidRoute)
              followup = { step: 'VERIFY_PRIOR_FINANCES', role: 'finance', paymentAllowed: false };
          }
          // currentPolicy holds the employer/group lock through commit. Check
          // both directions even when a restarted worker only has one receipt.
          let pendingLink;
          let reusedOriginal = false;
          if (linkedOriginal && candidate && followup && followup.step !== 'VERIFY_ORIGINAL') {
            const scope = { organization: policy.organization, employer_group: policy.group };
            const control = { form: item.form, payer_control: candidate.payerControl };
            const links = await tx.local_original_links.findMany({
              // Check every revision of this receipt too. A restored link can
              // disagree on both keys and still occupy the original task ID.
              where: { OR: [
                { ...scope, OR: [control, { original: linkedOriginal }] },
                { task: { receipt_id: receiptId, ordinal } },
              ] },
              select: { organization: true, employer_group: true,
                form: true, payer_control: true, original: true,
                task: { select: { receipt_id: true, ordinal: true } } },
            });
            if (links.some(link => link.organization !== scope.organization ||
                link.employer_group !== scope.employer_group ||
                link.original !== linkedOriginal || link.form !== control.form ||
                link.payer_control !== control.payer_control)) {
              followup = { step: 'VERIFY_ORIGINAL', role: 'reviewer', paymentAllowed: false };
            } else if (!links.length) {
              // A partial restore may retain the immutable task without its lookup.
              // Do not let a new receipt claim either side of a prior association.
              const [prior] = await tx.$queryRaw<Array<{ conflict: boolean; reused: boolean }>>`
                WITH history AS (
                  SELECT receipt_id, ordinal, evidence->>'form' AS form,
                    COALESCE(evidence->>'linkedOriginal', evidence#>>'{replacement,original}',
                      evidence#>>'{unpaidVoid,original}', evidence#>>'{settlement,original}',
                      evidence#>>'{exposure,adjustment,original}') AS original,
                    COALESCE(evidence->>'linkedControl', evidence#>>'{replacement,payerControl}',
                      evidence#>>'{unpaidVoid,payerControl}') AS control
                  FROM local_schedule_tasks
                  WHERE evidence->>'organization' = ${policy.organization}
                    AND evidence->>'group' = ${policy.group}
                )
                SELECT bool_or(original IS DISTINCT FROM ${linkedOriginal} OR
                         form IS DISTINCT FROM ${item.form} OR
                         (control IS NOT NULL AND control <> ${candidate.payerControl})) AS conflict,
                       bool_or(receipt_id <> ${receiptId}::uuid OR ordinal <> ${ordinal}) AS reused
                FROM history
                WHERE original = ${linkedOriginal}
                   OR (form = ${item.form} AND control = ${candidate.payerControl})
                HAVING count(*) > 0`;
              if (prior?.conflict)
                followup = { step: 'VERIFY_ORIGINAL', role: 'reviewer', paymentAllowed: false };
              else if (prior?.reused) reusedOriginal = true;
              else pendingLink = { ...scope, ...control, original: linkedOriginal };
            } else {
              reusedOriginal = links.some(({ task }) =>
                task.receipt_id !== receiptId || task.ordinal !== ordinal);
            }
          }
          // Different receipts can refer to the same original. Serialize the
          // original as well as the receipt before checking for a prior offset.
          if (linkedOriginal && assignment && followup?.step !== 'VERIFY_ORIGINAL') {
            const originalKey = digest([policy.organization, policy.group, linkedOriginal]);
            await tx.$executeRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${originalKey}, 4))`;
            const priorAction = await tx.local_schedule_steps.findFirst({
              where: { original_key: originalKey, step: { in: ['VOID_UNPAID', 'REVERSE'] } },
              select: { task: { select: { receipt_id: true, ordinal: true, evidence: true } } },
            });
            if (priorAction) {
              const prior = priorAction.task;
              if (
                prior.receipt_id !== receiptId ||
                prior.ordinal !== ordinal ||
                (prior.evidence as { assignmentHash?: string }).assignmentHash !== digest(assignment)
              )
                followup = { step: 'VERIFY_PRIOR_FINANCES', role: 'finance', paymentAllowed: false };
            }
          }
          // The policy transaction holds the employer/group lock. A later
          // correction for a different submission cannot reuse an authorization.
          if (historyLink && 'original' in historyLink && followup && followup.step !== 'VERIFY_ORIGINAL') {
            const priorApproval = await tx.local_dispute_events.findUnique({
              where: { authorization_key: digest([policy.organization, policy.group, historyLink.original]) },
              select: { task: { select: { receipt_id: true, ordinal: true } } },
            });
            if (priorApproval && (priorApproval.task.receipt_id !== receiptId ||
                priorApproval.task.ordinal !== ordinal))
              followup = { step: 'VERIFY_PRIOR_FINANCES', role: 'finance', paymentAllowed: false };
          }
          // A retry belongs to the same receipt and claim. A second submission
          // needs review even before the first has any financial history.
          if (reusedOriginal && followup && followup.step !== 'VERIFY_PRIOR_FINANCES')
            followup = { step: 'VERIFY_ORIGINAL', role: 'reviewer', paymentAllowed: false };
          // The opening team owns a dispute even when the latest evidence
          // changes claim routing. Expose only the case, never the next team's
          // financial or clinical fields. Re-evaluate atomically on closure.
          let currentDispute = latest && await activeDispute(tx, {
            receipt: receiptId, ordinal, organization: policy.organization,
            group: policy.group, archive: receipt.sha256,
          });
          const retainDispute = async (nextOwner: string) => {
            if (!currentDispute || !latest) return;
            const owner = currentDispute.dispute_events[0]?.event.employee_role;
            if (!owner || owner !== (currentDispute.task.evidence as {owner:string}).owner)
              throw Error('UNVERIFIED_DISPUTE');
            if (nextOwner === owner) return;
            const evidence = {
              owner, organization: policy.organization, group: policy.group,
              archive: receipt.sha256, form: item.form, schedule: policy.scheduleVersion,
              ...(assignment && {assignmentHash: digest(assignment)}),
              followup: 'DISPUTE_HANDOFF', handoffTeam: nextOwner, lines: [],
              gate: { status: 'HELD', reason: 'DISPUTE_HANDOFF', line: null, matches: [], paymentAllowed: false },
            };
            const fingerprint = digest({ receiptId, ordinal, policyHash, evidence, nextOwner,
              request: currentDispute.task_id, historyHash: digest(history ?? null) });
            if (submission) {
              const {employee, review} = submission;
              if (latest.id !== review.taskId || latest.fingerprint !== fingerprint ||
                  review.fingerprint !== fingerprint) throw Error('STALE_REVIEW');
              if (employee.role !== owner || !employee.employeeId || !review.confirmed ||
                  !('action' in review) || !(review.action === 'DISPUTE_DECISION' ||
                    (review.action === 'ADJUSTMENT' && review.decision === 'DECLINE')))
                throw Error('DISPUTE_OPEN');
              await decideDispute(tx, employee, review, currentDispute);
              if (review.decision === 'NO_CHANGE') {
                submission = undefined;
                currentDispute = null;
                return;
              }
            }
            const task = latest.fingerprint === fingerprint ? latest :
              await tx.local_schedule_tasks.create({data: {
                receipt_id: receiptId, ordinal, revision: latest.revision + 1,
                policy_revision: policy.revision, policy_hash: policyHash, fingerprint, evidence,
              }});
            return {taskId: task.id, revision: task.revision, fingerprint, evidence, outcome: null};
          };
          // A provider finding belongs to this archived ordinal and this provisioned
          // policy only. Never carry a confirmation to a different roster revision.
          const roster = policy.providerRoster;
          let providerEvent: string | undefined;
          if (roster && primary === 'Pricing' && item.frequency === '1') {
            const evidence = providerEvidence(
              item, policy, receipt.sha256, assignment && digest(assignment),
            );
            const { matched } = evidence.participation;
            const fingerprint = digest({ receiptId, ordinal, policyHash, evidence });
            const previous = await tx.local_schedule_tasks.findFirst({
              where: { receipt_id: receiptId, ordinal, policy_hash: policyHash, fingerprint },
              orderBy: { revision: 'desc' },
              include: { review: { include: { event: true } } },
            });
            const decision = previous?.review;
            // A restored task can retain the original fingerprint even if its
            // stored evidence or audit history no longer supports the decision.
            if (previous && (
              previous.policy_revision !== policy.revision ||
              !isDeepStrictEqual(previous.evidence, evidence) ||
              (await tx.audit_events.count({ where: { entity: 'schedule_task', entity_id: previous.id } })) !==
                (decision ? 1 : 0) ||
              (decision && (!decision.confirmed || decision.event.actor !== 'benefits' ||
                decision.event.entity !== 'schedule_task' || decision.event.entity_id !== previous.id ||
                decision.event.action !== decision.outcome || decision.event.employee_role !== 'benefits' ||
                !decision.event.employee_id || !['CONFIRM_PROVIDER','REQUEST_EVIDENCE'].includes(decision.outcome)))
            )) throw Error('UNVERIFIED_PROVIDER_REVIEW');
            const awaitingHandoff = decision?.outcome === 'CONFIRM_PROVIDER'
              ? undefined : await retainDispute('benefits');
            if (decision?.outcome === 'CONFIRM_PROVIDER') {
              if (!matched) throw Error('UNVERIFIED_PROVIDER_REVIEW');
              providerEvent = decision.event_id;
            } else if (awaitingHandoff) {
              return awaitingHandoff;
            } else if (!submission) {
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
                        evidence,
                      },
                    });
              return {
                taskId: task.id,
                revision: task.revision,
                fingerprint,
                evidence,
                outcome: task.id === previous?.id ? (decision?.outcome ?? null) : null,
              };
            } else {
              const { employee, review } = submission;
              if (
                !previous ||
                previous.id !== latest?.id ||
                decision ||
                review.taskId !== previous.id ||
                review.fingerprint !== fingerprint
              )
                throw Error('STALE_REVIEW');
              if (
                employee.role !== 'benefits' ||
                !employee.employeeId ||
                !review.confirmed ||
                !('outcome' in review) ||
                review.dispute ||
                !(
                  review.outcome === 'REQUEST_EVIDENCE' ||
                  (matched && review.outcome === 'CONFIRM_PROVIDER')
                )
              )
                throw Error('REVIEW_NOT_ALLOWED');
              const event = await tx.audit_events.create({
                data: {
                  actor: 'benefits',
                  employee_id: employee.employeeId,
                  employee_role: 'benefits',
                  entity: 'schedule_task',
                  entity_id: previous.id,
                  action: review.outcome,
                },
              });
              await tx.local_schedule_reviews.create({
                data: {
                  event_id: event.id,
                  task_id: previous.id,
                  outcome: review.outcome,
                  confirmed: true,
                },
              });
              if (review.outcome === 'REQUEST_EVIDENCE')
                return {
                  taskId: previous.id,
                  revision: previous.revision,
                  fingerprint,
                  evidence,
                  outcome: review.outcome,
                };
              // Queue Pricing atomically. The Benefits signature cannot sign its finding.
              providerEvent = event.id;
              submission = undefined;
            }
          }
          const owner = followup?.role ?? roles[primary];
          if (!owner) throw Error('UNKNOWN_OWNER');
          const handoff = await retainDispute(owner);
          if (handoff) return handoff;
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
          const changes =
            replacement && gate.status === 'REVIEW_REQUIRED'
              ? compareReplacementLines(item, replacement, gate.matches)
              : undefined;
          const originalIssues = changes === null
            ? replacement?.comparison?.lines.flatMap(line => {
                const issue = serviceCodingIssue(line.service, line.modifiers);
                return issue ? [{ control: line.control, issue }] : [];
              })
            : undefined;
          const comparisonHold = replacement && changes === null
            ? originalLineHold(replacement) ?? (originalIssues?.length ? undefined : 'REPLACEMENT_CONTROL')
            : replacement && gate.reason === 'LINE_REVIEW' ? 'REPLACEMENT_LINE' : undefined;
          if (changes === null)
            gate = { ...gate, reason: 'LINE_REVIEW', status: 'HELD', matches: [] };
          const amendment =
            gate.reason === 'RATE_MISSING'
              ? compareAmendment(item, gate.line, policy, assignment?.amendment)
              : null;
          const competing = gate.reason === 'AMBIGUOUS_RATE';
          const affected =
            assignment && owner === 'pricing' && (competing || gate.reason === 'RATE_MISSING')
              ? item.lines.find((l) => l.number === gate.line)
              : undefined;
          const rateEvidence =
            affected && schedule
              ? {
                  ...submittedRateFields(item, affected),
                  schedule: policy.scheduleVersion,
                  from: schedule.effectiveFrom,
                  through: schedule.effectiveThrough,
                  ...(competing
                    ? { candidates: competingTerms(item, gate.line, policy, schedule) }
                    : {}),
                  basis: competing
                    ? 'COMPETING'
                    : !amendment
                      ? 'MISSING'
                      : amendment.matches
                        ? 'APPLICABLE'
                        : 'CONFLICT',
                }
              : undefined;
          const unpaidVoid =
            unpaid &&
            followup?.step === 'CONFIRM_VOID' &&
            'original' in followup &&
            followup.original === unpaid.original &&
            item.form === unpaid.form &&
            item.prior[0] === unpaid.payerControl
              ? {
                  original: unpaid.original,
                  payerControl: unpaid.payerControl,
                  billed: unpaid.billed,
                }
              : undefined;
          const settlement = verifiedSettlement(item, assignment?.prior, followup?.step);
          const decision = rateEvidence
            ? rateReviewTask(library, gate, policy, {
                role: owner,
                current: true,
                pending: false,
                enabled: !!guide,
                amendment: amendment?.digest ?? null,
                inspected: [],
              })
            : undefined;
          const guidance =
            decision?.kind === 'COMPARE' &&
            'sources' in decision &&
            'key' in decision &&
            'question' in decision &&
            amendment &&
            policy.assistance &&
            guide
              ? {
                  version: guide.version,
                  question: decision.question,
                  sources: decision.sources,
                  instruction: decision.key,
                  provider: guide.provider,
                  ...(amendment.matches ? guide.signed : guide.missing),
                }
              : null;
          const financial = owner === 'finance' && history?.settlement;
          const corrected =
            financial &&
            policy.adjustmentReview &&
            item.frequency === '7' &&
            followup?.step !== 'VERIFY_PRIOR_FINANCES'
              ? replacementGate(item, plan, policy, schedule)
              : undefined;
          const adjustment =
            financial && corrected?.status === 'REVIEW_REQUIRED'
              ? compareAdjustment(financial, policy.scheduleVersion, corrected.matches)
              : undefined;
          const candidateRequest = postingCandidate(currentDispute, adjustment, policy, digest(schedule));
          const chain =
            policy.correctionStaging && adjustment && financial
              ? verifyCorrectionChain(item, adjustment, financial.correctionFiles)
              : undefined;
          const evidence = {
            ...(providerEvent && roster ? { providerEvent, confirmedRoster: roster.version } : {}),
            ...(financial && followup?.step !== 'VERIFY_PRIOR_FINANCES' && !settlement
              ? {
                  exposure: {
                    ...(candidateRequest ? { postingCandidate: candidateRequest } : {}),
                    ...(chain ? { chain } : {}),
                    ...(adjustment ? { adjustment } : {}),
                    kind: item.frequency === '7' ? 'Replacement' : 'Void',
                    expected: financial.expected,
                    bank: financial.bank?.state ?? null,
                    bankAmount: financial.bank?.amount ?? null,
                    paid: financial.report.evidence?.paid ?? null,
                    acknowledged: financial.acknowledged,
                  },
                }
              : {}),
            ...(assignment
              ? {
                  ...(rateEvidence ? { rateEvidence } : {}),
                  amendment,
                  guidance,
                  settlement,
                  ...(unpaidVoid ? { unpaidVoid } : {}),
                  ...(replacement
                    ? {
                        replacement: {
                          ...(changes ? { changes } : {}),
                          ...(comparisonHold ? { comparisonHold } : {}),
                          ...(originalIssues?.length ? { originalIssues } : {}),
                          original: replacement.original,
                          payerControl: replacement.payerControl,
                          billed: replacement.billed,
                          reason: gate.reason,
                        },
                      }
                    : {}),
                  assignmentHash: digest(assignment),
                }
              : {}),
            // Keep existing fingerprints stable when the original is already in evidence.
            ...(linkedOriginal && followup?.step !== 'VERIFY_ORIGINAL' &&
              !replacement && !unpaidVoid && !settlement && !adjustment
              ? { linkedOriginal } : {}),
            group: policy.group,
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
          // Older paid tasks stored the payer control only in the link table.
          // Keep signed tasks stable and retain F8 independently on new tasks.
          const previousShape = digest({ receiptId, policyHash, evidence });
          if (linkedOriginal && candidate && followup?.step !== 'VERIFY_ORIGINAL' &&
              !replacement && !unpaidVoid && previousShape !== latest?.fingerprint)
            Object.assign(evidence, { linkedControl: candidate.payerControl });
          let fingerprint = 'linkedControl' in evidence
            ? digest({ receiptId, policyHash, evidence })
            : previousShape;
          // JSONB reorders object keys. Rebuild the prior advisory fields in their
          // original order and use the freshly verified claim facts for every other field.
          if (latest && rateEvidence && latest.fingerprint !== fingerprint) {
            const prior = (latest.evidence as { guidance?: typeof guidance }).guidance;
            const previousGuide = prior
              ? {
                  version: prior.version,
                  question: prior.question,
                  sources: prior.sources,
                  instruction: prior.instruction,
                  provider: prior.provider,
                  ...(prior.citations
                    ? { citations: prior.citations, gaps: prior.gaps, kind: prior.kind }
                    : {}),
                  action: prior.action,
                }
              : null;
            const original = { ...evidence, guidance: previousGuide };
            if (digest({ receiptId, policyHash, evidence: original }) === latest.fingerprint) {
              // Guide changes cannot invalidate a signed human inspection or
              // reopen a completed case. Never accept an obsolete proposal.
              const review = submission?.review;
              if (
                review &&
                'step' in review &&
                (review.step === 'ACCEPT_GUIDANCE' || review.step === 'DECLINE_GUIDANCE')
              )
                throw Error('STALE_REVIEW');
              fingerprint = latest.fingerprint;
              if (!submission)
                return {
                  taskId: latest.id,
                  revision: latest.revision,
                  fingerprint,
                  evidence: { ...evidence, guidance: null },
                  outcome: latest.review?.outcome ?? null,
                };
            }
          }
          // Do not reopen a completed pre-upgrade finding just to add display fields.
          if (
            latest?.review &&
            rateEvidence &&
            !submission &&
            !('rateEvidence' in (latest.evidence as object))
          ) {
            const { rateEvidence: detail, ...legacy } = evidence;
            if (guidance) {
              const { question, sources, instruction, citations, gaps, kind, ...oldGuide } =
                guidance;
              Object.assign(legacy, { guidance: oldGuide });
            }
            if (digest({ receiptId, policyHash, evidence: legacy }) === latest.fingerprint)
              return {
                taskId: latest.id,
                revision: latest.revision,
                fingerprint: latest.fingerprint,
                evidence,
                outcome: latest.review.outcome,
              };
          }
          if (submission) {
            const { employee, review } = submission;
            if (
              !latest ||
              (latest.review && !('requestId' in review)) ||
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
                  review.outcome === 'CONFIRM_PROVIDER' ||
                  (codingRoutes.some((route) => route === review.outcome) &&
                    (!rateEvidence || owner !== 'pricing' || !assignment || replacement)) ||
                  (review.outcome === 'CONFIRM_COMPARISON' && gate.status !== 'REVIEW_REQUIRED')))
            )
              throw Error('REVIEW_NOT_ALLOWED');
            if (assignment && owner === 'pricing' && (await invalidCodingHistory(tx, policy, [{
              submitted: item,
              receipt: receiptId, ordinal, archive: receipt.sha256, assignmentHash: digest(assignment),
            }])).size) throw Error('REVIEW_NOT_ALLOWED');
            if ((unpaidVoid || settlement) && assignment &&
                (await invalidVoidHistory(tx, policy, [assignment])).size)
              throw Error('UNVERIFIED_VOID_HISTORY');
            if ('action' in review && review.action === 'CONFIRM_POSTING') {
              const auth = currentDispute?.dispute_events.at(-1);
              if (owner !== 'finance' || !adjustment || !auth ||
                  candidateRequest !== review.requestId || latest.revision <= auth.task.revision ||
                  currentDispute?.dispute_events.length !== review.sequence ||
                  await tx.local_posting_confirmations.findUnique({where:{authorization_id:auth.event_id}}))
                throw Error('REVIEW_NOT_ALLOWED');
              const event = await tx.audit_events.create({ data: {
                actor: owner, employee_role: owner, employee_id: employee.employeeId,
                entity: 'schedule_task', entity_id: latest.id, action: 'CONFIRM_POSTING',
              }});
              await tx.local_posting_confirmations.create({data:{
                event_id:event.id, authorization_id:auth.event_id, task_id:latest.id,
                scope_key:digest([policy.organization, policy.group, adjustment.posting]),
              }});
              return {taskId: latest.id, revision: latest.revision, fingerprint, evidence, outcome: null};
            }
            if ('action' in review && review.action === 'STAGE_CORRECTION') {
              await stageCorrection(
                tx,
                employee,
                review,
                currentDispute,
                chain,
                adjustment,
                policy,
              );
              return {
                taskId: latest.id,
                revision: latest.revision,
                fingerprint,
                evidence,
                outcome: latest.review?.outcome ?? null,
              };
            }
            if (
              'action' in review &&
              (review.action === 'DISPUTE_DECISION' || review.action === 'ADJUSTMENT')
            ) {
              await decideDispute(
                tx,
                employee,
                review,
                currentDispute,
                adjustment,
                adjustment
                  ? digest([policy.organization, policy.group, adjustment.original])
                  : undefined,
              );
              return {
                taskId: latest.id,
                revision: latest.revision,
                fingerprint,
                evidence,
                outcome: latest.review?.outcome ?? null,
              };
            }
            if (currentDispute) throw Error('DISPUTE_OPEN');
            if ('requestId' in review) {
              if (!assignment || owner !== 'pricing') throw Error('REVIEW_NOT_ALLOWED');
              await recordCodingResponse(tx, employee, review, {
                receipt: receiptId,
                ordinal,
                revision: latest.revision,
                organization: policy.organization,
                group: policy.group,
                archive: receipt.sha256,
                assignmentHash: digest(assignment),
                mapping: {
                  schedule: policy.scheduleVersion,
                  gate: { matches: gate.status === 'REVIEW_REQUIRED' ? gate.matches : [] },
                },
              });
              return {
                taskId: latest.id,
                revision: latest.revision,
                fingerprint,
                evidence,
                outcome: latest.review?.outcome ?? null,
              };
            }
            if (assignment && owner === 'pricing') {
              const outstanding = await tx.local_schedule_reviews.findFirst({
                where: {
                  outcome: { in: [...codingRoutes] },
                  task: {
                    receipt_id: receiptId,
                    ordinal,
                    evidence: { path: ['assignmentHash'], equals: digest(assignment) },
                  },
                  coding_events: { none: { result: 'CLOSED' } },
                },
                select: { task_id: true },
              });
              if (outstanding) throw Error('CODING_REQUEST_OPEN');
            }
            const prior = await tx.local_schedule_steps.findMany({
              where: {
                OR: [
                  { task_id: latest.id },
                  ...((settlement || unpaidVoid) && assignment
                    ? [
                        {
                          step: { in: ['REVERSE', 'STAGE_835', 'VOID_UNPAID'] },
                          task: {
                            receipt_id: receiptId,
                            ordinal,
                            AND: [
                              {
                                evidence: { path: ['assignmentHash'], equals: digest(assignment) },
                              },
                              { evidence: { path: ['organization'], equals: policy.organization } },
                              { evidence: { path: ['group'], equals: policy.group } },
                            ],
                          },
                        },
                      ]
                    : []),
                ],
              },
              include: { event: true },
            });
            const has = (key: string) => prior.some((r) => r.step === key);
            if (has('VOID_UNPAID')) throw Error('REVIEW_NOT_ALLOWED');
            const signed = prior.some(
              (r) => r.step === 'INSPECT' && r.event.employee_id === employee.employeeId,
            );
            if (rateEvidence && 'outcome' in review && !signed) throw Error('INSPECTION_REQUIRED');
            if ('step' in review) {
              const { step } = review;
              const pricing = ['INSPECT', 'ACCEPT_GUIDANCE', 'DECLINE_GUIDANCE'].includes(step);
              if (pricing) {
                if (
                  !rateEvidence ||
                  owner !== 'pricing' ||
                  (step === 'INSPECT'
                    ? signed
                    : !signed ||
                      !guidance ||
                      !policy.assistance ||
                      !amendment ||
                      has('ACCEPT_GUIDANCE') ||
                      has('DECLINE_GUIDANCE'))
                )
                  throw Error('REVIEW_NOT_ALLOWED');
              } else if (step === 'VOID_UNPAID') {
                if (owner !== 'reviewer' || !unpaidVoid) throw Error('REVIEW_NOT_ALLOWED');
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
              const original = (unpaidVoid ?? settlement)?.original;
              if (
                original &&
                (await tx.local_dispute_events.findUnique({
                  where: {
                    authorization_key: digest([policy.organization, policy.group, original]),
                  },
                }))
              )
                throw Error('ADJUSTMENT_ALREADY_AUTHORIZED');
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
                        (unpaidVoid ?? settlement)!.original,
                        ...(step === 'MATCH_SETTLEMENT' ? [latest.id] : []),
                      ]),
                  delta_cents: step === 'REVERSE' ? -BigInt(settlement!.amount) : null,
                  document: step === 'STAGE_835' ? assignment!.prior!.correction!.document : null,
                },
              });
              if (step === 'REVERSE' || step === 'STAGE_835') {
                const reversal = step === 'REVERSE' ? event.id : prior.find(r => r.step === 'REVERSE')?.event_id;
                if (!assignment?.prior || !reversal) throw Error('UNVERIFIED_VOID_HISTORY');
                await reserveVoidControls(tx, policy, assignment.prior, reversal, step === 'STAGE_835');
              }
            } else {
              if (has('REVERSE') || has('STAGE_835')) throw Error('REVIEW_NOT_ALLOWED');
              const opening = review.dispute && DisputeOpening.parse(review.dispute);
              if (
                (review.outcome === 'DISPUTE') !== !!opening ||
                (opening && opening.deadline < new Date().toISOString().slice(0, 10))
              )
                throw Error('REVIEW_NOT_ALLOWED');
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
              if (opening)
                await tx.local_dispute_events.create({
                  data: {
                    event_id: event.id,
                    task_id: latest.id,
                    request_id: latest.id,
                    sequence: 1,
                    decision: 'OPEN',
                    reason: opening.reason,
                    amount: BigInt(opening.amount),
                    deadline: new Date(opening.deadline),
                    reference: opening.reference,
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
          if (pendingLink)
            await tx.local_original_links.create({ data: { task_id: task.id, ...pendingLink } });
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
      );
    },
  };
  return store;
}
