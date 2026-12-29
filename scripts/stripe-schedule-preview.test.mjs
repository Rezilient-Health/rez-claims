import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripeClaimFixture } from '@rez-claims/integrations';
import { previewCents, previewSchedule } from './stripe-schedule-preview.mjs';

const asp = { section: 'ASP', sheet: 'fixture', row: 1, fields: ['CODE', 'Sample', '1.05'], flags: [] };
const facility = (section, basis, amount) => ({
  ...asp,
  section,
  fields: ['', section, 'Sample', basis, 'Sample', amount],
});

test('schedule preview keeps exact cents and excludes unresolved terms', async () => {
  assert.equal(previewCents(asp), 105);
  assert.equal(previewCents(facility('IP', 'Per Diem', '10.5')), 1050);
  assert.equal(previewCents(facility('OP', 'Per Visit', '10')), 1000);
  for (const amount of [
    '0',
    '0.00',
    '-5',
    '1.001',
    '1e2',
    '5%',
    '#REF!',
    '',
    '0.3 (percentage fraction)',
  ])
    assert.equal(previewCents(facility('IP', 'Per Case', amount)), null);
  const rows = [
    asp,
    facility('IP', 'Per Case', '2.75'),
    facility('OP', 'Per Visit', '1'),
    { ...asp, flags: ['Rounding policy needed'] },
    facility('OP', 'Per Case', '100'),
    facility('Professional', 'Per Visit', '100'),
    facility('IP', '', '100'),
    { ...asp, section: 'Notes' },
  ];
  const source = { format: 'schedule-review-v1', sources: ['a'.repeat(64), 'b'.repeat(64)], rows };
  assert.deepEqual(await previewSchedule(source), { ASP: 1, OP: 1, IP: 1, excluded: 5 });
  await assert.rejects(previewSchedule({ ...source, sources: [] }));
});

test('variable test amounts cannot default to a hosted Stripe transport', () => {
  const request = { amountCents: 12500, clientReference: crypto.randomUUID() };
  for (const send of [undefined, fetch])
    assert.throws(() => stripeClaimFixture(request, send), /INVALID_TEST_TRANSFER/);
  for (const amountCents of [0, -1, 0.01, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(
      () => stripeClaimFixture({ ...request, amountCents }, async () => {}),
      /INVALID_TEST_TRANSFER/,
    );
});
