import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  reservationEvidence,
  syntheticPreparer,
  syntheticApprover,
} from '@rez-claims/domain/reservation-evidence';
const approval = {
  action: 'APPROVE',
  actor_id: syntheticPreparer,
  amount: 12500,
  consumedAt: null,
};
const consumed = { ...approval, consumedAt: new Date() };
const reserve = { action: 'RESERVE', actor_id: syntheticApprover, amount: 12500, consumedAt: null };
test('only a pending approval can be reserved, including after a shortfall', () => {
  for (const state of ['NONE', 'AWAITING_FUNDS']) {
    assert.ok(reservationEvidence(state, 12500, [approval]).valid);
    for (const rows of [
      [],
      [consumed],
      [approval, approval],
      [approval, reserve],
      [{ ...approval, amount: null }],
      [{ ...approval, amount: 12501 }],
    ])
      assert.equal(reservationEvidence(state, 12500, rows).valid, false);
  }
});
test('payout needs one matching reservation and consumed approval', () => {
  for (const state of ['RESERVED', 'INITIATED', 'SETTLED', 'RECONCILED']) {
    assert.ok(reservationEvidence(state, 12500, [consumed, reserve]).valid);
    for (const rows of [
      [consumed],
      [approval, reserve],
      [consumed, reserve, reserve],
      [consumed, { ...reserve, amount: 12501 }],
    ])
      assert.equal(reservationEvidence(state, 12500, rows).valid, false);
  }
});

test('synthetic payment evidence requires the designated actors at both steps', () => {
  for (const actor_id of [null, syntheticApprover, crypto.randomUUID()]) {
    assert.equal(reservationEvidence('NONE', 12500, [{ ...approval, actor_id }]).valid, false);
    assert.equal(
      reservationEvidence('RESERVED', 12500, [{ ...consumed, actor_id }, reserve]).valid,
      false,
    );
  }
  for (const actor_id of [null, syntheticPreparer, crypto.randomUUID()]) {
    assert.equal(
      reservationEvidence('INITIATED', 12500, [consumed, { ...reserve, actor_id }]).valid,
      false,
    );
  }
});
