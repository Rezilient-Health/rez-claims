import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escalationTiming, reviewerReturn } from '@rez-claims/contracts';

const action = (revision: number, action: string, owner: string) => ({
  revision,
  action,
  owner,
  at: new Date(Date.UTC(2026, 0, 1, revision)).toISOString(),
});
const request = action(1, 'ESCALATE', 'PRICING');
const transfer = action(2, 'ASSIGN', 'BENEFITS');
const note = action(3, 'NOTE', 'BENEFITS');
const returned = action(4, 'RETURN', 'REVIEWER');
const reopened = action(5, 'ESCALATE', 'BENEFITS');
const unknown = { escalatedAt: null, teamSince: null };
test('transfers change team time only and notes change neither clock', () => {
  assert.deepEqual(escalationTiming(true, 'PRICING', [request]), {
    escalatedAt: request.at,
    teamSince: request.at,
  });
  assert.deepEqual(escalationTiming(true, 'BENEFITS', [note, request, transfer]), {
    escalatedAt: request.at,
    teamSince: transfer.at,
  });
  const back = action(4, 'ASSIGN', 'PRICING');
  assert.deepEqual(escalationTiming(true, 'PRICING', [request, transfer, note, back]), {
    escalatedAt: request.at,
    teamSince: back.at,
  });
});
test('return closes both clocks and a new request starts its own cycle', () => {
  const history = [request, transfer, note, returned];
  assert.deepEqual(escalationTiming(false, 'REVIEWER', history), unknown);
  assert.deepEqual(escalationTiming(true, 'BENEFITS', history), unknown);
  assert.deepEqual(escalationTiming(true, 'BENEFITS', [...history, reopened]), {
    escalatedAt: reopened.at,
    teamSince: reopened.at,
  });
});
test('missing or conflicting evidence cannot create a team wait', () => {
  assert.deepEqual(escalationTiming(true, 'BENEFITS', [transfer, note]), unknown);
  assert.deepEqual(escalationTiming(true, 'BENEFITS', [request]), {
    escalatedAt: request.at,
    teamSince: null,
  });
  assert.deepEqual(escalationTiming(true, 'BENEFITS', [request, { ...transfer, at: 'bad' }]), {
    escalatedAt: request.at,
    teamSince: null,
  });
  assert.deepEqual(
    escalationTiming(true, 'BENEFITS', [request, { ...transfer, at: action(0, '', '').at }]),
    { escalatedAt: request.at, teamSince: null },
  );
});

test('reviewer wait follows the latest verified return and ignores notes', () => {
  const start = new Date(action(0, '', '').at);
  const wait = (...events: typeof request[]) => reviewerReturn('REVIEWER', events, start);
  assert.equal(wait(), undefined);
  assert.equal(wait(returned, transfer, request, action(5, 'NOTE', 'REVIEWER')), returned.at);
  assert.equal(wait(request, returned, reopened), undefined);
  assert.equal(wait(request, returned, reopened, action(6, 'RETURN', 'REVIEWER')), action(6, '', '').at);
  assert.equal(wait(returned), null);
  assert.equal(wait(transfer, { ...returned, at: request.at }), null);
  assert.equal(reviewerReturn('REVIEWER', [request, returned]), null);
});

test('a transfer alone or one with a reversed clock cannot establish a reviewer return', () => {
  const start = new Date(action(0, '', '').at);
  const wait = (...events: typeof request[]) => reviewerReturn('REVIEWER', events, start);
  assert.equal(wait(transfer, returned), null);
  assert.equal(wait(request, { ...transfer, at: start.toISOString() }, returned), null);
  assert.equal(wait(request, returned, action(5, 'ASSIGN', 'PRICING'), action(6, 'RETURN', 'REVIEWER')), null);
  assert.equal(wait(request, { ...transfer, at: request.at }, returned), returned.at);
});

test('a later assignment cannot conceal invalid transfers in the active escalation', () => {
  const back = action(3, 'ASSIGN', 'PRICING');
  assert.equal(escalationTiming(true, 'PRICING', [request, { ...transfer, at: returned.at }, back]).teamSince, null);
  assert.equal(escalationTiming(true, 'PRICING', [request, { ...transfer, revision: 1 }, back]).teamSince, null);
  assert.equal(escalationTiming(true, 'BENEFITS', [request, { ...transfer, at: 'bad' }, returned, reopened]).teamSince, reopened.at);
});

test('reopened escalations cannot overlap a previous reviewer handoff', () => {
  const start = new Date(action(0, '', '').at);
  const close = action(6, 'RETURN', 'REVIEWER');
  for (const boundary of [
    { ...returned, at: close.at },
    { ...returned, at: 'invalid' },
    { ...returned, owner: 'PRICING' },
    { ...returned, revision: reopened.revision },
  ]) {
    const history = [request, boundary, reopened];
    assert.deepEqual(escalationTiming(true, 'BENEFITS', history), unknown);
    assert.equal(reviewerReturn('REVIEWER', [...history, close], start), null);
  }
  const tied = [request, returned, { ...reopened, at: returned.at }];
  assert.deepEqual(escalationTiming(true, 'BENEFITS', tied), {
    escalatedAt: returned.at, teamSince: returned.at,
  });
  assert.equal(reviewerReturn('REVIEWER', [...tied, close], start), close.at);
});
