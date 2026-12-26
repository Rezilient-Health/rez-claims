import { AdviceInput, AdviceOutput, syntheticRangeWidth } from '@rez-claims/contracts';
import { createHash, createHmac } from 'node:crypto';

type Limits = { timeoutMs: number; attempts: number; maxTokens: number; tokenBudget: number };
type Adapter = (
  input: Readonly<AdviceInput>,
  signal: AbortSignal,
  maxTokens: number,
) => Promise<{ value: unknown; tokens: number }>;
export type Audit = {
  outputHash: string | null;
  purpose: AdviceInput['purpose'];
  inputHash: string;
  promptVersion: string;
  tokens: number;
  latencyMs: number;
  outcome: string;
};

// Only fictional entries already selected for the dated schedule can reach this
// evaluator. A model cannot expand the scope or break a pricing tie.
function eligibleTask(task: AdviceInput): AdviceInput | null {
  if (task.purpose === 'notes') return task;
  const { line } = task;
  if (line.setting === 'INPATIENT') return null;
  const entries = task.purpose === 'map' ? task.candidates : [task.entry];
  if (new Set(entries.map(e => e.entryId)).size !== entries.length) return null;
  const ranked = entries.flatMap(entry => {
    if (entry.setting !== line.setting ||
        entry.modifiers.length !== line.modifiers.length ||
        entry.modifiers.some((modifier, i) => modifier !== line.modifiers[i])) return [];
    const span = syntheticRangeWidth(line.code, entry.codeStart, entry.codeEnd);
    return span === null ? [] : [{ span, entry }];
  }).sort((a, b) => a.span === b.span ? 0 : a.span < b.span ? -1 : 1);
  const best = ranked[0];
  if (!best || best.span === ranked[1]?.span) return null;
  return task.purpose === 'map' ? { ...task, candidates: [best.entry] } : task;
}

// One shared budget per synthetic evaluation session. Timeout and invalid usage consume the reservation.
export function syntheticAdvisor(limits: Limits, adapter: Adapter, audit: (row: Audit) => unknown) {
  const { timeoutMs, attempts, maxTokens, tokenBudget } = limits;
  if (
    ![timeoutMs, attempts, maxTokens, tokenBudget].every((n) => Number.isSafeInteger(n) && n > 0) ||
    timeoutMs > 2147483647
  )
    throw new Error('INVALID_ADVISORY_LIMITS');
  let remaining = tokenBudget;
  return async (mode: 'off' | 'synthetic_only' | 'live', input: unknown) => {
    if (mode !== 'synthetic_only') return { hold: 'REVIEW_REQUIRED' } as const;
    const parsed = AdviceInput.safeParse(input);
    if (!parsed.success) return { hold: 'AI_LOW_CONFIDENCE' } as const;
    const task = eligibleTask(parsed.data);
    if (!task) return { hold: 'AI_LOW_CONFIDENCE' } as const;
    const candidates = task.purpose === 'map' ? task.candidates.map((c) => c.entryId) : [];
    const inputHash = createHash('sha256').update(JSON.stringify(task)).digest('hex');
    for (let i = 0; i < attempts && remaining >= maxTokens; i++) {
      remaining -= maxTokens;
      const started = performance.now();
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let outputHash: string | null = null;
      let tokens = maxTokens,
        outcome = 'UNAVAILABLE';
      try {
        const expiry = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error('TIMEOUT'));
            controller.abort();
          }, timeoutMs);
        });
        const result = await Promise.race([
          adapter(structuredClone(task), controller.signal, maxTokens),
          expiry,
        ]);
        const used = result.tokens;
        if (!Number.isSafeInteger(used) || used < 0 || used > maxTokens)
          throw new Error('USAGE');
        const check = AdviceOutput.safeParse(result.value);
        // Synchronous adapter work can delay the timer until after a promise
        // resolves. Never release the reservation or accept a late answer.
        if (performance.now() - started >= timeoutMs) {
          controller.abort();
          throw new Error('TIMEOUT');
        }
        tokens = used;
        remaining += maxTokens - tokens;
        outcome = 'AI_LOW_CONFIDENCE';
        if (!check.success || check.data.purpose !== task.purpose)
          return { hold: 'AI_LOW_CONFIDENCE' } as const;
        const value = check.data;
        outputHash = createHash('sha256').update(JSON.stringify(value)).digest('hex');
        if (value.purpose !== 'notes' && value.confidence !== 'high')
          return { hold: 'AI_LOW_CONFIDENCE' } as const;
        if (value.purpose === 'map' && (!value.entryId || !candidates.includes(value.entryId)))
          return { hold: 'AI_LOW_CONFIDENCE' } as const;
        if (value.purpose === 'check' && (!value.agree || value.discrepancies.length)) {
          outcome = 'AI_DISAGREES';
          return { hold: 'AI_DISAGREES' } as const;
        }
        outcome = 'ADVISORY_ONLY';
        return { advice: value };
      } catch {
        // Transport failures retry within the reserved budget. Never propagate adapter errors.
      } finally {
        clearTimeout(timer);
        await audit({
          outputHash,
          purpose: task.purpose,
          inputHash,
          promptVersion: 'synthetic-v2',
          tokens,
          latencyMs: Math.floor(performance.now() - started),
          outcome,
        });
      }
    }
    return { hold: 'AI_LOW_CONFIDENCE' } as const;
  };
}

// Call with one closed week's eligible cohort and an independently drawn 32-byte seed.
// Store the seed with the review plan to reproduce a sample without replacement.
export function samplePilot(ids: readonly string[], count: number, seed: Buffer) {
  if (
    !Buffer.isBuffer(seed) ||
    seed.length !== 32 ||
    !Number.isSafeInteger(count) ||
    count < 0 ||
    count > ids.length ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))
  )
    throw new Error('INVALID_SAMPLE');
  return ids
    .map((id) => ({ id, score: createHmac('sha256', seed).update(id).digest() }))
    .sort((a, b) => Buffer.compare(a.score, b.score))
    .slice(0, count)
    .map((row) => row.id);
}
