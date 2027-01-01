import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  Adjustment,
  CorrectionChain,
  type EmployeeAudit,
  type ProcessingPolicy,
} from '@rez-claims/contracts';
import { subsequentAmount } from './correctionChain.js';
import type { Prisma } from './generated/prisma/client.js';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
function cell(x: string | number) {
  if (typeof x === 'number' && Number.isSafeInteger(x)) return String(x);
  if (typeof x !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(x))
    throw Error('INVALID_AUDIT_FIELD');
  return x;
}

export const correctionEvidence = {
  task: { include: { receipt: { select: { sha256: true } } } },
  dispute_events: {
    orderBy: { sequence: 'asc' },
    include: {
      task: true,
      event: true,
      posting_confirmation: { include: { event: true, task: true } },
      correction_chain: { include: { event: true, controls: true } },
    },
  },
} as const;
type Review = Prisma.local_schedule_reviewsGetPayload<{ include: typeof correctionEvidence }>;

// The dispute sequence orders events that share a millisecond. Do not
// reorder a restored history to conceal a backwards clock or repeated event.
export function checkCorrectionOrder(events: readonly { id: string; at: Date }[]) {
  let previous = -Infinity;
  const seen = new Set<string>();
  for (const { id, at } of events) {
    const time = at.getTime();
    if (!Number.isFinite(time) || time < previous || seen.has(id)) throw Error('INVALID_SEQUENCE');
    previous = time;
    seen.add(id);
  }
}

// Shared by the inbox, reprocessing and audit export. Verification never
// writes an export event or grants permission to read a financial report.
export function verifyCorrection(
  review: Review,
  policy: Pick<ProcessingPolicy, 'organization' | 'group'>,
  policies: readonly { revision: number; policy_hash: string }[],
) {
  const requestId = review.task_id;
  const events = review.dispute_events;
  const first = events[0],
    auth = events.at(-1),
    proposed = events.at(-2);
  const staged = auth?.correction_chain;
  const proof = auth?.posting_confirmation;
  if (
    !review.confirmed ||
    events.slice(0, -1).some(e => e.correction_chain || e.posting_confirmation) ||
    !['OPEN,PROPOSE,AUTHORIZE', 'OPEN,ESCALATE,PROPOSE,AUTHORIZE', 'OPEN,APPEAL,PROPOSE,AUTHORIZE'].includes(
      events.map((e) => e.decision).join(','),
    ) ||
    events.some(
      (e) =>
        ['ESCALATE', 'APPEAL'].includes(e.decision) &&
        events.some(
          (later) => later.sequence > e.sequence && later.event.employee_id === e.event.employee_id,
        ),
    ) ||
    review.outcome !== 'DISPUTE' ||
    !first?.reason ||
    first.event_id !== review.event_id ||
    first.decision !== 'OPEN' ||
    first.task_id !== requestId ||
    !!proof === !!staged ||
    !auth ||
    !auth.authorization_key ||
    auth.decision !== 'AUTHORIZE' ||
    proposed?.decision !== 'PROPOSE' ||
    proposed.task_id !== auth.task_id ||
    proposed.event.employee_id === auth.event.employee_id ||
    !isDeepStrictEqual(proposed.adjustment, auth.adjustment)
  )
    throw Error('INVALID_HISTORY');
  const { receipt_id, ordinal, receipt } = review.task;
  if (
    events.some(
      ({ task }) =>
        !policies.some(
          (p) => p.revision === task.policy_revision && p.policy_hash === task.policy_hash,
        ),
    )
  )
    throw Error('INVALID_POLICY_HISTORY');
  const adjustment = Adjustment.parse(auth.adjustment);
  const { entries, expected, paid, remitted, posted, kind } = adjustment;
  const corrected = kind === 'CORRECT_835';
  if (
    new Set(entries.map((e) => e.line)).size !== entries.length ||
    entries.reduce((sum, e) => sum + e.allowedCents, 0) !== expected ||
    (proof
      ? kind !== 'CORRECT_POSTING' ||
        paid !== remitted ||
        posted === paid ||
        Math.abs(posted - paid) !== adjustment.amount
      : corrected
        ? paid === remitted || Math.abs(paid - remitted) !== adjustment.amount
        : paid !== remitted ||
          posted !== remitted ||
          paid === expected ||
          kind !== (paid < expected ? 'SUPPLEMENT' : 'RECOVERY') ||
          Math.abs(expected - paid) !== adjustment.amount)
  )
    throw Error('INVALID_COMPARISON');
  const saved = auth.task.evidence as {
    scheduleHash?: string;
    exposure?: { chain?: unknown; adjustment?: unknown };
  };
  if (
    !isDeepStrictEqual(adjustment, saved.exposure?.adjustment) ||
    first.amount !== BigInt(adjustment.amount) ||
    auth.authorization_key !==
      hash(JSON.stringify([policy.organization, policy.group, adjustment.original]))
  )
    throw Error('INVALID_HISTORY');
  const chain = staged && CorrectionChain.parse(staged.chain);
  if (chain && staged) {
    if (
      !isDeepStrictEqual(chain, saved.exposure?.chain) ||
      chain.original.trace !== adjustment.trace ||
      chain.original.reference !== chain.reversal.reference ||
      chain.original.amount !== adjustment.remitted ||
      chain.reversal.amount !== -chain.original.amount ||
      chain.subsequent.amount !== subsequentAmount(adjustment)
    )
      throw Error('INVALID_HISTORY');
    const keys = Object.values(chain).flatMap((link) =>
      (['trace', 'control'] as const).map((k) =>
        hash(JSON.stringify([policy.organization, policy.group, k, link[k]])),
      ),
    );
    if (
      keys.length !== new Set(keys).size ||
      !isDeepStrictEqual(keys.sort(), staged.controls.map((c) => c.scope_key).sort())
    )
      throw Error('INVALID_CONTROLS');
  }
  if (proof) {
    const data = proof.task.evidence as {
      scheduleHash?: string;
      exposure?: { postingCandidate?: string; adjustment?: unknown };
    };
    const fresh = Adjustment.parse(data.exposure?.adjustment);
    if (
      !saved.scheduleHash ||
      saved.scheduleHash !== data.scheduleHash ||
      proof.task.policy_hash !== auth.task.policy_hash ||
      proof.task.policy_revision !== auth.task.policy_revision ||
      proof.task.revision <= auth.task.revision ||
      data.exposure?.postingCandidate !== requestId ||
      fresh.posting === adjustment.posting ||
      fresh.posted !== paid ||
      proof.scope_key !==
        hash(JSON.stringify([policy.organization, policy.group, fresh.posting])) ||
      !isDeepStrictEqual(fresh, {
        ...adjustment,
        posting: fresh.posting,
        posted: paid,
        amount: Math.abs(expected - paid),
        kind: expected === paid ? 'BALANCED' : expected > paid ? 'SUPPLEMENT' : 'RECOVERY',
      })
    )
      throw Error('INVALID_HISTORY');
  }
  function verifySigner(
    task: (typeof events)[number]['task'],
    event: (typeof events)[number]['event'],
    action: string,
  ) {
    const data = task.evidence as Partial<Record<'archive' | 'group' | 'organization' | 'owner', string>>;
    if (
      task.receipt_id !== receipt_id ||
      task.ordinal !== ordinal ||
      data.archive !== receipt.sha256 ||
      data.group !== policy.group ||
      data.organization !== policy.organization ||
      data.owner !== 'finance' ||
      event.entity !== 'schedule_task' ||
      event.entity_id !== task.id ||
      event.actor !== 'finance' ||
      event.employee_role !== 'finance' ||
      !event.employee_id ||
      event.action !== action
    )
      throw Error('INVALID_SCOPE');
  }
  for (const [i, e] of events.entries()) {
    if (e.sequence !== i + 1) throw Error('INVALID_SEQUENCE');
    verifySigner(e.task, e.event, i ? 'DISPUTE_' + e.decision : 'DISPUTE');
  }
  checkCorrectionOrder([...events.map(e => e.event), (proof ?? staged)!.event]);
  if (proof) verifySigner(proof.task, proof.event, 'CONFIRM_POSTING');
  if (staged) verifySigner(auth.task, staged.event, 'STAGE_CORRECTION');
  return { events, first, auth, staged, adjustment, chain };
}

// Open disputes can span contract revisions. Restrict every event to the
// original receipt, ordinal and employer and verify the independent approval.
export async function correctionAudit(
  tx: Prisma.TransactionClient,
  actor: EmployeeAudit,
  policy: ProcessingPolicy,
  requestId: string,
) {
  if (
    actor.role !== 'finance' ||
    !actor.employeeId ||
    (!policy.correctionStaging && !policy.postingConfirmation)
  )
    throw Error('FORBIDDEN');
  const review = await tx.local_schedule_reviews.findFirst({
    where: {
      task_id: requestId,
      task: {
        AND: [
          { evidence: { path: ['organization'], equals: policy.organization } },
          { evidence: { path: ['group'], equals: policy.group } },
          { evidence: { path: ['owner'], equals: 'finance' } },
        ],
      },
    },
    include: correctionEvidence,
  });
  if (!review) throw Error('INVALID_SCOPE');
  const proof = review.dispute_events.at(-1)?.posting_confirmation;
  if (proof ? !policy.postingConfirmation : !policy.correctionStaging) throw Error('FORBIDDEN');
  const policies = await tx.local_schedule_policies.findMany({
    where: {
      organization: policy.organization,
      employer_group: policy.group,
      revision: { in: review.dispute_events.map((e) => e.task.policy_revision) },
    },
  });
  const { events, first, auth, staged, adjustment, chain } = verifyCorrection(review, policy, policies);
  const { receipt_id, ordinal, receipt } = review.task;
  const { entries, expected, paid, remitted, posted, kind } = adjustment;
  const rows = [
    'request,receipt,ordinal,archive_sha256,task,revision,policy_revision,policy_sha256,schedule,sequence,event,recorded_utc,role,employee,action,reason,evidence,result,amount_cents,adjustment_kind,expected_cents,bank_paid_cents,remitted_cents,posted_cents,authorization_event,original_scope_sha256,posting_scope_sha256,line_count,delivery_status',
  ];
  let seq = 0;
  function append(
    task: (typeof events)[number]['task'],
    event: (typeof events)[number]['event'],
    action: string,
    reference: string,
    result: string,
    amount: number,
  ) {
    const data = task.evidence as {
      group: string;
      organization: string;
      owner: string;
      archive: string;
      schedule: string;
    };
    rows.push(
      [
        requestId,
        receipt_id,
        ordinal,
        receipt.sha256,
        task.id,
        task.revision,
        task.policy_revision,
        task.policy_hash,
        data.schedule,
        ++seq,
        event.id,
        event.at.toISOString(),
        event.employee_role,
        event.employee_id,
        action,
        first!.reason!,
        reference,
        result,
        amount,
        // No retroactive attribution of the comparison to the opening reviewer.
        ...(result === 'OPEN' || result === 'ESCALATE' || result === 'APPEAL'
          ? Array(9).fill('NA')
          : [
              kind,
              expected,
              paid,
              remitted,
              action === 'CONFIRM_POSTING' ? paid : posted,
              result === 'PROPOSE' ? 'NA' : auth!.event_id,
              auth!.authorization_key!,
              action === 'CONFIRM_POSTING'
                ? proof!.scope_key
                : hash(JSON.stringify([policy.organization, policy.group, adjustment.posting])),
              entries.length,
            ]),
        action === 'STAGE_CORRECTION' ? 'STAGED_ONLY' : 'NA',
      ]
        .map(cell)
        .join(','),
    );
  }
  for (const [i, e] of events.entries()) {
    append(
      e.task,
      e.event,
      i ? 'DISPUTE_' + e.decision : 'DISPUTE',
      e.reference,
      e.decision,
      Number(first.amount),
    );
  }
  if (proof)
    append(proof.task, proof.event, 'CONFIRM_POSTING', proof.scope_key, 'POSTING_CONFIRMED', paid);
  if (chain && staged)
    for (const key of ['original', 'reversal', 'subsequent'] as const) {
      const link = chain[key];
      append(
        auth.task,
        staged.event,
        'STAGE_CORRECTION',
        hash(link.document),
        key.toUpperCase(),
        link.amount,
      );
    }
  const contents = rows.join('\r\n') + '\r\n';
  await tx.audit_events.create({
    data: {
      export_revision: (proof?.task ?? auth.task).revision,
      export_rows: rows.length - 1,
      export_sha256: hash(contents),
      actor: 'finance',
      employee_id: actor.employeeId,
      employee_role: 'finance',
      entity: 'correction_export',
      entity_id: requestId,
      action: 'PREPARE_CORRECTION_AUDIT',
    },
  });
  return contents;
}
