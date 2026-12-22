import { z } from 'zod';

type DecisionCard = Readonly<{
  owner: string;
  method: 'Compare' | 'Human' | 'Check';
  evidence: readonly string[];
  question: string;
  next: string;
  missing: string;
}>;

const state = z.strictObject({
  authorized: z.boolean(),
  current: z.boolean(),
  pending: z.boolean(),
  facts: z.array(z.enum(['confirmed', 'missing', 'conflict', 'interpret', 'absent'])),
});

export type DecisionInput = z.infer<typeof state>;

// The workflow is independent of the assistant. Only the caller can offer an
// optional comparison. A suggestion never changes the authorized human task.
export function decisionLibrary(text: string) {
  const table = text.split('## Decision table')[1]!.split('## Run the scenarios')[0]!;
  const cards = new Map<string, DecisionCard>();
  for (const row of table.split('\n').filter((s) => /^\| [a-z]+\//.test(s))) {
    const [names, owner, method, evidence, question, next, missing] = z
      .tuple([
        z.string(),
        z.enum([
          'Admin',
          'Benefits',
          'Claims Review',
          'Operations',
          'Pricing',
          'Finance',
          'Specialist',
        ]),
        z.enum(['Compare', 'Human', 'Check']),
        z.string().min(3),
        z.string().endsWith('?'),
        z.string().min(5),
        z.string().min(5),
      ])
      .parse(
        row
          .slice(1, -1)
          .split('|')
          .map((s) => s.trim()),
      );
    for (const name of names.split(', ')) {
      if (cards.has(name)) throw Error('Duplicate instruction ' + name);
      cards.set(
        name,
        Object.freeze({
          owner,
          method,
          evidence: Object.freeze(evidence.split(', ')),
          question,
          next,
          missing,
        }),
      );
    }
  }
  const keys = [...cards.keys()];
  function instruction(key: string) {
    const card = cards.get(key);
    if (!card) throw Error('Unsupported investigation');
    return card;
  }

  function decide(key: string, input: DecisionInput) {
    const card = instruction(key);
    const s = state.parse(input);
    if (!s.authorized) return { kind: 'WAIT_FOR_OWNER' };
    if (!s.current) return { kind: 'REFRESH' };
    if (s.facts.length !== card.evidence.length) throw Error('Incomplete source inventory');
    const { owner, missing, next, evidence, question, method } = card;
    const hold = (kind: string, action: string) => ({ kind, owner, action, question });
    if (key.startsWith('demo/')) return hold('DEMO', 'Use the scripted walkthrough only');
    if (
      key === 'rule/NO_RULE' ||
      key === 'lookup/No governing rule' ||
      (key === 'lookup/Missing provision' && s.facts.at(-1) === 'absent')
    ) {
      const policy = instruction('lookup/No governing rule');
      return {
        kind: 'MANUAL_POLICY',
        owner: policy.owner,
        action: policy.next,
        question: policy.question,
      };
    }
    if (s.facts.includes('absent')) return hold('MANUAL_REVIEW', missing);
    if (s.pending) return hold('WAIT_FOR_REPLY', 'Review the outstanding request');
    const gaps = evidence.filter((_, i) => s.facts[i] === 'missing');
    if (gaps.length) return { ...hold('NEEDS_EVIDENCE', missing), gaps };
    if (s.facts.includes('conflict')) return hold('CONFLICT', missing);
    if (!s.facts.includes('interpret'))
      return hold(method === 'Human' ? 'HUMAN_REVIEW' : 'REVIEW', next);

    const manual = 'Compare ' + evidence.join(' · ') + '. ' + question;
    return { ...hold('MANUAL_REVIEW', manual), canCompare: method === 'Compare', evidence };
  }
  return { instruction, keys, decide };
}

// Reviewers can always enter written evidence directly. A lookup result only
// prioritizes an existing option. It cannot create, confirm or sign a command.
export function planResponseTask(status: string) {
  switch (status) {
    case 'Matched':
      return { step: 'MATCH', label: 'Review matched rule' } as const;
    case 'Missing enrollment':
    case 'Group conflict':
    case 'Ambiguous enrollment':
      return {
        step: 'CLARIFY',
        reason: 'ENROLLMENT',
        label: 'Prepare enrollment request',
      } as const;
    case 'Conflicting provisions':
      return { step: 'CLARIFY', reason: 'CONFLICT', label: 'Prepare clarification' } as const;
    case 'Missing provision':
    case 'Missing version':
      return { step: 'DRAFT', label: 'Enter written provision' } as const;
    default:
      return { step: 'REFRESH', label: 'Retry lookup' } as const;
  }
}
