import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertBalanced } from '@rez-claims/domain';

const line = { billed: 500, paid: 300, adjustments: [150, 50] };
const sample = { id: 'SYN-1', billed: 500, paid: 300, lines: [line] };
const run = { amount: 300, claims: [sample] };
test('each level fails independently and no unknown adjustments can be silently applied', () => {
  assertBalanced(run);
  assert.throws(
    () => assertBalanced({ ...run, claims: [{ ...sample, lines: [{ ...line, paid: 301 }] }] }),
    /LINE_BALANCE/,
  );
  assert.throws(
    () => assertBalanced({ ...run, claims: [{ ...sample, billed: 499 }] }),
    /CLAIM_BALANCE/,
  );
  assert.throws(
    () => assertBalanced({ ...run, claims: [{ ...sample, paid: 301 }] }),
    /CLAIM_BALANCE/,
  );
  assert.throws(() => assertBalanced({ ...run, amount: 301 }), /RUN_BALANCE/);
  assert.throws(
    () => assertBalanced({ amount: 600, claims: [sample, sample] }),
    /INVALID_CLAIM_REFERENCE/,
  );
  assert.throws(() => assertBalanced({ ...run, providerAdjustments: [1] }), /UNAPPROVED/);
  for (const bad of [Infinity, NaN, -1, 2.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => assertBalanced({ ...run, amount: bad }), /INVALID_CENTS/);
  }
});
test('1000 deterministic generated multi-claim runs reject one-cent changes', () => {
  let seed = 55;
  const amount = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % 100000;
  };
  for (let i = 0; i < 1000; i++) {
    const claims = Array.from({ length: 3 }, (_, j) => {
      const lines = Array.from({ length: 4 }, () => {
        const paid = amount(),
          a = amount(),
          b = amount();
        return { billed: paid + a + b, paid, adjustments: [a, b] };
      });
      return {
        id: 'SYN-' + j,
        lines,
        paid: lines.reduce((s, l) => s + l.paid, 0),
        billed: lines.reduce((s, l) => s + l.billed, 0),
      };
    });
    const total = claims.reduce((s, c) => s + c.paid, 0);
    assertBalanced({ amount: total, claims });
    assert.throws(() => assertBalanced({ amount: total + 1, claims }), /RUN_BALANCE/);
  }
});
