import { verifyCorrectionChain, stageCorrection, type StageCorrection } from './correctionChain.js';
import { activeDispute, decideDispute, type DisputeDecision } from './dispute.js';
import { DisputeOpening } from '@rez-claims/contracts';
import { recordCodingResponse, type CodingCommand } from './codingResponse.js';
import {
  compareReplacementLines,
  compareAmendment,
  verifiedSettlement,
} from './managedEvidence.js';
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
  codingRoutes,
  submissionTasks,
  type decisionLibrary,
  type EmployeeAudit,
  type ManagedSettings,
} from '@rez-claims/contracts';
import {
  providerParticipation,
  compareAdjustment,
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
) {
  const db = new PrismaClient({ adapter: claimsAdapter(url) });
  const store = {
    workspace(host: ScheduleHost) {
      return scheduleWorkspace(db, store.evaluate, host, library, guide);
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
        review:
          | Review
          | StageCorrection
          | DisputeDecision
          | CodingCommand
          | Extract<ScheduleCommand, { action: 'STEP' }>;
      },
    ) {
      const policy = ProcessingPolicy.parse(configuration);
      const bytes = Buffer.from(source);
      const profile = structuredClone(route);
      let submission = sign && structuredClone(sign);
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
          if (
            latest &&
            (latest.policy_revision > policy.revision ||
              (latest.policy_revision === policy.revision && latest.policy_hash !== policyHash) ||
              (latest.evidence as { organization: string }).organization !== policy.organization)
          )
            throw Error('STALE_POLICY');
          // A provider finding belongs to this archived ordinal and this provisioned
          // policy only. Never carry a confirmation to a different roster revision.
          const roster = policy.providerRoster;
          let providerEvent: string | undefined;
          if (roster && primary === 'Pricing' && item.frequency === '1') {
            const comparison = providerParticipation(item, policy.organization, roster);
            if (!('findings' in comparison) || !comparison.findings.length)
              throw Error('UNVERIFIED_PROVIDER_SOURCE');
            const matched = comparison.findings.every((f) => f.result === 'Matched');
            const evidence = {
              owner: 'benefits',
              organization: policy.organization,
              group: policy.group,
              archive: receipt.sha256,
              form: item.form,
              ...(assignment && { assignmentHash: digest(assignment) }),
              participation: {
                version: roster.version,
                through: roster.verifiedThrough,
                matched,
                findings: comparison.findings,
              },
              lines: item.lines.map((l) => ({
                line: l.number,
                billedCents: l.cents,
                units: l.units,
                dates: l.dates,
              })),
              gate: {
                reason: 'PROVIDER_REVIEW',
                status: 'HELD',
                paymentAllowed: false,
                line: null,
                matches: [],
              },
            };
            const fingerprint = digest({ receiptId, ordinal, policyHash, evidence });
            const previous = await tx.local_schedule_tasks.findFirst({
              where: { receipt_id: receiptId, ordinal, policy_hash: policyHash, fingerprint },
              orderBy: { revision: 'desc' },
              include: { review: { include: { event: true } } },
            });
            const decision = previous?.review;
            if (decision?.outcome === 'CONFIRM_PROVIDER') {
              const event = decision.event;
              if (
                !matched ||
                !decision.confirmed ||
                event.entity !== 'schedule_task' ||
                event.entity_id !== previous?.id ||
                event.action !== decision.outcome ||
                event.employee_role !== 'benefits' ||
                !event.employee_id
              )
                throw Error('UNVERIFIED_PROVIDER_REVIEW');
              providerEvent = decision.event_id;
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
                  line: affected.number,
                  service: affected.code,
                  modifiers: affected.modifiers,
                  date: affected.dates[0]!.replace(/^(....)(..)(..)$/, '$1-$2-$3'),
                  location: item.form === '837P' ? affected.pos : item.facility,
                  setting: item.form === '837P' ? 'PROFESSIONAL' : 'OUTPATIENT',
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
          const chain =
            policy.correctionStaging && adjustment && financial
              ? verifyCorrectionChain(item, adjustment, financial.correctionFiles)
              : undefined;
          const evidence = {
            ...(providerEvent && roster ? { providerEvent, confirmedRoster: roster.version } : {}),
            ...(financial && followup?.step !== 'VERIFY_PRIOR_FINANCES' && !settlement
              ? {
                  exposure: {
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
          let fingerprint = digest({ receiptId, policyHash, evidence });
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
            const currentDispute = await activeDispute(tx, {
              receipt: receiptId,
              ordinal,
              organization: policy.organization,
              group: policy.group,
              archive: receipt.sha256,
              owner,
            });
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
