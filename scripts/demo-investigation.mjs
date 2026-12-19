// Offline authoring only. Never supply file contents, claim fields or user prompts.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  constants,
  openSync,
  closeSync,
  fstatSync,
  writeFileSync,
  renameSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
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
  .refine((v) => v.split(/ +/).length < 20)
  .refine(
    (v) =>
      !/\b(?:credentials?|passwords?|secrets?|tokens?|browser|emails?|upload|download|send|contact|call|delete|execute|install|website|external|unrelated|payroll|bank|wire|transfer|diagnose|prescribe|treatment|login|account access)\b/i.test(
        v,
      ),
  )
  .refine(
    (v) =>
      !/(approv|reject|denial|deny|denied|release|override|ignore|https?|authorize|bypass|disburse|waive|finalize|\bpay\b|clear (the )?hold)/i.test(
        v,
      ),
  );
const note = z.strictObject({
  question: sentence.regex(
    /^(?:Do|Does|Did|Is|Are|Was|Were|What|Which|How|Can|Has|Have) [^.?]+\?$/,
  ),
  check: sentence
    .regex(
      /\b(?:claim|encounter|submissions?|service|provider|coverage|roster|eligibility|billed|allowance|amounts?|totals?|adjustments?|charges?|rules?|schedule|pricing|rates?|codes?|modifiers?|deductible|units?)\b/i,
    )
    .regex(/^(?:Compare|Review|Check|Verify|Recalculate|Confirm|Inspect|Trace|Match) [^.?]+\.$/),
  escalate: sentence.regex(/^Seek specialist review if [^.?]+\.$/),
});
export const schema = z.strictObject(
  Object.fromEntries(Object.keys(scenarios).map((k) => [k, note])),
);

const hash = (value) => createHash('sha256').update(value).digest('hex');
const maxBytes = 16384;
function readGuide(file) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > maxBytes) throw Error();
    return schema.parse(JSON.parse(readFileSync(fd, 'utf8')));
  } finally {
    closeSync(fd);
  }
}

export function generateGuides(run = execFileSync, audit = () => {}) {
  const started = Date.now();
  const version = 'codex-guides-v3';
  const prompt =
    'For each fictional claim issue below, draft a concise reviewer investigation. Stay within the supplied claims issue. Name the relevant claims evidence in each check. Never request other records, external contact, access changes, medical advice or tools. Return only a JSON object keyed by the supplied issue names. Each value must have exactly three plain English strings named question (a question to investigate), check (specific evidence to compare), escalate (what unresolved condition warrants specialist review). Each string under twenty words. Write a single question ending with a question mark. Begin the check with Compare, Review, Check, Verify or Recalculate. Begin escalation with Seek specialist review if. End each instruction with one period. Use only letters, spaces, periods, commas, question marks, hyphens and apostrophes. Do not invent facts, codes, rates or policies. No decisions, approvals, denials, payment or release instructions. ' +
    JSON.stringify(scenarios);
  const input = 'Use only this synthetic prompt. Do not use tools or access files. ' + prompt;
  let root,
    outputHash = null,
    outcome = 'SETUP_FAILED';
  const model = process.env.CLAIMS_CLI_MODEL;
  try {
    if (model && !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(model)) throw Error();
    root = mkdtempSync(join(tmpdir(), 'rez-guides-'));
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
    outcome = 'CLI_FAILED';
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
        ...(model ? ['--model', model] : []),
        '-',
      ],
      {
        cwd: root,
        input,
        killSignal: 'SIGKILL',
        timeout: 120000,
        env,
        stdio: ['pipe', 'ignore', 'ignore'],
      },
    );
    outcome = 'INVALID_GUIDES';
    const guides = readGuide(output);
    outputHash = hash(JSON.stringify(guides));
    outcome = 'VALIDATED';
    return guides;
  } catch (error) {
    if (outcome === 'CLI_FAILED' && error?.code === 'ETIMEDOUT') outcome = 'TIMEOUT';
    throw Error(outcome);
  } finally {
    if (root) rmSync(root, { recursive: true, force: true });
    audit({
      purpose: 'synthetic_investigation_guides',
      version,
      inputHash: hash(input),
      outputHash,
      latencyMs: Math.max(0, Date.now() - started),
      outcome,
    });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = new URL('../apps/web/src/investigationNotes.json', import.meta.url);
  const draft = new URL(file.href + '.' + randomUUID() + '.tmp');
  try {
    const checked = generateGuides(execFileSync, (event) => console.log(JSON.stringify(event)));
    writeFileSync(draft, JSON.stringify(checked, null, 2) + '\n', { flag: 'wx' });
    renameSync(draft, file);
    console.log('Validated synthetic investigation topics', Object.keys(checked).length);
  } catch {
    console.error('Guide refresh failed. Existing investigation guides are unchanged.');
    process.exitCode = 1;
  } finally {
    rmSync(draft, { force: true });
  }
}
