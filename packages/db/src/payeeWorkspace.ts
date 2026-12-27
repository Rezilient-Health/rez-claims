import { lockedSchedule } from './lockedSchedule.js';
import { isDeepStrictEqual } from 'node:util';
import { providerEvidence } from './providerEvidence.js';
import { enrollmentEvidence } from './employerEvidence.js';
import { createHash } from 'node:crypto';
import {
  submissionTasks,
  type decisionLibrary,
  PayeeReviews,
  PayeeReviewCommand,
  VerifiedEmployee,
  type FinanceHost,
  type ProcessingPolicy,
} from '@rez-claims/contracts';
import {
  submissionGate,
  compareEnrollment,
  reviewPayee,
  verifyEmployerRoute,
} from '@rez-claims/domain';
import { indexClaimArchive, inspectTestSubmissions } from '@rez-claims/x12';
import type { PrismaClient } from './generated/prisma/client.js';
import { controlScope } from './controlExamples.js';
import { reviewEnrollment } from './enrollmentHistory.js';
import { currentPolicy, digest, type ScheduleHost } from './scheduleWorkspace.js';

// This preflight is not an approval queue. Only a confirmed original pricing
// comparison can open it. Never infer employer, scope or destination from an 837.
export function payeeWorkspace(
  db: PrismaClient,
  host: ScheduleHost,
  profiles: ProcessingPolicy[],
  config: FinanceHost,
  library: ReturnType<typeof decisionLibrary>,
) {
  const scope = profiles[0]!;
  const keys = config.assignments
    .slice()
    .sort((a, b) => a.receipt.localeCompare(b.receipt) || a.ordinal - b.ordinal);
  for (const a of keys) {
    if (
      a.scope.group !== scope.group ||
      a.scope.organization !== scope.organization ||
      !host.assignments?.has(a.receipt + '/' + a.ordinal)
    )
      throw Error('UNKNOWN_FINANCE_ASSIGNMENT');
  }
  return async (
    viewer: VerifiedEmployee,
    authorized: () => Promise<boolean>,
    input?: PayeeReviewCommand,
  ) => {
    const employee = VerifiedEmployee.parse(viewer);
    if (employee.role !== 'finance' || employee.expiresAt <= Date.now())
      throw Error('FINANCE_REQUIRED');
    const request = input === undefined ? undefined : PayeeReviewCommand.parse(input);
    const rows = [];
    for (const binding of keys) {
      const row = await db.$transaction(async (tx) => {
        const { receipt: receipt_id, ordinal } = binding;
        await tx.$executeRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${receipt_id}, 3))`;
        const active = await currentPolicy(tx, scope);
        if (!active) return;
        const policy = profiles.find(
          (p) => p.revision === active.revision && digest(p) === active.policy_hash,
        );
        if (!policy) throw Error('STALE_POLICY');
        const task = await tx.local_schedule_tasks.findFirst({
          where: { receipt_id, ordinal },
          orderBy: { revision: 'desc' },
          include: {
            review: { include: { event: true } },
            receipt: { include: { test_control: true } },
          },
        });
        if (
          !task ||
          (request && request.task !== task.id) ||
          task.policy_hash !== active.policy_hash
        )
          return;
        const review = task.review;
        if (!review?.confirmed || review.outcome !== 'CONFIRM_COMPARISON') return;
        const data = task.evidence as {
          schedule: string;
          scheduleHash: string;
          group: string;
          organization: string;
          lines: unknown;
          owner: string;
          assignmentHash: string;
          archive: string;
          gate: { reason: string; status: string };
          confirmedRoster?: string;
          providerEvent?: string;
          form: string;
        };
        const receipt = task.receipt,
          control = receipt.test_control;
        const assigned = host.assignments!.get(receipt_id + '/' + ordinal)!;
        if (
          data.owner !== 'pricing' ||
          data.gate.reason !== 'VERIFY_SCHEDULE' ||
          data.gate.status !== 'REVIEW_REQUIRED' ||
          data.assignmentHash !== digest(assigned)
        )
          return;
        if (
          receipt.duplicate_of ||
          !control ||
          control.conflict_with ||
          control.sha256 !== receipt.sha256 ||
          assigned.sha256 !== receipt.sha256 ||
          data.archive !== receipt.sha256 ||
          receipt.archive_ref !== receipt.sha256 + '.bin'
        )
          throw Error('STALE_RECEIPT');
        const bytes = await host.readVerifiedArchive(receipt.sha256);
        if (!bytes || createHash('sha256').update(bytes).digest('hex') !== receipt.sha256)
          throw Error('INVALID_ARCHIVE');
        const index = indexClaimArchive(
          bytes,
          { size: Number(receipt.size), sha256: receipt.sha256 },
          host.route,
        );
        if (controlScope(host.route, index.interchange) !== control.scope_hash)
          throw Error('CONTROL_MISMATCH');
        const item = inspectTestSubmissions(bytes)[ordinal - 1];
        if (!item || item.ordinal !== ordinal || item.frequency !== '1' || item.form !== data.form)
          return;
        const { directory } = config;
        const dates = item.lines
          .flatMap((l) => l.dates)
          .sort()
          .map((d) => d.replace(/^(....)(..)(..)$/, '$1-$2-$3'));
        const date = new Date().toISOString().slice(0, 10);
        const fingerprint = digest([task.fingerprint, review.event_id, binding, directory, date]);
        const base = {
          fingerprint,
          scope: binding.scope,
          task: task.id,
          form: item.form,
          ordinal,
          enrollmentAsOf: date,
          from: dates[0] ?? null,
          through: dates.at(-1) ?? null,
          paymentAllowed: false,
        };
        const uniqueSignoff = async (id: string) =>
          (await tx.audit_events.count({ where: { entity: 'schedule_task', entity_id: id } })) === 1;
        if (
          task.policy_revision !== policy.revision ||
          review.event.actor !== 'pricing' ||
          review.event.employee_role !== 'pricing' ||
          !review.event.employee_id ||
          review.event.entity !== 'schedule_task' ||
          review.event.entity_id !== task.id ||
          review.event.action !== review.outcome ||
          !(await uniqueSignoff(task.id))
        ) {
          if (request) throw Error('UNVERIFIED_PRICING_REVIEW');
          return { ...base, reason: 'Verify Pricing review', base: 0 };
        }
        if (policy.providerRoster) {
          const evidence = providerEvidence(item, policy, receipt.sha256, digest(assigned));
          const approval =
            data.providerEvent &&
            (await tx.local_schedule_reviews.findUnique({
              where: { event_id: data.providerEvent! },
              include: { task: true, event: true },
            }));
          if (
            !approval ||
            !approval.confirmed ||
            !evidence.participation.matched ||
            !isDeepStrictEqual(approval.task.evidence, evidence) ||
            approval.task.fingerprint !==
              digest({
                receiptId: receipt_id,
                ordinal,
                policyHash: task.policy_hash,
                evidence,
              }) ||
            approval.event.actor !== 'benefits' ||
            approval.outcome !== 'CONFIRM_PROVIDER' ||
            approval.task.receipt_id !== receipt_id ||
            approval.task.ordinal !== ordinal ||
            approval.task.policy_revision !== policy.revision ||
            approval.task.policy_hash !== task.policy_hash ||
            approval.task.revision >= task.revision ||
            approval.event.entity !== 'schedule_task' ||
            approval.event.entity_id !== approval.task_id ||
            approval.event.action !== approval.outcome ||
            !approval.event.employee_id ||
            approval.event.employee_role !== 'benefits' ||
            !(await uniqueSignoff(approval.task_id)) ||
            data.confirmedRoster !== policy.providerRoster.version
          ) {
            if (request) throw Error('UNVERIFIED_PROVIDER_REVIEW');
            return { ...base, reason: 'Verify Benefits review', base: 0 };
          }
        }
        const schedule = await lockedSchedule(tx, policy.scheduleVersion, host.sourceKey);
        const gate = submissionGate(item, submissionTasks(item, library), policy, schedule);
        const lines = item.lines.map((l) => ({
          line: l.number,
          billedCents: l.cents,
          units: l.units,
          dates: l.dates,
        }));
        const stalePricing =
          gate.status !== 'REVIEW_REQUIRED' ||
          data.schedule !== policy.scheduleVersion ||
          data.scheduleHash !== digest(schedule) ||
          data.organization !== policy.organization ||
          data.group !== policy.group ||
          !isDeepStrictEqual(data.lines, lines) ||
          !isDeepStrictEqual(data.gate, gate);
        // Finance may still withdraw an independently verified enrollment.
        if (stalePricing && request && request.command.step !== 'revoke')
          throw Error('STALE_PRICING');
        const result = reviewPayee(item, binding.scope, directory);
        if (!('mapping' in result)) {
          if (request) throw Error('MAPPING_REQUIRED');
          return {
            ...base,
            reason: stalePricing ? 'Recheck signed schedule' : result.reason,
            ...(!stalePricing && 'mappingCheck' in result && { mappingCheck: result.mappingCheck }),
            base: 0,
          };
        }
        const row = directory.rows.find((r) => r.mapping === result.mapping)!;
        let state;
        try {
          state = await reviewEnrollment(
            tx,
            { employee, scope: directory.scope, row },
            authorized,
            request?.command,
            { task: task.id, fingerprint, ...(request && { expected: request.fingerprint }) },
          );
        } catch (error) {
          if (request || !(error instanceof Error) ||
              !['INVALID_ENROLLMENT_HISTORY', 'INVALID_DIRECTORY_HISTORY'].includes(error.message))
            throw error;
          return { ...base, reason: 'Verify enrollment history', base: 0 };
        }
        const record = state.current;
        const comparison = compareEnrollment(
          item,
          binding.scope,
          directory,
          { date, revision: record?.revision ?? '' },
          record,
        );
        // Enrollment remains independently revocable even if Admin must repair the route.
        const route = binding.route;
        let fundingRoute;
        if (
          !stalePricing &&
          comparison.reason === 'Review funding group' &&
          route &&
          route.receipt === receipt_id &&
          route.ordinal === ordinal &&
          route.organization === binding.scope.organization &&
          route.group === binding.scope.group &&
          route.location === binding.scope.location &&
          route.contract === binding.scope.contract &&
          route.plan === binding.scope.plan &&
          route.network === policy.providerRoster?.version &&
          route.schedule === policy.scheduleVersion
        ) {
          const history = await enrollmentEvidence(tx);
          if (
            history &&
            !verifyEmployerRoute(
              history.map((e) => e.change),
              route,
              item,
            )
          ) {
            const { system, schedule, network, funding, revision } = route;
            fundingRoute = { system, schedule, network, funding, revision };
          }
        }
        return {
          ...base,
          fingerprint: state.reviewFingerprint,
          ...(fundingRoute && { fundingRoute }),
          mapping: row.mapping,
          payee: row.payee,
          reason: stalePricing ? 'Recheck signed schedule' : comparison.reason,
          base: state.history.length,
          ...(record && {
            enrollment: {
              revision: record.revision,
              status: record.status,
              start: record.start,
              end: record.end,
              mine: record.preparedBy.toLowerCase() === employee.employeeId.toLowerCase(),
              reference: state.reference,
              decisions: state.decisions,
            },
          }),
        };
      });
      if (row) {
        rows.push(row);
        if (request) break;
      }
    }
    if (request && !rows.length) throw Error('STALE_REVIEW');
    return PayeeReviews.parse(rows);
  };
}
