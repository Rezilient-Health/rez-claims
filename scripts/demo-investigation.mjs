// Offline authoring only. Never supply file contents, claim fields or user prompts.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { writeFileSync, renameSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { z } from 'zod';
import { pathToFileURL } from 'node:url';

const scenarios = {
  POTENTIAL_DUPLICATE:
    'Another submission shares the member, service date and provider. Determine whether these are separate encounters.',
  NOT_ELIGIBLE_ON_DOS:
    'Coverage on the date of service needs verification against a dated eligibility roster.',
  PROVIDER_NOT_ON_LIST: 'The billing provider has no effective roster match.',
  CODE_NOT_ON_SCHEDULE: 'No applicable schedule entry was found for the service.',
  MANUAL_REVIEW: 'Routine second review of service lines. No specific discrepancy established.',
  BILLED_LESS_THAN_ALLOWED:
    'The billed amount falls below the contracted allowance and the applicable policy is unresolved.',
  ZERO_PAY_REVIEW: 'The proposed payment is zero and the reason needs verification.',
  AMBIGUOUS_CODE_MATCH: 'Two applicable pricing rules tie.',
  BALANCE_ERROR: 'The financial totals do not reconcile.',
};
const sentence = z
  .string()
  .trim()
  .min(12)
  .max(220)
  .regex(/^[a-zA-Z .,?'-]+$/)
  .refine(
    (v) => !/(approve|reject|deny|release|pay the|override|ignore|clear the hold|https?)/i.test(v),
  );
const note = z.strictObject({ question: sentence, check: sentence, escalate: sentence });
export const schema = z.strictObject(
  Object.fromEntries(Object.keys(scenarios).map((k) => [k, note])),
);

export function generateGuides(run = execFileSync) {
  const prompt =
    'For each fictional claim issue below, draft a concise reviewer investigation. Return only a JSON object keyed by the supplied issue names. Each value must have exactly three plain English strings named question (a question to investigate), check (specific evidence to compare), escalate (what unresolved condition warrants specialist review). Each string under twenty words. Use only letters, spaces, periods, commas, question marks, hyphens and apostrophes. Do not invent facts, codes, rates or policies. No decisions, approvals, denials, payment or release instructions. ' +
    JSON.stringify(scenarios);
  const root = mkdtempSync(join(tmpdir(), 'rez-guides-'));
  try {
    const shape = join(root, 'schema.json');
    const output = join(root, 'guides.json');
    const fields = z.strictObject({
      question: z.string(),
      check: z.string(),
      escalate: z.string(),
    });
    const format = z.strictObject(
      Object.fromEntries(Object.keys(scenarios).map((k) => [k, fields])),
    );
    writeFileSync(shape, JSON.stringify(z.toJSONSchema(format)));
    const env = Object.fromEntries(
      ['PATH', 'HOME', 'CODEX_HOME', 'TMPDIR', 'USER', 'LANG'].flatMap((k) =>
        process.env[k] ? [[k, process.env[k]]] : [],
      ),
    );
    run(
      'codex',
      [
        'exec',
        '--ephemeral',
        '--ignore-user-config',
        '--skip-git-repo-check',
        '--sandbox',
        'read-only',
        '--disable',
        'shell_tool',
        '--output-schema',
        shape,
        '--output-last-message',
        output,
        ...(process.env.CLAIMS_CLI_MODEL ? ['--model', process.env.CLAIMS_CLI_MODEL] : []),
        '-',
      ],
      {
        cwd: root,
        input: 'Use only this synthetic prompt. Do not use tools or access files. ' + prompt,
        timeout: 120000,
        env,
        stdio: ['pipe', 'ignore', 'pipe'],
      },
    );
    return schema.parse(JSON.parse(readFileSync(output, 'utf8')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const checked = generateGuides();
  const file = new URL('../apps/web/src/investigationNotes.json', import.meta.url);
  const draft = new URL(file.href + '.tmp');
  writeFileSync(draft, JSON.stringify(checked, null, 2) + '\n');
  renameSync(draft, file);
  console.log('Validated synthetic investigation topics', Object.keys(checked).length);
}
