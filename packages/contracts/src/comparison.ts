import { z } from 'zod';
import { nextComparison, type reviewDecision } from './reviewContext.js';

type Decision = ReturnType<typeof reviewDecision>;
type Source = Parameters<typeof nextComparison>[1][number];
type Scope = {
  organization: string; workspace: string; claim: string; revision: number;
  employee: string; role: string; session: string; policy: string; enabled: boolean;
  decision: Decision; available: readonly Source[]; inspected: readonly Source[];
};
export const comparisonVersion = 'claims-comparison-v3';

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
  if (lines.length !== dates.length || new Set(lines).size !== lines.length ||
      lines.some(n => !Number.isSafeInteger(n) || n <= 0)) return;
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

// Manual and assisted review use the same ordered, dated line evidence.
export function comparisonEvidence(plan: Plan, facts: readonly Fact[]) {
  if (!facts.length || facts.length !== plan.lines.length ||
      new Set(facts.map(f => f.citation)).size !== facts.length) return;
  const byLine = new Map(facts.map(f => [f.line, f]));
  const lines: Array<Pick<Fact, 'line' | 'date' | 'citation'> & {next: Plan['next']['outcomes'][number]}> = [];
  for (const [index, line] of plan.lines.entries()) {
    const fact = byLine.get(line);
    if (!fact || fact.version !== plan.next.version || fact.date !== plan.dates[index] ||
        !fact.citation || fact.citation.trim() !== fact.citation || ![0, 1].includes(fact.matches)) return;
    lines.push({line, date:fact.date, citation:fact.citation, next:plan.next.outcomes[fact.matches === 1 ? 0 : 1]});
  }
  const mixed = lines.some(row => row.next !== lines[0]!.next);
  return {lines, mixed};
}

export function verifyComparison(plan: Plan, facts: readonly Fact[], response: unknown) {
  const parsed = result.safeParse(response);
  const evidence = comparisonEvidence(plan, facts);
  if (!parsed.success || !evidence || evidence.mixed) return;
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
  type Review = {kind:'MANUAL'; owner:Plan['owner']; lines:NonNullable<ReturnType<typeof comparisonEvidence>>['lines']}
    | {kind:'PROPOSAL'; proposal:NonNullable<ReturnType<typeof verifyComparison>>};
  const work = new Map<string, Promise<Review | undefined>>();
  function snapshot() {
    try { return planComparison(current()); }
    catch { return undefined; }
  }
  return async (
    read: (request: Pick<Plan, 'lines' | 'dates' | 'next'>) => Promise<readonly Fact[]>,
    analyze?: (task: Pick<Plan['next'], 'question' | 'outcomes'>) => Promise<unknown>,
  ) => {
    const plan = snapshot();
    if (!plan) {
      work.clear();
      return { kind: 'SKIP' } as const;
    }
    // Changing mode drops any pending proposal, even for identical evidence.
    const key = (analyze ? 'assisted/' : 'manual/') + plan.key;
    let pending = work.get(key);
    if (!pending) {
      work.clear();
      pending = Promise.resolve().then(async () => {
        const valid = () => work.get(key) === pending && snapshot()?.key === plan.key;
        if (!valid()) return;
        const { lines, dates, next } = plan;
        const facts = structuredClone(await read(structuredClone({ lines, dates, next })));
        if (!valid()) return;
        const evidence = comparisonEvidence(plan, facts);
        if (!evidence) return;
        const manual = {kind:'MANUAL', owner:plan.owner, lines:evidence.lines} as const;
        if (evidence.mixed || !analyze) return manual;
        try {
          const response = await analyze(structuredClone({ question: next.question, outcomes: next.outcomes }));
          const proposal = verifyComparison(plan, facts, response);
          if (proposal) return {kind:'PROPOSAL', proposal} as const;
        } catch {
          // The reader already verified these facts. Discard adapter errors and output.
        }
        return manual;
      }).catch(() => undefined);
      work.set(key, pending);
    }
    const proposal = await pending;
    if (work.get(key) !== pending || snapshot()?.key !== plan.key) {
      if (work.get(key) === pending) work.delete(key);
      return { kind: 'STALE' } as const;
    }
    if (!proposal) return { kind: 'MANUAL', owner: plan.owner } as const;
    return structuredClone(proposal);
  };
}
