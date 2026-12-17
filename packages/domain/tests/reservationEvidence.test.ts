import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reservationEvidence } from '@rez-claims/domain/reservation-evidence';
const approval = { action: 'APPROVE', amount: 12500, consumedAt: null };
const consumed = { ...approval, consumedAt: new Date() };
const reserve = { action: 'RESERVE', amount: 12500, consumedAt: null };
test('only a pending approval can be reserved, including after a shortfall', () => {
  for (const state of ['NONE', 'AWAITING_FUNDS']) {
    assert.ok(reservationEvidence(state, 12500, [approval]).valid);
    for (const rows of [
      [],
      [consumed],
      [approval, approval],
      [approval, reserve],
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
