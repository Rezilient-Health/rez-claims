import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escalationTiming } from '@rez-claims/contracts';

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
