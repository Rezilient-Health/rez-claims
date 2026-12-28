import test from 'node:test';
import assert from 'node:assert/strict';
import { ServiceBoard, ServicePolicy, serviceClock, type ServiceEvent } from '@rez-claims/contracts';
const at = (hours: number) => new Date(Date.UTC(2026, 11, 18, hours)).toISOString();
const scope = { employer: 'SYN-A', revision: 2 };
const item = { ...scope, key: 'SYN-X', queue: 'External follow-up' as const, opened: at(16) };
const policy = ServicePolicy.parse({
  ...scope,
  calendar: 'SYN-WEEKDAY',
  owners: Object.fromEntries(
    [
      'Reviewer',
      'Benefits',
      'Pricing',
      'Operations',
      'Engineering',
      'Finance',
      'External follow-up',
      'Failed file',
      'Payment discrepancy',
    ].map((k) => [k, { primary: 'Benefits', backup: 'Reviewer' }]),
  ),
  shifts: [
    [at(9), at(17)],
    [at(81), at(89)],
  ],
  targetMinutes: 180,
  remindBefore: 60,
  pauseExternal: true,
});
const entry = (
  step: ServiceEvent['step'],
  sequence: number,
  h: number,
  role: ServiceEvent['role'] = 'Benefits',
): ServiceEvent => ({
  ...scope,
  key: item.key,
  at: at(h),
  sequence,
  actor: '00000000-0000-4000-8000-000000000001',
  confirmed: true,
  role,
  step,
  evidence: 'SYN-REPLY',
});
const ack = entry('acknowledge', 1, 16);
const waiting = [ack, entry('wait', 2, 17)];
const transfer = [...waiting, entry('transfer', 3, 81), entry('acknowledge', 4, 82, 'Reviewer')];
const resume = [...transfer, entry('resume', 5, 83, 'Reviewer')];
test('weekend, response suspension and handoff retain elapsed time and reset acknowledgment', () => {
  assert.equal(serviceClock(policy, item, [], at(17)).dueAt, at(83));
  assert.equal(serviceClock(policy, item, transfer.slice(0, 3), at(82)).acknowledged, false);
  assert.equal(serviceClock(policy, item, transfer, at(82)).dueAt, null);
  assert.equal(serviceClock(policy, item, resume, at(84)).dueAt, at(85));
  assert.equal(serviceClock(policy, item, resume, at(84)).notify, 'Reviewer');
  const late = serviceClock(policy, item, resume, at(85));
  assert.equal(late.notify, 'Benefits');
  assert.equal(late.dueAt, at(85));
  const closed = serviceClock(policy, item, [...resume, entry('close', 6, 86, 'Reviewer')], at(90));
  assert.equal(closed.status, 'Closed');
  assert.equal(closed.notify, null);
  assert.equal(closed.asOf, at(86));
  assert.deepEqual(serviceClock(policy, item, [...resume, entry('close', 6, 86, 'Reviewer')], at(180)), closed);
  assert.equal(closed.elapsedMs, 14400000);
});
test('expired clocks cannot be hidden by waiting and incomplete calendars never infer deadlines', () => {
  assert.equal(
    serviceClock({ ...policy, pauseExternal: false }, item, waiting, at(83)).status,
    'Overdue',
  );
  assert.equal(serviceClock(policy, item, [ack, entry('wait', 2, 84)], at(85)).dueAt, at(83));
  assert.equal(
    serviceClock(policy, { ...item, opened: at(88) }, [], at(90)).status,
    'Calendar needed',
  );
});
test('reject incomplete routing, conflicting shifts, cross-scope, unsigned, out of order or unauthorized decisions', () => {
  for (const patch of [
    { owners: {} },
    { owners: { ...policy.owners, Finance: { primary: 'Finance', backup: 'Finance' } } },
    {
      shifts: [
        [at(8), at(13)],
        [at(12), at(14)],
      ],
    },
    { revision: 1 },
    { employer: 'SYN-B' },
  ])
    assert.throws(() => serviceClock({ ...policy, ...patch } as ServicePolicy, item, [], at(84)));
  for (const history of [
    [{ ...ack, confirmed: false }],
    [{ ...ack, key: 'SYN-Y' }],
    [{ ...ack, role: 'Finance' }],
    [ack, ack],
    [...waiting, entry('close', 3, 82)],
    [...transfer, entry('resume', 5, 83)],
    [entry('close', 1, 16)],
    [ack, entry('resume', 2, 17)],
    [ack, entry('transfer', 2, 15)],
    [{ ...ack, at: at(88) }],
  ])
    assert.throws(() => serviceClock(policy, item, history as ServiceEvent[], at(84)));
});

test('queue calendar overrides the employer clock as a unit and follows the case across transfers', () => {
  const queueClock = {
    calendar: 'SYN-CONTINUOUS',
    shifts: [[at(16), at(90)]],
    targetMinutes: 240,
    remindBefore: 30,
    pauseExternal: false,
  };
  const scoped = ServicePolicy.parse({
    ...policy,
    queueClocks: { 'External follow-up': queueClock },
  });
  const clock = serviceClock(scoped, item, waiting, at(19));
  assert.equal(clock.dueAt, at(20));
  assert.equal(clock.suspended, false);
  assert.equal(clock.calendar, queueClock.calendar);
  assert.equal(serviceClock(scoped, item, transfer, at(84)).dueAt, at(20));
  assert.equal(
    serviceClock(scoped, { ...item, queue: 'Benefits' }, waiting, at(19)).suspended,
    true,
  );
  for (const invalid of [
    { ...queueClock, shifts: [] },
    { ...queueClock, remindBefore: 240 },
    { targetMinutes: 5 },
  ]) {
    assert.throws(() => ServicePolicy.parse({ ...policy, queueClocks: { Finance: invalid } }));
  }
});

test('a pending transfer routes reminders to the recipient without extending the deadline', () => {
  const pending = [entry('transfer', 1, 82)];
  const reminder = serviceClock(policy, item, pending, at(82));
  assert.equal(reminder.acknowledged, false);
  assert.equal(reminder.notify, 'Reviewer');
  assert.equal(reminder.dueAt, at(83));
  const late = serviceClock(policy, item, pending, at(83));
  assert.equal(late.notify, 'Benefits');
  assert.equal(late.status, 'Overdue');
  assert.equal(late.dueAt, reminder.dueAt);
  // Older consecutive transfers remain visible in historical replay.
  const prior = serviceClock(policy, item, [...pending, entry('transfer', 2, 83, 'Reviewer')], at(84));
  assert.equal(prior.primary, 'Benefits');
  assert.equal(prior.dueAt, reminder.dueAt);
});

test('queue projections replay suspended transfers and reject stale owners, notifications and scope', () => {
  const feed = { ...item, queue: 'Failed file' as const };
  const project = (events: ServiceEvent[], hour: number) => ({
    ...feed, team: 'Reviewer', initialOwners: policy.owners[feed.queue],
    reason: 'Missing feed', reference: 'SYN-FEED', resolved: false,
    feed: { matches: 0, verified: 0, digest: 'a'.repeat(64) },
    clock: serviceClock(policy, feed, events, at(hour)),
    history: events.map(({ sequence, at, role, step, evidence, confirmed }) =>
      ({ sequence, at, role, step, evidence, confirmed })),
  });
  const row = project(transfer.slice(0, 3), 82);
  // Only one hour could have elapsed before the suspended handoff.
  const hourMs = 3600000;
  const inflated = { ...row.clock, elapsedMs: hourMs + 1 };
  assert.equal(ServiceBoard.safeParse([{ ...row, clock: inflated }]).success, false,
    'external wait cannot accrue even one extra millisecond across a transfer');
  const expired = project(resume, 86);
  assert.ok(ServiceBoard.safeParse([expired]).success);
  for (const dueAt of [at(80), at(84), at(86)]) {
    assert.equal(ServiceBoard.safeParse([{ ...expired, clock: { ...expired.clock, dueAt } }]).success,
      false, 'the deadline requires sufficient active time on both sides of the pause');
  }
  const boundary = project([ack, entry('wait', 2, 83)], 84);
  assert.equal(boundary.clock.dueAt, at(83));
  assert.ok(ServiceBoard.safeParse([boundary]).success);
  assert.equal(ServiceBoard.safeParse([{ ...boundary, clock: { ...boundary.clock, dueAt: at(84) } }]).success,
    false, 'an overdue clock cannot acquire a later deadline during suspension');
  const running = serviceClock({ ...policy, pauseExternal: false }, feed, transfer, at(82));
  assert.ok(ServiceBoard.safeParse([{ ...project(transfer, 82), clock: running }]).success);
  assert.equal(row.clock.primary, 'Reviewer');
  assert.equal(row.clock.acknowledged, false);
  assert.ok(ServiceBoard.safeParse([row]).success);
  for (const patch of [
    { team: 'Finance' }, { queue: 'External follow-up' },
    { history: row.history.slice(1) }, { history: row.history.slice(0, 2) },
    { history: [...row.history, { ...row.history[0], sequence: 4, at: at(82) }] },
    { clock: { ...row.clock, acknowledged: true } },
    { clock: { ...row.clock, suspended: false } },
    { clock: { ...row.clock, dueAt: at(85) } },
  ]) assert.equal(ServiceBoard.safeParse([{ ...row, ...patch }]).success, false);
  for (const hour of [84, 85]) {
    const active = project(resume, hour);
    assert.ok(ServiceBoard.safeParse([active]).success);
    assert.equal(ServiceBoard.safeParse([{ ...active, clock: { ...active.clock, notify: null } }]).success, false);
  }
  const closed = { ...project([...resume, entry('close', 6, 86, 'Reviewer')], 100),
    resolved: true, feed: { ...row.feed, matches: 1, verified: 1 } };
  assert.equal(ServiceBoard.safeParse([closed]).success, false, 'missing feed closure evidence');
  Object.assign(closed.history.at(-1)!, { alertDigest: row.feed.digest });
  assert.equal(ServiceBoard.safeParse([{ ...closed, feed: { ...closed.feed, reused: true } }]).success, false);
  assert.equal(ServiceBoard.safeParse([{ ...row, feed: { ...row.feed, reused: true } }]).success, false);
  assert.ok(ServiceBoard.safeParse([{ ...row, feed: { ...closed.feed, reused: true } }]).success);
  assert.equal(ServiceBoard.safeParse([{ ...closed, feed: { ...closed.feed, digest: 'b'.repeat(64) } }]).success, false);
  const open = { ...project(resume, 100), key: 'SYN-OPEN' };
  assert.ok(ServiceBoard.safeParse([closed, open]).success);
  assert.ok(ServiceBoard.safeParse([open, closed]).success);
  assert.equal(ServiceBoard.safeParse([{ ...closed, clock: { ...closed.clock, asOf: at(100) } }]).success, false);
  assert.equal(ServiceBoard.safeParse([closed, { ...row, key: 'SYN-OLD' }]).success, false);
  const overdueWait = project([ack, entry('wait', 2, 84)], 85);
  assert.ok(ServiceBoard.safeParse([overdueWait]).success);
  for (const patch of [{ dueAt: at(86) }, { dueAt: at(17) }, { elapsedMs: 0 },
    { asOf: at(83) }, { status: 'Suspended', notify: null, dueAt: null }])
    assert.equal(ServiceBoard.safeParse([{ ...overdueWait, clock: { ...overdueWait.clock, ...patch } }]).success, false);
  const reminder = project(resume, 84);
  for (const patch of [{ status: 'Open', notify: null }, { dueAt: at(84) },
    { remindBefore: 180 }, { elapsedMs: 300000000 }])
    assert.equal(ServiceBoard.safeParse([{ ...reminder, clock: { ...reminder.clock, ...patch } }]).success, false);
  assert.equal(ServiceBoard.safeParse([row, row]).success, false);
  for (const patch of [{ revision: 4 }, { employer: 'SYN-B' }, { team: 'Benefits' }])
    assert.equal(ServiceBoard.safeParse([row, { ...row, key: 'SYN-Y', ...patch }]).success, false);
});

test('a queue has one original owner pair across independently transferred cases', () => {
  const initialOwners = policy.owners[item.queue];
  const row = {
    ...item, team: 'Reviewer', initialOwners, reason: 'Response overdue',
    reference: 'SYN-LATE', resolved: false, alert: { team: 'Operations', digest: 'a'.repeat(64) },
    clock: serviceClock(policy, item, [], at(82)), history: [],
  };
  const moved = {
    ...row, key: 'SYN-Y', clock: serviceClock(policy, item, transfer, at(82)),
    history: transfer.map(({ sequence, at, role, step, evidence, confirmed }) =>
      ({ sequence, at, role, step, evidence, confirmed })),
  };
  assert.ok(ServiceBoard.safeParse([row, moved]).success);
  for (const change of [{ calendar: 'SYN-OTHER' }, { pauseExternal: false },
    { remindBefore: 59 }, { targetMinutes: 181 }, { asOf: at(83) }]) {
    const { asOf, ...settings } = change;
    const changed = { ...moved, clock: serviceClock({ ...policy, ...settings }, item, transfer, asOf ?? at(82)) };
    assert.ok(ServiceBoard.safeParse([changed]).success);
    assert.equal(ServiceBoard.safeParse([row, changed]).success, false);
  }
  for (const primary of ['Operations', 'Finance']) {
    const conflict = { ...row, key: 'SYN-Z', initialOwners: { ...initialOwners, primary },
      clock: { ...row.clock, primary, notify: primary } };
    assert.ok(ServiceBoard.safeParse([conflict]).success);
    assert.equal(ServiceBoard.safeParse([row, moved, conflict]).success, false);
  }
  assert.equal(ServiceBoard.safeParse([{ ...row, alert: { ...row.alert, team: 'Finance' } }]).success, false);
});

test('service routes validate 835 acceptance and review ownership before queue assignment', () => {
  const project = (reason: string, team: string, extra = {}) => {
    const queue = ['Pickup failed', 'Delivery overdue'].includes(reason) ? 'Failed file' : team === 'Finance' ? 'Payment discrepancy' : team;
    return { ...item, queue, reason, team: 'Reviewer', initialOwners: policy.owners[item.queue],
      reference: 'SYN-RESPONSE', resolved: false, history: [],
      clock: serviceClock(policy, item, [], at(16)), alert: { team, digest: 'b'.repeat(64), ...extra } };
  };
  const payment = { responseProblem: 'PAYMENT' };
  const missing = { ...payment, missingAcceptance: true };
  const valid = (row: unknown) => ServiceBoard.safeParse([row]).success;
  assert.ok(valid(project('Remittance mismatch', 'Finance', payment)));
  assert.ok(valid(project('Remittance mismatch', 'Operations', missing)));
  assert.equal(valid(project('Remittance mismatch', 'Finance', missing)), false);
  assert.equal(valid(project('Remittance mismatch', 'Operations', payment)), false);
  assert.equal(valid(project('Remittance mismatch', 'Operations')), false);
  assert.ok(valid(project('Review overdue', 'Benefits')));
  assert.equal(valid(project('Review overdue', 'Finance')), false);
  assert.equal(valid(project('Bank return', 'Operations')), false);
  for (const [reason, flag] of [
    ['Reservation mismatch', 'missingApproval'],
    ['Bank confirmation pending', 'sourceHold'],
    ['Approval audit conflict', 'missingActors'],
  ] as const) {
    assert.ok(valid(project(reason, 'Finance', { [flag]: true })));
    assert.equal(valid(project('Bank return', 'Finance', { [flag]: true })), false);
    assert.equal(valid(project('Review overdue', 'Benefits', { [flag]: true })), false);
  }
  const overdue = (extra = {}) => project('Delivery overdue', 'Operations', extra);
  for (const delivery of [['835'], ['999', '277CA'], ['TA1']]) {
    assert.ok(valid(overdue({ delivery })));
    assert.equal(valid({ ...overdue({ delivery }), resolved: true }), false);
    assert.equal(valid(overdue({ delivery, documents: ['835'] })), false);
    assert.equal(valid(project('Pickup failed', 'Operations', { delivery })), false);
  }
  for (const delivery of [undefined, [], ['999', '999'], ['837']])
    assert.equal(valid(overdue({ delivery })), false);
  assert.ok(valid(project('Pickup failed', 'Operations')));
  assert.equal(valid(project('Pickup failed', 'Finance')), false);
});

test('only verified outcomes can resolve response or reconciliation alerts', () => {
  const valid = (reason: string, team: string, recovery?: string, resolved = true) =>
    ServiceBoard.safeParse([{
      ...item, reason, queue: team === 'Finance' ? 'Payment discrepancy' : 'External follow-up',
      team: 'Reviewer', initialOwners: policy.owners[item.queue], reference: 'SYN-REPLY',
      clock: serviceClock(policy, item, [], at(16)), history: [], resolved,
      alert: { team, recovery, digest: 'b'.repeat(64) },
    }]).success;
  for (const reason of ['Response overdue', '835 confirmation overdue']) {
    assert.ok(valid(reason, 'Operations', 'REPLY_ACCEPTED'));
    assert.ok(valid(reason, 'Operations', 'REJECTION_REVIEWED'));
    assert.ok(valid(reason, 'Operations', 'REPLY_REJECTED', false));
    for (const state of [undefined, 'REPLY_REJECTED', 'MATCH_VERIFIED', 'CONFIRM_REPLY'])
      assert.equal(valid(reason, 'Operations', state), false);
    assert.equal(valid(reason, 'Finance', 'REPLY_ACCEPTED'), false);
  }
  assert.ok(valid('Reconciliation overdue', 'Finance', 'MATCH_VERIFIED'));
  assert.equal(valid('Reconciliation overdue', 'Finance', 'MATCH_REQUIRED'), false);
  assert.equal(valid('Reconciliation overdue', 'Finance', 'REPLY_ACCEPTED'), false);
});

test('one calendar revision cannot represent conflicting hours across queues', () => {
  const { calendar, shifts, targetMinutes, remindBefore, pauseExternal } = policy;
  const clock = { calendar, shifts, targetMinutes, remindBefore, pauseExternal };
  const changed = { ...clock, shifts: [[at(8), at(17)]] };
  assert.throws(() => ServicePolicy.parse({ ...policy, queueClocks: { Finance: changed } }));
  assert.throws(() => ServicePolicy.parse({ ...policy, queueClocks: {
    Finance: { ...changed, calendar: 'SYN-OTHER' },
    Benefits: { ...clock, calendar: 'SYN-OTHER' },
  } }));
  const shared = ServicePolicy.parse({ ...policy, queueClocks: {
    'External follow-up': { ...clock, targetMinutes: 120 },
    Benefits: { ...clock, pauseExternal: false },
  } });
  assert.equal(serviceClock(shared, item, resume, at(84)).dueAt, at(84));
  assert.equal(serviceClock(shared, item, resume, at(84)).notify, 'Benefits');
});
