import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  financeRunOutcomes,
  previewFinanceRun,
  verifyFinanceReservation,
} from '@rez-claims/domain';

const account = { employer: 'A', payer: 'P', account: 'F', currency: 'USD', connector: 'offline' };
const position = { ...account, clearedCents: 75000, obligatedCents: 12500, limitCents: 62500 };
const claims = () =>
  Array.from({ length: 5 }, (_, i) => ({
    ...account,
    claim: 'claim-' + i,
    approval: 'approval-' + i,
    revision: 3,
    cents: 12500,
    payee: 'provider-' + (i % 2),
    destination: 'bank-' + (i % 2),
    eligible: true,
  }));

test('five approved payments draw on cleared funds after obligations, never pending funds', () => {
  const rows = claims();
  const short = { ...position, clearedCents: 62500, pendingCents: 12500 };
  const view = previewFinanceRun(rows, short);
  assert.equal(view.manifest.totalCents, 62500);
  assert.equal(view.availableCents, 50000);
  assert.equal(view.shortfallCents, 12500);
  assert.equal(view.projectedCents, -12500);
  assert.throws(() => verifyFinanceReservation(view.manifest, rows, short), /SHORTFALL/);
  assert.deepEqual(
    verifyFinanceReservation(view.manifest, rows.reverse(), position),
    view.manifest,
  );
  assert.equal(previewFinanceRun(rows.slice(0, 1), position).projectedCents, 50000);
  assert.throws(
    () => verifyFinanceReservation(view.manifest, rows, { ...position, obligatedCents: 12501 }),
    /SHORTFALL/,
  );
});

test('freeze all payment terms and require a new review after a change', () => {
  const rows = claims();
  const { manifest } = previewFinanceRun(rows, position);
  assert.ok(Object.isFrozen(manifest.members[0]));
  for (const patch of [
    { revision: 4 },
    { approval: 'other' },
    { claim: 'new' },
    { cents: 12499 },
    { payee: 'third', destination: 'another' },
    { eligible: false },
    { employer: 'B' },
    { payer: 'B' },
    { connector: 'new' },
    { currency: 'EUR' },
    { account: 'other' },
    { destination: 'changed' },
    { claim: 'CLAIM-1' },
    { approval: 'APPROVAL-2' },
    { cents: 0 },
    { cents: 1.2 },
  ]) {
    const changed = claims();
    Object.assign(changed[0]!, patch);
    assert.throws(
      () => verifyFinanceReservation(manifest, changed, position),
      JSON.stringify(patch),
    );
  }
  const reduced = { ...position, limitCents: 62499 };
  assert.throws(() => verifyFinanceReservation(manifest, rows, reduced), /REVIEW_CHANGED/);
  const held = previewFinanceRun(rows, reduced);
  assert.ok(held.exceedsLimit);
  assert.throws(() => verifyFinanceReservation(held.manifest, rows, reduced), /LIMIT_EXCEEDED/);
  assert.throws(
    () => verifyFinanceReservation(manifest, rows.slice(1), position),
    /REVIEW_CHANGED/,
  );
});

test('group control totals preserve successes and isolate unknown and rejected payments', () => {
  const { manifest } = previewFinanceRun(claims(), position);
  const settled = manifest.members.map(({ claim, cents }) => ({
    claim,
    cents,
    reference: claim,
    bankReference: 'bank-' + claim,
    outcome: 'settled' as const,
  }));
  assert.equal(financeRunOutcomes(manifest, settled).balances.settled, 62500);
  const { claim, cents, reference } = settled[2]!;
  const mixed = [
    settled[0]!,
    { ...settled[1]!, outcome: 'rejected' as const },
    { claim, cents, reference, outcome: 'unknown' as const },
    { ...settled[3]!, outcome: 'pending' as const },
    { ...settled[4]!, outcome: 'returned' as const },
  ];
  const view = financeRunOutcomes(manifest, mixed.reverse());
  assert.deepEqual(view.balances, {
    reserved: 0,
    unknown: 12500,
    rejected: 12500,
    pending: 12500,
    settled: 12500,
    returned: 12500,
  });
  assert.equal(view.items[2]?.next, 'Look up the original instruction');
  assert.throws(() => financeRunOutcomes(manifest, settled.slice(1)), /INCOMPLETE_RUN/);
  assert.throws(
    () => financeRunOutcomes(manifest, [settled[1]!, ...settled.slice(1)]),
    /INCOMPLETE_RUN/,
  );
  for (const patch of [
    { reference: 'different' },
    { cents: 12499 },
    { bankReference: settled[1]!.bankReference },
    { bankReference: '' },
  ])
    assert.throws(() =>
      financeRunOutcomes(manifest, [{ ...settled[0]!, ...patch }, ...settled.slice(1)]),
    );
});
