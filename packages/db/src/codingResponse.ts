import {
  ScheduleCommand,
  rejectedMapping,
  type MappingEvidence,
  type EmployeeAudit,
} from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

export type CodingCommand = Extract<ScheduleCommand, { action: 'CODING_REPLY' | 'CLOSE_REQUEST' }>;

// The caller holds the receipt and policy locks and has recomputed the current
// fingerprint from the archive. Only the original request determines the line.
export async function recordCodingResponse(
  tx: Prisma.TransactionClient,
  actor: EmployeeAudit,
  input: CodingCommand,
  current: {
    receipt: string;
    ordinal: number;
    revision: number;
    organization: string;
    group: string;
    archive: string;
    assignmentHash: string;
    mapping: MappingEvidence;
  },
) {
  const command = ScheduleCommand.parse(input);
  if (
    (command.action !== 'CODING_REPLY' && command.action !== 'CLOSE_REQUEST') ||
    actor.role !== 'pricing' ||
    !actor.employeeId
  )
    throw Error('REVIEW_NOT_ALLOWED');
  const request = await tx.local_schedule_reviews.findUniqueOrThrow({
    where: { task_id: command.requestId },
    include: {
      event: true,
      task: true,
      coding_events: {
        orderBy: { sequence: 'asc' },
        include: { task: { select: { evidence: true } } },
      },
    },
  });
  const original = request.task;
  const proof = original.evidence as {
    organization: string;
    group: string;
    owner: string;
    archive: string;
    assignmentHash: string;
    rateEvidence?: { line: string };
  };
  const line = proof.rateEvidence?.line;
  const source = request.outcome === 'SOURCE_CODING';
  const history = request.coding_events;
  const last = history.at(-1);
  if (
    !line ||
    (!source && request.outcome !== 'INTERNAL_MAPPING') ||
    original.receipt_id !== current.receipt ||
    original.ordinal !== current.ordinal ||
    original.revision > current.revision ||
    proof.organization !== current.organization ||
    proof.group !== current.group ||
    proof.owner !== 'pricing' ||
    proof.archive !== current.archive ||
    proof.assignmentHash !== current.assignmentHash ||
    history.length !== command.sequence ||
    last?.result === 'CLOSED'
  )
    throw Error('STALE_REVIEW');
  const result = command.action === 'CLOSE_REQUEST' ? 'CLOSED' : command.result;
  const expected = source ? 'CODE_CONFIRMED' : 'MAPPING_CONFIRMED';
  const mapped =
    current.revision > original.revision &&
    current.mapping.gate.matches.filter((m) => m.line === line).length === 1 &&
    !rejectedMapping(
      line,
      current.mapping,
      history.filter((e) => e.result === 'CORRECTION_REQUIRED').map((e) => e.task.evidence),
    );
  if (command.action === 'CLOSE_REQUEST') {
    if (last?.result !== expected || (!source && (!mapped || last.task_id !== command.taskId)))
      throw Error('REVIEW_NOT_ALLOWED');
  } else {
    const earliest = last?.received ?? request.event.at;
    if (
      command.received < earliest.toISOString().slice(0, 10) ||
      command.received > new Date().toISOString().slice(0, 10) ||
      history.some((e) => e.reference === command.reference) ||
      (result === 'CODE_CONFIRMED' && !source) ||
      (result === 'MAPPING_CONFIRMED' && (source || !mapped))
    )
      throw Error('REVIEW_NOT_ALLOWED');
  }
  const audit = await tx.audit_events.create({
    data: {
      actor: actor.role,
      employee_id: actor.employeeId,
      employee_role: actor.role,
      entity: 'schedule_task',
      entity_id: command.taskId,
      action: 'CODING_' + result,
    },
  });
  await tx.local_coding_events.create({
    data: {
      event_id: audit.id,
      request_id: original.id,
      task_id: command.taskId,
      sequence: history.length + 1,
      result,
      reference: command.action === 'CODING_REPLY' ? command.reference : null,
      received: command.action === 'CODING_REPLY' ? new Date(command.received) : null,
    },
  });
}
