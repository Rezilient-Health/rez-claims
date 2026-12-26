import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syntheticAdvisor } from '@rez-claims/domain';
const limits = { timeoutMs: 50, attempts: 2, maxTokens: 20, tokenBudget: 40 };
const entry = { entryId: 'SYN-A', codeStart: 'A', codeEnd: 'A', setting: 'PROFESSIONAL', modifiers: [] };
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

import { localLine } from '@rez-claims/domain';

test('synthetic advice sees only the same unique service entry as deterministic pricing', async () => {
  const service = { ...line, code: 'V101', modifiers: ['25'] };
  const exact = { ...entry, codeStart: 'V101', codeEnd: 'V101', modifiers: ['25'] };
  const wide = { ...exact, entryId: 'SYN-WIDE', codeStart: 'V100', codeEnd: 'V199' };
  const narrow = { ...wide, entryId: 'SYN-NARROW', codeEnd: 'V102' };
  const other = { ...exact, entryId: 'SYN-OTHER', setting: 'OUTPATIENT' };
  for (const candidates of [
    [wide, narrow, exact, other],
    [other, narrow, wide],
    [wide, other],
    [exact, { ...exact, entryId: 'SYN-TIE' }],
    [narrow, { ...narrow, entryId: 'SYN-OVERLAP', codeStart: 'V101', codeEnd: 'V103' }],
    [other, { ...exact, modifiers: [] }],
  ]) {
    const priced = localLine({ type: '837P', billType: null }, {
      ...service, codeSystem: 'SYN', serviceDate: '2026-05-01', units: '1', billedCents: 500,
    }, {
      id: 'SYN-V1', effective_from: new Date('2026-01-01'), effective_through: new Date('2026-12-31'),
      entries: candidates.map(e => ({
        ...e, entry_id: e.entryId, code_start: e.codeStart, code_end: e.codeEnd,
        code_system: 'SYN', basis: 'PER_UNIT', rate_cents: 200, percent_bps: null,
      })),
    });
    const seen: string[] = [];
    const run = syntheticAdvisor(limits, async request => {
      if (request.purpose === 'map') seen.push(...request.candidates.map(e => e.entryId));
      return { value: { ...value, entryId: seen[0] }, tokens: 1 };
    }, () => {});
    const result = await run('synthetic_only', { purpose: 'map', line: service, candidates });
    assert.deepEqual(seen, priced.entryId ? [priced.entryId] : []);
    if (priced.hold) assert.equal(result.hold, 'AI_LOW_CONFIDENCE');
    else assert.deepEqual(result.advice, { ...value, entryId: priced.entryId });
  }
});

test('a confident adapter cannot substitute a broader range or validate mismatched evidence', async () => {
  let calls = 0;
  const run = syntheticAdvisor(limits, async () => {
    calls++;
    return { value: { ...value, entryId: 'SYN-WIDE' }, tokens: 1 };
  }, () => {});
  const service = { ...line, code: 'V101', modifiers: ['25', '59'] };
  const exact = { ...entry, codeStart: 'V101', codeEnd: 'V101', modifiers: service.modifiers };
  for (const invalid of [
    { ...exact, codeEnd: 'V100' }, { ...exact, codeEnd: 'V1000' },
    { ...exact, codeEnd: 'X110' }, { ...exact, codeStart: 'V102', codeEnd: 'V103' },
    { ...exact, modifiers: ['59', '25'] }, { ...exact, setting: 'OUTPATIENT' },
    { ...exact, modifiers: undefined }, { ...exact, setting: undefined },
  ]) {
    assert.equal((await run('synthetic_only', {
      purpose: 'check', line: service, entry: invalid, billed: 500, paid: 200,
    })).hold, 'AI_LOW_CONFIDENCE');
  }
  assert.equal(calls, 0);
  const wide = { ...exact, entryId: 'SYN-WIDE', codeStart: 'V100', codeEnd: 'V199' };
  const result = await run('synthetic_only', { purpose: 'map', line: service, candidates: [wide, exact] });
  assert.equal(calls, 1);
  assert.equal(result.hold, 'AI_LOW_CONFIDENCE');
});

test('a late result cannot beat the timer while the adapter blocks the event loop', async () => {
  const logs: { outcome: string; tokens: number }[] = [];
  let calls = 0;
  const run = syntheticAdvisor(
    { ...limits, timeoutMs: 5, tokenBudget: limits.maxTokens },
    async () => {
      calls++;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
      return { value, tokens: 0 };
    },
    row => logs.push(row),
  );
  assert.equal((await run('synthetic_only', input)).hold, 'AI_LOW_CONFIDENCE');
  assert.equal((await run('synthetic_only', input)).hold, 'AI_LOW_CONFIDENCE');
  assert.equal(calls, 1);
  assert.deepEqual(logs.map(({ outcome, tokens }) => [outcome, tokens]), [['UNAVAILABLE', 20]]);
});

test('usage is read once for both budget and audit', async () => {
  let reads = 0;
  const charges: number[] = [];
  const run = syntheticAdvisor(
    { ...limits, tokenBudget: limits.maxTokens },
    async () => ({ value, get tokens() { return ++reads === 1 ? limits.maxTokens : 0; } }),
    row => charges.push(row.tokens),
  );
  assert.deepEqual((await run('synthetic_only', input)).advice, value);
  assert.equal((await run('synthetic_only', input)).hold, 'AI_LOW_CONFIDENCE');
  assert.deepEqual(charges, [limits.maxTokens]);
});
