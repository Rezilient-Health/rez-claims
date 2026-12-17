import { AdviceInput, AdviceOutput } from '@rez-claims/contracts';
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
    const task = parsed.data;
    const candidates = task.purpose === 'map' ? task.candidates.map((c) => c.entryId) : [];
    if (new Set(candidates).size !== candidates.length)
      return { hold: 'AI_LOW_CONFIDENCE' } as const;
    const inputHash = createHash('sha256').update(JSON.stringify(task)).digest('hex');
    for (let i = 0; i < attempts && remaining >= maxTokens; i++) {
      remaining -= maxTokens;
      const started = Date.now();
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
        if (!Number.isSafeInteger(result.tokens) || result.tokens < 0 || result.tokens > maxTokens)
          throw new Error('USAGE');
        tokens = result.tokens;
        remaining += maxTokens - tokens;
        const check = AdviceOutput.safeParse(result.value);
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
          promptVersion: 'synthetic-v1',
          tokens,
          latencyMs: Date.now() - started,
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
