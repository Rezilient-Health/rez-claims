import test from 'node:test';
import assert from 'node:assert/strict';
import { ServicePolicy, serviceClock, type ServiceEvent } from '@rez-claims/contracts';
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
