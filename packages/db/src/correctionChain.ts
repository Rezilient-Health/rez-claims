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
import { inspectEnvelope, type Submission } from '@rez-claims/x12';
import type { activeDispute } from './dispute.js';
import type { Prisma } from './generated/prisma/client.js';

export type StageCorrection = Extract<ScheduleCommand, { action: 'STAGE_CORRECTION' }>;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const decimal = (n: number) =>
  (n < 0 ? '-' : '') +
  Math.floor(Math.abs(n) / 100) +
  '.' +
  String(Math.abs(n) % 100).padStart(2, '0');

// Fixed, non-payment test profile only. No inference about partner conventions.
export function verifyCorrectionChain(item: Submission, a: Adjustment, input: unknown) {
  const files = CorrectionFiles.safeParse(input).data;
  if (
    !files ||
    item.frequency !== '7' ||
    item.issues.length ||
    item.prior.length !== 1 ||
    !item.prior[0] ||
    !['SUPPLEMENT', 'RECOVERY', 'CORRECT_835'].includes(a.kind) ||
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
    const { segments: s } = inspectEnvelope(Buffer.from(file.document), {
      usage: 'T',
      versions: ['005010X221A1'],
    });
    const control = s[0]?.[13],
      trace = s[4]?.[2];
    if (
      !control ||
      !trace ||
      controls.has(control) ||
      traces.has(trace) ||
      s.map((r) => r[0]).join('/') !== 'ISA/GS/ST/BPR/TRN/N1/CLP/SE/GE/IEA' ||
      s[0]?.[6]?.trim() !== 'SYN-REZ' ||
      s[0]?.[8]?.trim() !== 'SYN-PARTNER' ||
      s[0]?.[1] !== '00' ||
      s[0]?.[2]?.trim() ||
      s[0]?.[3] !== '00' ||
      s[0]?.[4]?.trim() ||
      s[1]?.[1] !== 'HP' ||
      s[1]?.[2] !== 'SYN-CLAIMS' ||
      s[1]?.[3] !== 'SYN-INBOX' ||
      s[2]?.[1] !== '835' ||
      s[3]?.join('*') !== 'BPR*I*0*C*NON' ||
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
      a.kind === 'CORRECT_835' ? a.paid : a.expected,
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
