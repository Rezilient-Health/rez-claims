import { z } from 'zod';
import { ResponseProblem } from './localRun.js';
import { AlertKind, AlertTeam, Alerts, validAlertOwner } from './alerts.js';

const ref = z.string().regex(/^SYN-[A-Z0-9-]{1,40}$/);
const stamp = z.iso.datetime({ precision: 3 });
const roles = AlertTeam;
export const serviceSteps = ['acknowledge', 'wait', 'resume', 'transfer', 'close'] as const;
const queues = z.enum([
  ...roles.options,
  'Failed file',
  'Payment discrepancy',
  'External follow-up',
]);
const owner = z
  .strictObject({ primary: roles, backup: roles })
  .refine((x) => x.primary !== x.backup);
const timing = {
  calendar: ref,
  // Explicit UTC intervals account for holidays, DST changes and split shifts.
  shifts: z
    .array(z.tuple([stamp, stamp]))
    .min(1)
    .max(1500),
  targetMinutes: z.int().positive().max(525600),
  remindBefore: z.int().positive(),
  pauseExternal: z.boolean(),
};
function validTiming(x: z.infer<typeof clockFields>) {
  return (
    x.remindBefore < x.targetMinutes &&
    x.shifts.every(([start, end], i) => start < end && (!i || x.shifts[i - 1]![1] <= start))
  );
}
const clockFields = z.strictObject(timing);
export const ServicePolicy = z
  .strictObject({
    employer: ref,
    revision: z.int().positive(),
    owners: z.record(queues, owner),
    ...timing,
    queueClocks: z.partialRecord(queues, clockFields.refine(validTiming)).optional(),
  })
  .refine(validTiming)
  .refine(policy => {
    // Within one revision a calendar reference must identify a single
    // set of working hours, even when queues have different deadlines.
    const calendars = new Map<string, string>();
    for (const clock of [policy, ...Object.values(policy.queueClocks ?? {})]) {
      if (!clock) return false;
      const hours = JSON.stringify(clock.shifts);
      if (calendars.has(clock.calendar) && calendars.get(clock.calendar) !== hours) return false;
      calendars.set(clock.calendar, hours);
    }
    return true;
  }, 'Use a distinct calendar reference for different shifts');
export type ServicePolicy = z.infer<typeof ServicePolicy>;

const Case = z.strictObject({
  employer: ref,
  key: ref,
  revision: z.int().positive(),
  queue: queues,
  opened: stamp,
});
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const Event = z.strictObject({
  ...Case.pick({ employer: true, key: true, revision: true }).shape,
  sequence: z.int().positive(),
  alertDigest: digest.optional(),
  at: stamp,
  actor: z.uuidv4(),
  role: roles,
  confirmed: z.literal(true),
  step: z.enum(serviceSteps),
  evidence: ref,
  postingDigest: digest.optional(),
});
export type ServiceEvent = z.infer<typeof Event>;
export type ServiceCase = z.infer<typeof Case>;

// Apply the same transitions to the full log and to the redacted board history.
function serviceAssignment({ primary, backup }: z.infer<typeof owner>) {
  let waiting = false, closed = false, acknowledged = false;
  function apply(step: ServiceEvent['step']) {
    switch (step) {
      case 'acknowledge':
        if (acknowledged) throw Error('ALREADY_ACKNOWLEDGED');
        acknowledged = true;
        break;
      case 'transfer':
        [primary, backup] = [backup, primary];
        acknowledged = false;
        break;
      case 'wait':
        if (!acknowledged || waiting) throw Error('INVALID_WAIT');
        waiting = true;
        break;
      case 'resume':
        if (!acknowledged || !waiting) throw Error('INVALID_RESUME');
        waiting = false;
        break;
      case 'close':
        if (!acknowledged || waiting) throw Error('INVALID_CLOSURE');
        closed = true;
        break;
    }
  }
  return { apply, current: () => ({ primary, backup, waiting, closed, acknowledged }) };
}

function serviceStatus(closed: boolean, suspended: boolean, elapsed: number, target: number,
  reminderMinutes: number, due: number | null) {
  if (closed) return 'Closed';
  if (elapsed >= target) return 'Overdue';
  if (suspended) return 'Suspended';
  if (due === null) return 'Calendar needed';
  return elapsed >= target - reminderMinutes * 60000 ? 'Reminder' : 'Open';
}

// Read-only replay of trusted employee events. Routing never grants access to claim actions.
export function serviceClock(
  policy: ServicePolicy,
  record: ServiceCase,
  history: readonly ServiceEvent[],
  asOf: string,
) {
  const rules = ServicePolicy.parse(policy);
  const item = Case.parse(record);
  const now = Date.parse(stamp.parse(asOf));
  let cursor = Date.parse(item.opened);
  if (item.employer !== rules.employer || item.revision !== rules.revision || cursor > now)
    throw Error('SERVICE_SCOPE');
  const timing = rules.queueClocks?.[item.queue] ?? rules;
  const shifts = timing.shifts.map(([s, e]) => ({ start: Date.parse(s), end: Date.parse(e) }));
  const target = timing.targetMinutes * 60000;
  let active = 0;
  const assignment = serviceAssignment(rules.owners[item.queue]);
  let due: number | null = null;
  function advance(until: number) {
    const { waiting, closed } = assignment.current();
    if (!closed && !(waiting && timing.pauseExternal)) {
      for (const { start, end } of shifts) {
        const from = Math.max(cursor, start);
        const elapsed = Math.max(0, Math.min(until, end) - from);
        if (active < target && active + elapsed >= target) due = from + target - active;
        active += elapsed;
      }
    }
    cursor = until;
  }
  for (const [index, raw] of history.entries()) {
    const e = Event.parse(raw);
    const at = Date.parse(e.at);
    if (
      assignment.current().closed ||
      e.key !== item.key ||
      e.employer !== item.employer ||
      e.revision !== item.revision ||
      e.sequence !== index + 1 ||
      e.role !== assignment.current().primary ||
      at < cursor ||
      at > now
    )
      throw Error('INVALID_SERVICE_HISTORY');
    advance(at);
    assignment.apply(e.step);
  }
  advance(now);
  const { primary, backup, closed, acknowledged, waiting } = assignment.current();
  const suspended = waiting && timing.pauseExternal;
  if (!closed && !suspended && active < target) {
    let left = target - active;
    for (const { start, end } of shifts) {
      const from = Math.max(start, now);
      if (end - from >= left) {
        due = from + left;
        break;
      }
      left -= Math.max(0, end - from);
    }
  }
  const status = serviceStatus(closed, suspended, active, target, timing.remindBefore, due);
  return {
    primary,
    backup,
    acknowledged,
    waiting,
    suspended,
    status,
    // A closed case is historical evidence. Reading it again cannot advance its clock.
    asOf: closed ? history.at(-1)!.at : asOf,
    targetMinutes: timing.targetMinutes,
    remindBefore: timing.remindBefore,
    calendar: timing.calendar,
    pauseExternal: timing.pauseExternal,
    elapsedMs: active,
    dueAt: due === null ? null : new Date(due).toISOString(),
    notify: status === 'Overdue' ? backup : status === 'Reminder' ? primary : null,
  };
}

export const ServiceCommand = z.strictObject({
  key: ref,
  revision: z.int().positive(),
  base: z.int().nonnegative(),
  alertDigest: digest.optional(),
  employer: ref,
  step: z.enum(serviceSteps),
  confirmed: z.literal(true),
  evidence: ref,
  postingDigest: digest.optional(),
});
export type ServiceCommand = z.infer<typeof ServiceCommand>;
export const PostingAuditRequest = z.strictObject({
  action: z.literal('EXPORT_AUDIT'),
  ...Case.pick({ employer: true, key: true, revision: true }).shape,
  confirmed: z.literal(true),
  count: z.int().positive(),
  digest,
  source837: digest,
  source835: digest,
});
export type PostingAuditRequest = z.infer<typeof PostingAuditRequest>;
export const serviceReasons = [
  'Missing feed',
  ...AlertKind.options,
  'Posting discrepancy',
] as const;
export const DeliveryDocuments = z.union([
  z.tuple([z.literal('TA1')]),
  z.tuple([z.literal('835')]),
  z.tuple([z.literal('277CA'), z.literal('999')]),
]);
export const DeliveryCase = z.strictObject({
  employer: ref,
  batch: z.uuid(),
  claim: z.uuid(),
  failure: z.uuid(),
});
export type DeliveryCase = z.infer<typeof DeliveryCase>;
// Only the trusted host selects the original incident and any linked replay.
const RemittanceCase = DeliveryCase.omit({ failure: true }).extend({ documentId: z.uuid() });
export const RecoveryCase = z.discriminatedUnion('reason', [
  RemittanceCase.extend({ reason: z.literal('Response overdue') }),
  RemittanceCase.extend({ reason: z.literal('835 confirmation overdue'), receiptId: z.uuid() }),
  RemittanceCase.extend({ reason: z.literal('Reconciliation overdue') }),
  DeliveryCase.extend({ reason: z.literal('Funding wait') }),
  DeliveryCase.extend({ reason: z.literal('Dead letter'), replay: z.uuid().optional() }),
]);
export type RecoveryCase = z.infer<typeof RecoveryCase>;
export function serviceQueue(reason: typeof serviceReasons[number], team?: ServiceEvent['role']): ServiceCase['queue'] {
  if (reason === 'Missing feed') return 'Failed file';
  if (reason === 'Posting discrepancy') return 'Payment discrepancy';
  if (!team) throw Error('INVALID_SOURCE');
  if (reason === 'Response overdue' || reason === '835 confirmation overdue') return 'External follow-up';
  if (['Delivery overdue', 'Pickup failed', 'Response failed'].includes(reason)) return 'Failed file';
  return team === 'Finance' ? 'Payment discrepancy' : team;
}

export const ServiceBoard = z.array(
  z.strictObject({
    ...Case.shape,
    reference: ref,
    reason: z.enum(serviceReasons),
    feed: z.strictObject({
      reused: z.literal(true).optional(),
      matches: z.int().nonnegative(),
      verified: z.int().nonnegative(),
      digest,
    }).optional(),
    alert: z
      .strictObject({
        team: roles,
        delivery: Alerts.shape.rows.element.shape.delivery,
        documents: DeliveryDocuments.optional(),
        recovery: z.enum(['SHORTFALL', 'REPLENISHED', 'RESERVED', 'EXHAUSTED', 'REPLAYED',
          'WAITING_REPLY', 'CONFIRM_REPLY', 'REPLY_ACCEPTED', 'REPLY_REJECTED',
          'REJECTION_REVIEWED', 'MATCH_REQUIRED', 'MATCH_VERIFIED']).optional(),
        job: Alerts.shape.rows.element.shape.job,
        digest,
        responseProblem: ResponseProblem.optional(),
        missingAcceptance: z.literal(true).optional(),
        sourceHold: z.literal(true).optional(),
        missingApproval: z.literal(true).optional(),
        missingActors: z.literal(true).optional(),
      })
      .optional(),
    posting: z
      .strictObject({
        digest,
        stage: z.enum(['IMPORT_PENDING', 'IMPORT_REJECTED', 'RELEASE_PENDING', 'RELEASED']),
        source837: digest,
        source835: digest,
        billing: z.enum(['HB', 'PB']),
        lines: z.array(z.int().positive()),
        reversals: z
          .array(
            z.strictObject({
              line: z.int().positive(),
              originalCents: z.int().positive().nullable(),
            }),
          )
          .optional(),
        unlinked: z.int().nonnegative(),
        balances: z.strictObject({
          billed: z.int().nonnegative(),
          allowed: z.int().nonnegative(),
          adjusted: z.int().nonnegative(),
          paid: z.int().nonnegative(),
          returned: z.int().nonnegative(),
          outstanding: z.int().nonnegative(),
        }),
        services: z
          .array(
            z.strictObject({
              line: z.int().positive(),
              billed: z.int().nonnegative(),
              allowed: z.int().nonnegative(),
              adjusted: z.int().nonnegative(),
              posted: z.int().nonnegative().nullable(),
              postedAdjustment: z.int().nonnegative().nullable(),
              workqueue: z.boolean(),
              reversed: z.boolean(),
            }),
          )
          .min(1),
        remitted: z.int().nonnegative(),
        posted: z.int().nonnegative().nullable(),
      })
      .optional(),
    resolved: z.boolean(),
    team: roles,
    initialOwners: owner,
    history: z.array(Event.omit({ actor: true, employer: true, key: true, revision: true })),
    clock: z.strictObject({
      primary: roles,
      backup: roles,
      acknowledged: z.boolean(),
      waiting: z.boolean(),
      suspended: z.boolean(),
      status: z.enum(['Overdue', 'Reminder', 'Open', 'Calendar needed', 'Closed', 'Suspended']),
      asOf: stamp,
      targetMinutes: timing.targetMinutes,
      remindBefore: timing.remindBefore,
      calendar: ref,
      pauseExternal: z.boolean(),
      elapsedMs: z.int().nonnegative(),
      dueAt: stamp.nullable(),
      notify: roles.nullable(),
    }),
  }).refine(row => {
    const { clock, history, team, initialOwners } = row;
    if (row.reason !== 'Posting discrepancy' && row.reason !== 'Missing feed' &&
        (!row.alert || !validAlertOwner(row.reason, row.alert))) return false;
    if (row.queue !== serviceQueue(row.reason, row.alert?.team)) return false;
    const assignment = serviceAssignment(initialOwners);
    // The board omits calendar shifts, but signed waits still bound the time
    // available to reach a deadline and the active time that can follow it.
    const due = clock.dueAt === null ? null : Date.parse(clock.dueAt);
    let last = row.opened;
    let available = 0;
    let throughDue = 0;
    function countInterval(until: string) {
      const from = Date.parse(last);
      const to = Date.parse(until);
      if (clock.pauseExternal && assignment.current().waiting) {
        if (due !== null && from < due && due <= to) return false;
      } else {
        available += to - from;
        if (due !== null) throughDue += Math.max(0, Math.min(to, due) - from);
      }
      last = until;
      return true;
    }
    for (const [index, event] of history.entries()) {
      const current = assignment.current();
      if (event.sequence !== index + 1 || event.at < last || current.closed || event.role !== current.primary)
        return false;
      if (!countInterval(event.at)) return false;
      try {
        assignment.apply(event.step);
      } catch {
        return false;
      }
    }
    const state = assignment.current();
    const suspended = state.waiting && clock.pauseExternal;
    const target = clock.targetMinutes * 60000;
    const end = Date.parse(clock.asOf);
    if (clock.asOf < last || (state.closed && clock.asOf !== last) || clock.remindBefore >= clock.targetMinutes ||
        !countInterval(clock.asOf) || clock.elapsedMs > available ||
        clock.status !== serviceStatus(state.closed, suspended, clock.elapsedMs, target, clock.remindBefore, due))
      return false;
    if (clock.elapsedMs >= target) {
      if (due === null || due > end || throughDue < target || available - throughDue < clock.elapsedMs - target) return false;
    } else if (due !== null && (state.closed || suspended || due < end + target - clock.elapsedMs)) {
      return false;
    }
    const notification = clock.status === 'Reminder' ? state.primary : clock.status === 'Overdue' ? state.backup : null;
    if (clock.primary !== state.primary || clock.backup !== state.backup ||
        (team !== state.primary && team !== state.backup) ||
        clock.acknowledged !== state.acknowledged || clock.waiting !== state.waiting ||
        clock.suspended !== suspended || clock.notify !== notification ||
        state.closed !== (clock.status === 'Closed') || (state.closed && !row.resolved) ||
        (clock.status === 'Suspended') !== (suspended && clock.status !== 'Overdue') ||
        (!state.closed && (clock.dueAt === null) !== ['Calendar needed', 'Suspended'].includes(clock.status)) ||
        (clock.dueAt !== null && clock.dueAt < row.opened)) return false;
    if (state.closed) {
      const closure = history.at(-1);
      if (closure?.alertDigest !== (row.feed?.digest ?? row.alert?.digest) ||
          closure?.postingDigest !== row.posting?.digest) return false;
    }
    if (row.reason === 'Posting discrepancy') {
      const p = row.posting;
      // A backup on the general payment queue has no posting authority.
      if (!p || row.team !== 'Finance' || row.feed || row.alert ||
          initialOwners.primary !== 'Finance' ||
          history.some(e => e.role !== 'Finance' || e.step === 'transfer' ||
            !e.postingDigest || e.alertDigest !== undefined)) return false;
      // A posting comparison is only available after verified settlement.
      // Rebuild its projection independently before showing totals or closure.
      const b = p.balances;
      if (b.returned || b.outstanding || b.paid !== b.allowed || p.remitted !== b.paid)
        return false;
      let billed = 0n, allowed = 0n, adjusted = 0n, posted = 0n;
      let complete = p.stage === 'RELEASED' && p.unlinked === 0;
      const differences: number[] = [];
      for (const [index, line] of p.services.entries()) {
        if (line.line !== index + 1 || line.billed - line.adjusted !== line.allowed ||
            (line.posted === null) !== (line.postedAdjustment === null) ||
            (line.reversed && (!line.workqueue || line.posted !== 0 ||
              !p.reversals?.some(r => r.line === line.line)))) return false;
        billed += BigInt(line.billed);
        allowed += BigInt(line.allowed);
        adjusted += BigInt(line.adjusted);
        if (line.workqueue || line.posted === null) complete = false;
        else posted += BigInt(line.posted);
        if (line.workqueue || line.posted !== line.allowed || line.postedAdjustment !== line.adjusted)
          differences.push(line.line);
      }
      if (billed !== BigInt(b.billed) || allowed !== BigInt(b.allowed) ||
          adjusted !== BigInt(b.adjusted) ||
          (complete ? p.posted === null || posted !== BigInt(p.posted) : p.posted !== null) ||
          differences.length !== p.lines.length || differences.some((n, i) => p.lines[i] !== n))
        return false;
      const verified = complete && !differences.length && !p.reversals?.some(r => r.originalCents === null);
      return row.resolved === verified && (row.clock.status !== 'Closed' || verified);
    }
    if (row.posting) return false;
    if (row.reason !== 'Missing feed') {
      if (row.feed || !row.alert) return false;
      const { delivery, documents, recovery, job } = row.alert;
      // A missed publication deadline is distinct from a recorded worker failure.
      if (row.reason === 'Delivery overdue') return !!delivery && !documents && !recovery && !job && !row.resolved;
      if (delivery) return false;
      if (documents) return row.reason === 'Pickup failed' && !recovery && !job;
      if (row.reason === 'Job stalled' || row.reason === 'Dead letter') {
        if (!job || job.attempts > job.limit) return false;
        if (row.reason === 'Job stalled') return !row.resolved && !recovery && job.status !== 'DEAD';
        if (job.status !== 'DEAD' || job.attempts !== job.limit) return false;
      } else if (job) return false;
      if (!recovery) return !row.resolved;
      switch (recovery) {
        case 'SHORTFALL': case 'REPLENISHED': case 'RESERVED':
          return row.reason === 'Funding wait' && row.resolved === (recovery === 'RESERVED');
        case 'EXHAUSTED': case 'REPLAYED':
          return row.reason === 'Dead letter' && !!job?.deadLetterRecorded && row.resolved === (recovery === 'REPLAYED');
        case 'MATCH_REQUIRED': case 'MATCH_VERIFIED':
          return row.reason === 'Reconciliation overdue' && row.resolved === (recovery === 'MATCH_VERIFIED');
        case 'WAITING_REPLY':
          return row.reason === 'Response overdue' && !row.resolved;
        default:
          return (row.reason === 'Response overdue' || row.reason === '835 confirmation overdue') &&
            row.resolved === (recovery === 'REPLY_ACCEPTED' || recovery === 'REJECTION_REVIEWED');
      }
    }
    return !!row.feed && !row.alert && !row.posting &&
      row.feed.verified <= row.feed.matches &&
      (!row.feed.reused || row.feed.matches > 0) &&
      row.resolved === (!row.feed.reused && row.feed.matches === 1 && row.feed.verified === 1);
  }),
).refine(rows => {
  const keys = new Set<string>();
  const snapshot = rows.find(row => row.clock.status !== 'Closed')?.clock.asOf;
  const assignments = new Map<ServiceCase['queue'], typeof rows[number]>();
  for (const row of rows) {
    if (keys.has(row.key) || row.team !== rows[0]?.team || row.employer !== rows[0]?.employer ||
        row.revision !== rows[0]?.revision) return false;
    if (snapshot && (row.clock.status === 'Closed' ? row.clock.asOf > snapshot : row.clock.asOf !== snapshot))
      return false;
    keys.add(row.key);
    // Transfers affect individual cases, never the original policy for the queue.
    const original = assignments.get(row.queue);
    if (original && (original.initialOwners.primary !== row.initialOwners.primary ||
        original.initialOwners.backup !== row.initialOwners.backup ||
        original.clock.targetMinutes !== row.clock.targetMinutes ||
        original.clock.remindBefore !== row.clock.remindBefore ||
        original.clock.calendar !== row.clock.calendar ||
        original.clock.pauseExternal !== row.clock.pauseExternal)) return false;
    assignments.set(row.queue, row);
  }
  return true;
}, 'Inconsistent service board scope');
export type ServiceBoard = z.infer<typeof ServiceBoard>;
// Apply to new actions only. Existing transfers must remain replayable.
export function pendingHandoff(history: readonly Pick<ServiceEvent, 'step'>[]) {
  return history.at(-1)?.step === 'transfer';
}
export function serviceChoices({
  history,
  posting,
  clock,
  team,
  resolved,
}: ServiceBoard[number]): ServiceEvent['step'][] {
  if (clock.status === 'Closed' || clock.primary !== team) return [];
  if (pendingHandoff(history)) return ['acknowledge'];
  // Posting evidence stays with Finance until an authorized backup role exists.
  if (posting) {
    if (!clock.acknowledged) return ['acknowledge'];
    if (clock.waiting) return ['resume'];
    return [resolved ? 'close' : 'wait'];
  }
  if (!clock.acknowledged) return ['acknowledge', 'transfer'];
  if (clock.waiting) return ['resume', 'transfer'];
  return [resolved ? 'close' : 'wait', 'transfer'];
}
