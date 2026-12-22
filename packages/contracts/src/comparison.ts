import { z } from 'zod';
import { nextComparison, type reviewDecision } from './reviewContext.js';

type Decision = ReturnType<typeof reviewDecision>;
type Source = Parameters<typeof nextComparison>[1][number];
type Scope = {
  organization: string; workspace: string; claim: string; revision: number;
  employee: string; role: string; session: string; policy: string; enabled: boolean;
  decision: Decision; available: readonly Source[]; inspected: readonly Source[];
};
export const comparisonVersion = 'claims-comparison-v1';

// Trusted, server-side snapshot. Never include this key or any identifiers in a prompt.
export function planComparison(scope: Scope) {
  const { decision, organization, workspace, claim, revision, employee, role, session, policy } = scope;
  if (scope.enabled !== true || decision.kind !== 'PROPOSE' || !decision.evidence ||
      role !== (decision.draft.operation === 'NOTE' ? decision.draft.owner : 'REVIEWER') ||
      !Number.isSafeInteger(revision) || revision < 0 ||
      [organization, workspace, claim, employee, role, session, policy, decision.evidence.reference]
        .some(value => !value?.trim())) return;
  const next = nextComparison(decision, scope.available, scope.inspected);
  if (!next) return;
  const { question, lines, dates, reference } = decision.evidence;
  const key = JSON.stringify([comparisonVersion, organization, workspace, claim, revision,
    employee, role, session, policy, decision.draft.operation, decision.draft.owner, question,
    lines, dates, reference, next.read, next.version]);
  return { key, next, lines: [...lines], dates: [...dates], owner: decision.draft.owner };
}

type Plan = NonNullable<ReturnType<typeof planComparison>>;
const result = z.strictObject({
  finding: z.enum(['MATCH', 'MISSING']),
  action: z.string(),
  citations: z.array(z.string()).min(1),
});

// Only the trusted evidence reader determines effective matches. Model output
// can propose a recheck or request, never establish a match or execute a command.
type Fact = { line: number; date: string; matches: number; version: string; citation: string };

function complete(plan: Plan, facts: readonly Fact[]) {
  return facts.length === plan.lines.length &&
    new Set(facts.map(f => f.line)).size === facts.length &&
    new Set(facts.map(f => f.citation)).size === facts.length &&
    facts.every(f => plan.lines.includes(f.line) && f.version === plan.next.version &&
      f.date === plan.dates[plan.lines.indexOf(f.line)] &&
      f.citation.trim() && [0, 1].includes(f.matches));
}

export function verifyComparison(plan: Plan, facts: readonly Fact[], response: unknown) {
  const parsed = result.safeParse(response);
  if (!parsed.success || !complete(plan, facts)) return;
  const citations = new Set(facts.map(f => f.citation));
  const { finding, action, citations: cited } = parsed.data;
  if (citations.size !== facts.length || cited.length !== citations.size ||
      new Set(cited).size !== citations.size || cited.some(id => !citations.has(id))) return;
  const matched = facts.every(f => f.matches === 1);
  if (finding !== (matched ? 'MATCH' : 'MISSING') ||
      action !== plan.next.outcomes[matched ? 0 : 1]) return;
  return { finding, action, citations: cited, owner: plan.owner, requiresReview: true } as const;
}

// One instance per short-lived investigation. Reauthorize before reads and
// before returning even a previously verified suggestion. No automatic retries.
export function comparisonSession(current: () => Scope) {
  const work = new Map<string, Promise<ReturnType<typeof verifyComparison>>>();
  function snapshot() {
    try { return planComparison(current()); }
    catch { return undefined; }
  }
  return async (
    read: (request: Pick<Plan, 'lines' | 'dates' | 'next'>) => Promise<readonly Fact[]>,
    analyze: (task: Pick<Plan['next'], 'question' | 'outcomes'>) => Promise<unknown>,
  ) => {
    const plan = snapshot();
    if (!plan) {
      work.clear();
      return { kind: 'SKIP' } as const;
    }
    let pending = work.get(plan.key);
    if (!pending) {
      work.clear();
      pending = Promise.resolve().then(async () => {
        const valid = () => work.get(plan.key) === pending && snapshot()?.key === plan.key;
        if (!valid()) return;
        const { lines, dates, next } = plan;
        const facts = structuredClone(await read(structuredClone({ lines, dates, next })));
        if (!valid() || !complete(plan, facts)) return;
        const response = await analyze(structuredClone({ question: next.question, outcomes: next.outcomes }));
        return verifyComparison(plan, facts, response);
      }).catch(() => undefined);
      work.set(plan.key, pending);
    }
    const proposal = await pending;
    if (work.get(plan.key) !== pending || snapshot()?.key !== plan.key) {
      if (work.get(plan.key) === pending) work.delete(plan.key);
      return { kind: 'STALE' } as const;
    }
    if (!proposal) return { kind: 'MANUAL', owner: plan.owner } as const;
    return { kind: 'PROPOSAL', proposal: structuredClone(proposal) } as const;
  };
}
