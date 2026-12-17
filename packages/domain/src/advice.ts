import { AdviceInput, AdviceOutput } from '@rez-claims/contracts';
import { createHash } from 'node:crypto';

type Limits = { timeoutMs: number; attempts: number; maxTokens: number; tokenBudget: number };
type Adapter = (
  input: Readonly<AdviceInput>,
  signal: AbortSignal,
  maxTokens: number,
) => Promise<{ value: unknown; tokens: number }>;
type Audit = {
  purpose: AdviceInput['purpose'];
  inputHash: string;
  promptVersion: string;
  tokens: number;
  latencyMs: number;
  outcome: string;
};

// One shared budget per synthetic evaluation session. Timeout and invalid usage consume the reservation.
export function syntheticAdvisor(limits: Limits, adapter: Adapter, audit: (row: Audit) => void) {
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
        audit({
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
