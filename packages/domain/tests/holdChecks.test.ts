import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runHoldChecks } from '@rez-claims/domain';
import { HoldChecks } from '@rez-claims/contracts';

test('each documented hold alone prevents approval and a clean control passes', async () => {
  const result = await runHoldChecks();
  const expected = [
    'MEMBER_NOT_FOUND',
    'NOT_ELIGIBLE_ON_DOS',
    'PROVIDER_NOT_ON_LIST',
    'CODE_NOT_ON_SCHEDULE',
    'AMBIGUOUS_CODE_MATCH',
    'POTENTIAL_DUPLICATE',
    'BILLED_LESS_THAN_ALLOWED',
    'INPATIENT_METHOD_UNSET',
    'SCHEDULE_NOT_SIGNED',
    'UNSUPPORTED_BILL_TYPE',
    'AI_DISAGREES',
    'AI_LOW_CONFIDENCE',
    'BALANCE_ERROR',
  ];
  assert.deepEqual(result, {
    controlPassed: true,
    checks: expected.map((code) => ({ code, detected: true, approvalBlocked: true })),
  });
  assert.equal(
    HoldChecks.safeParse({ ...result, checks: result.checks.map(() => result.checks[0]) }).success,
    false,
  );
  assert.equal(HoldChecks.safeParse({ ...result, claim: {} }).success, false);
});
