// Every comparison uses fixed fictional evidence. Keep raw files and caller text out.
import { isDeepStrictEqual } from 'node:util';
import { guide, instruction, evaluate } from './guided.mjs';
import { runAnalysis } from './framework.mjs';

const examples = [
  [
    'plan/propose',
    'SUPPORTS',
    'Section A includes VISIT in the related service from April through June.',
    'Plan A is active all year for this enrollment.',
    'VISIT was submitted in May under plan A.',
  ],
  [
    'followup/verify_site',
    'CONFLICT',
    'Service occurred at the east campus on April 10.',
    'The east campus affiliation ended on March 31.',
  ],
  [
    'scenario/possible-duplicate',
    'INSUFFICIENT',
    'Same date and service as a prior receipt.',
    'The earlier receipt does not identify a distinct visit.',
    'No correction reference was supplied.',
  ],
  [
    'scenario/ineligible',
    'CONFLICT',
    'The service occurred in April.',
    'Enrollment covers April.',
    'The employer was active but the engagement condition failed.',
  ],
  [
    'scenario/unknown-provider',
    'SUPPORTS',
    'The submission identifies synthetic provider A.',
    'The service occurred in April.',
    'The replacement roster adds a single provider A entry covering March through June.',
  ],
  [
    'scenario/unlisted',
    'INSUFFICIENT',
    'The submission includes LAB.',
    'The submitted modifier is SYNM.',
    'The schedule covers LAB without modifiers. No amendment addresses SYNM.',
  ],
  [
    'hold/AMBIGUOUS_CODE_MATCH',
    'INSUFFICIENT',
    'Two same-priority entries match the code and setting.',
    'No tie-breaking rule is documented.',
  ],
  [
    'scenario/below-rate',
    'INSUFFICIENT',
    'The submitted charge is below the listed rate.',
    'The allowance is recorded for this date.',
    'The response omits the governing lower-charge term.',
  ],
  [
    'rule/CLARIFY',
    'CONFLICT',
    'Two sections apply for the entire year with opposing provisions.',
    'The response cites both and does not resolve precedence.',
  ],
  [
    'lookup/Missing provision',
    'SUPPORTS',
    'Plan A is effective for April but has no published VISIT provision.',
    'The April service is VISIT.',
    'A dated Plan A amendment names VISIT in section B for April and requires a related visit check.',
  ],
  [
    'rule/CORRECT',
    'CONFLICT',
    'The earlier reference identifies section A.',
    'The dated correction identifies section B for the same service and period.',
  ],
  [
    'provision/BUNDLE',
    'INSUFFICIENT',
    'A visit occurred on the same day.',
    'The written provision requires explicit inclusion and no inclusion record was supplied.',
  ],
  [
    'provision/EXCLUSION',
    'CONFLICT',
    'The general exclusion applies to the service.',
    'A written exception includes this setting for the service date.',
  ],
  [
    'support/PRICE_REVIEW',
    'CONFLICT',
    'The response states a positive allowance.',
    'The matched entry calculated zero.',
    'The approved contract specifies a positive rate for this code and setting.',
  ],
  [
    'ops/review_rejection',
    'CONFLICT',
    'The 999 references group A.',
    'The published remittance belongs to group B.',
    'The rejection identifies group A only.',
  ],
  [
    'local/settle',
    'CONFLICT',
    'The bank confirmation names trace B.',
    'The payment uses trace A.',
    'The amount matches but the trace differs.',
  ],
  [
    'service/DATE',
    'CONFLICT',
    'The response lists a different service date.',
    'The submitted line is dated April 10.',
    'The calculation used April 10.',
  ],
];
const byQuestion = new Map(
  examples.map(([key, finding, ...facts]) => [instruction(key).question, { finding, facts }]),
);

function fixture(key, variant) {
  if (variant === 'signed' && key === 'hold/CODE_NOT_ON_SCHEDULE')
    return {
      finding: 'SUPPORTS',
      facts: [
        'The April 10 service is LAB at the office.',
        'The only modifier is SYNM.',
        'An authorized amendment effective April 1 through April 30 explicitly covers office LAB with SYNM.',
      ],
    };
  if (variant !== undefined) throw Error('Unsupported fixture');
  return byQuestion.get(instruction(key).question);
}

export function exampleTask(key, input, variant) {
  const decision = guide(key, input);
  if (decision.kind !== 'COMPARE') return;
  const { task } = decision;
  const example = fixture(key, variant);
  if (!example || example.facts.length !== task.sources.length)
    throw Error('Missing synthetic comparison ' + key);
  const slots = task.sources.map((s) => s.slot);
  const field = { type: 'array', items: { type: 'integer', enum: slots } };
  return {
    version: 'guided-claims-v1',
    instructions: task.instructions,
    evidence: {
      question: task.question,
      sources: task.sources.map(({ slot, label }, i) => ({ slot, label, fact: example.facts[i] })),
    },
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['finding', 'citations', 'gaps'],
      properties: {
        finding: { type: 'string', enum: ['SUPPORTS', 'CONFLICT', 'INSUFFICIENT'] },
        citations: field,
        gaps: field,
      },
    },
  };
}

// Only injected test doubles are used by the suite. Recheck the current decision
// after completion. The independent fixture verdict is never included in the prompt.
export async function rehearse(key, snapshot, provider, timeout = 1000, variant, signal) {
  const initial = structuredClone(snapshot());
  const task = exampleTask(key, initial.state, variant);
  if (!task) return guide(key, initial.state);
  let answer;
  try {
    answer = await runAnalysis(provider, task, timeout, (value) => value, signal);
  } catch {
    signal?.throwIfAborted();
    // Even transport failure needs fresh authorization before returning manual work.
  }
  const current = snapshot();
  // The scope, grant, evidence identifiers and policy are local snapshot fields.
  // Only the fixed fictional task above crosses the adapter boundary.
  if (!isDeepStrictEqual(initial, current)) return { kind: 'REFRESH' };
  const expected = fixture(key, variant).finding;
  if (
    answer?.finding !== expected ||
    (expected === 'INSUFFICIENT' &&
      (answer.gaps?.length !== 1 || answer.gaps[0] !== instruction(key).evidence.length))
  )
    return guide(key, { ...current.state, enabled: false });
  return evaluate(key, current.state, answer);
}
