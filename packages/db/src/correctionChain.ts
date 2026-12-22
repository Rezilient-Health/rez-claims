import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  CorrectionChain,
  CorrectionFiles,
  type Adjustment,
  type ScheduleCommand,
  type EmployeeAudit,
  type ProcessingPolicy,
} from '@rez-claims/contracts';
import type { Submission } from '@rez-claims/x12';
import { testCorrectionEnvelope } from './testCorrectionEnvelope.js';
import type { activeDispute } from './dispute.js';
import type { Prisma } from './generated/prisma/client.js';

export type StageCorrection = Extract<ScheduleCommand, { action: 'STAGE_CORRECTION' }>;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const decimal = (n: number) =>
  (n < 0 ? '-' : '') +
  Math.floor(Math.abs(n) / 100) +
  '.' +
  String(Math.abs(n) % 100).padStart(2, '0');

// Correcting only the remittance reports the verified settlement. A pricing
// difference needs a separate decision before it can affect the reported total.
export function subsequentAmount(a: Adjustment) {
  if (a.kind === 'CORRECT_835') return a.paid;
  if (a.kind === 'SUPPLEMENT' || a.kind === 'RECOVERY') return a.expected;
  return undefined;
}

// Fixed, non-payment test profile only. No inference about partner conventions.
export function verifyCorrectionChain(item: Submission, a: Adjustment, input: unknown) {
  const files = CorrectionFiles.safeParse(input).data;
  const amount = subsequentAmount(a);
  if (
    !files ||
    item.frequency !== '7' ||
    item.issues.length ||
    item.prior.length !== 1 ||
    !item.prior[0] ||
    amount === undefined ||
    a.remitted > files.billed ||
    item.reference === files.submittedReference
  )
    return;
  const traces = new Set<string>(),
    controls = new Set<string>();
  function read(
    file: CorrectionFiles['original'],
    ref: string,
    billed: number,
    paid: number,
    reverse = false,
  ) {
    if (hash(file.document) !== file.approvedDigest) throw Error('UNVERIFIED_DOCUMENT');
    const s = testCorrectionEnvelope(file.document);
    const control = s[0]?.[13],
      trace = s[4]?.[2];
    if (
      !control ||
      !trace ||
      controls.has(control) ||
      traces.has(trace) ||
      s[4]?.join('*') !== 'TRN*1*' + trace ||
      s[5]?.join('*') !== 'N1*PE*SAMPLE PROVIDER*XX*' + files!.provider ||
      s[6]?.join('*') !==
        [
          'CLP',
          ref,
          reverse ? '22' : '1',
          decimal(billed),
          decimal(paid),
          '0',
          '',
          item.prior[0],
        ].join('*')
    )
      throw Error('UNMATCHED_DOCUMENT');
    controls.add(control);
    traces.add(trace);
    return { document: file.document, trace, control, reference: ref, amount: paid };
  }
  try {
    const original = read(files.original, files.submittedReference, files.billed, a.remitted);
    if (original.trace !== a.trace) return;
    const reversal = read(
      files.reversal,
      files.submittedReference,
      -files.billed,
      -a.remitted,
      true,
    );
    const subsequent = read(
      files.subsequent,
      item.reference,
      item.cents,
      amount,
    );
    if (subsequent.amount > item.cents) return;
    return CorrectionChain.parse({ original, reversal, subsequent });
  } catch {
    return;
  }
}

export async function stageCorrection(
  tx: Prisma.TransactionClient,
  actor: EmployeeAudit,
  cmd: StageCorrection,
  current: Awaited<ReturnType<typeof activeDispute>>,
  chain: CorrectionChain | undefined,
  a: Adjustment | undefined,
  p: ProcessingPolicy,
) {
  const auth = current?.dispute_events.at(-1);
  if (
    !cmd.confirmed ||
    !actor.employeeId ||
    actor.role !== 'finance' ||
    !chain ||
    !a ||
    !p.correctionStaging ||
    current?.task_id !== cmd.requestId ||
    current.dispute_events.length !== cmd.sequence ||
    auth?.decision !== 'AUTHORIZE' ||
    auth.task_id !== cmd.taskId ||
    !auth.authorization_key ||
    !isDeepStrictEqual(auth.adjustment, a)
  )
    throw Error('REVIEW_NOT_ALLOWED');
  const recorded = await tx.audit_events.create({
    data: {
      actor: actor.role,
      employee_role: actor.role,
      employee_id: actor.employeeId,
      entity: 'schedule_task',
      entity_id: cmd.taskId,
      action: 'STAGE_CORRECTION',
    },
  });
  await tx.local_correction_chains.create({
    data: { event_id: recorded.id, authorization_id: auth.event_id, chain },
  });
  await tx.local_correction_controls.createMany({
    data: Object.values(chain).flatMap((link) =>
      ['trace', 'control'].map((key) => ({
        event_id: recorded.id,
        scope_key: hash(
          JSON.stringify([p.organization, p.group, key, link[key as 'trace' | 'control']]),
        ),
      })),
    ),
  });
}
