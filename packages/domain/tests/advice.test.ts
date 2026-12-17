import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syntheticAdvisor } from '@rez-claims/domain';
const limits = { timeoutMs: 50, attempts: 2, maxTokens: 20, tokenBudget: 40 };
const entry = { entryId: 'SYN-A', codeStart: 'A', codeEnd: 'A' };
const line = { code: 'A', setting: 'PROFESSIONAL', modifiers: [] };
const input = { purpose: 'map', line, candidates: [entry] };
const value = { purpose: 'map', entryId: 'SYN-A', confidence: 'high', reasoning: 'sample output' };
test('no call on off, live or excessive inputs. No text in metadata logs', async () => {
  const logs: unknown[] = [];
  const run = syntheticAdvisor(
    limits,
    async () => ({ value, tokens: 10 }),
    (r) => logs.push(r),
  );
  for (const mode of ['off', 'live'] as const) assert.ok((await run(mode, input)).hold);
  assert.ok((await run('synthetic_only', { ...input, memberId: 'hidden' })).hold);
  assert.equal(logs.length, 0);
  assert.deepEqual((await run('synthetic_only', input)).advice, value);
  assert.equal(logs.length, 1);
  assert.ok(!JSON.stringify(logs).includes('sample output'));
});
test('invalid candidates, monetary output, disagreement and low confidence hold', async () => {
  const check = async (output: unknown, request: unknown = input) =>
    syntheticAdvisor(
      limits,
      async () => ({ value: output, tokens: 5 }),
      () => {},
    )('synthetic_only', request);
  for (const bad of [
    null,
    { ...value, paid: 22 },
    { ...value, entryId: 'SYN-X' },
    { ...value, confidence: 'medium' },
  ])
    assert.equal((await check(bad)).hold, 'AI_LOW_CONFIDENCE');
  assert.equal(
    (
      await check(
        { purpose: 'check', agree: true, confidence: 'high', discrepancies: ['mismatch'] },
        { purpose: 'check', line, entry, billed: 100, paid: 50 },
      )
    ).hold,
    'AI_DISAGREES',
  );
});
test('timeouts abort and exhaust the shared budget before another request', async () => {
  let aborted = 0;
  const run = syntheticAdvisor(
    { ...limits, timeoutMs: 3 },
    async (_, signal) => new Promise(() => signal.addEventListener('abort', () => aborted++)),
    () => {},
  );
  assert.ok((await run('synthetic_only', input)).hold);
  assert.ok((await run('synthetic_only', input)).hold);
  assert.equal(aborted, 2);
});

import { samplePilot } from '@rez-claims/domain';
import { randomUUID } from 'node:crypto';
test('closed cohort sample is reproducible independent of order and rejects invalid cohorts', () => {
  const ids = Array.from({ length: 30 }, () => randomUUID());
  const seed = Buffer.alloc(32, 1);
  const chosen = samplePilot(ids, 5, seed);
  assert.equal(new Set(chosen).size, 5);
  assert.ok(chosen.every((id) => ids.includes(id as ReturnType<typeof randomUUID>)));
  assert.deepEqual(chosen, samplePilot([...ids].reverse(), 5, seed));
  assert.throws(() => samplePilot(['raw text'], 1, seed));
  assert.throws(() => samplePilot([...ids, ...ids], 2, seed));
  assert.throws(() => samplePilot(ids, 31, seed));
  assert.throws(() => samplePilot(ids, 1, Buffer.alloc(0)));
});
test('audit must finish successfully before any advice is returned', async () => {
  const run = syntheticAdvisor(
    limits,
    async () => ({ value, tokens: 1 }),
    async () => {
      throw new Error('AUDIT_FAILED');
    },
  );
  await assert.rejects(run('synthetic_only', input), /AUDIT_FAILED/);
});
