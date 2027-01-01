import { remittanceInventory } from './remittance-inventory.mjs';
// Derive the review inventory from the same fictional inputs and policy as the regression suite.
import { readFileSync } from 'node:fs';
import { fixture } from '../packages/db/dist/fixture.js';
import { createHash } from 'node:crypto';
import { intakeChecks } from '@rez-claims/domain';
import { inspectFixtureBatch } from '@rez-claims/x12';
import { codingRoutes, intakeRoute, submissionTasks } from '@rez-claims/contracts';
import { submissionGate } from '@rez-claims/domain';
import { inspectTestSubmissions } from '@rez-claims/x12';
import { keys, instruction } from './analysis/guided.mjs';
import { testFiles } from './submission-fixtures.mjs';
import { library, policy, schedule } from './schedule-task-fixtures.mjs';

// Mutate parsed synthetic records, never the archived bytes or partner files.
export function intakeInventory() {
  const batch = '00000000-0000-4000-8000-000000000001';
  return ['professional', 'facility'].flatMap((scenario) => {
    const { envelope, companion } = JSON.parse(fixture(batch, scenario));
    const bytes = Buffer.from(envelope);
    const [received] = inspectFixtureBatch(bytes);
    const claim = {
      ...received,
      ...companion,
      source: { ...received.source, receiptId: batch, sha256: createHash('sha256').update(bytes).digest('hex') },
    };
    const prior = { ...claim, source: { ...claim.source, receiptId: '00000000-0000-4000-8000-000000000002' } };
    const edits = {
      PAYER_MISMATCH: { payerId: 'SYN-OTHER' },
      INVALID_FILING_INDICATOR: { filingIndicator: 'TEST' },
      INVALID_NPI_CHECKSUM: { billingNpi: '0000000000' },
      CHARGE_MISMATCH: { billedCents: claim.billedCents + 1 },
    };
    const cases = [
      ['Control', {}, [], []],
      ['Missing reference', { claimReference: '' }, [], ['INVALID_CLAIM']],
      ...Object.entries(edits).map(([reason, patch]) => [reason, patch, [], [reason]]),
      ['Combined edits', Object.assign({}, ...Object.values(edits)), [], Object.keys(edits)],
      ['Identical prior', {}, [prior], ['EXACT_DUPLICATE']],
      ['Different reference', { claimReference: 'SYN-NEW' }, [prior], ['POTENTIAL_DUPLICATE']],
    ];
    return cases.map(([name, patch, history, expected]) => {
      const { errors, holds } = intakeChecks({ ...claim, ...patch }, 'SYN-P', history);
      const reasons = [...errors, ...holds];
      if (JSON.stringify(reasons) !== JSON.stringify(expected))
        throw Error('Unexpected intake findings for ' + scenario + ' ' + name);
      const routes = reasons.map(reason => {
        const { owner, key } = intakeRoute(reason);
        if (instruction(key).owner !== owner) throw Error('Intake owner mismatch for ' + key);
        return key;
      });
      return {
        form: claim.type, name, reasons, routes,
        status: errors.length ? 'Rejected' : holds.length ? 'Held' : 'Passed intake',
        owners: [...new Set(routes.map(key => instruction(key).owner))],
      };
    });
  });
}

// These checks are service gates, separate from local Operations hold codes.
const blockers = {
  PROCESSING_DISABLED: [
    'Operations',
    'Employer flags and service scope',
    'Keep disabled pending authorization',
  ],
  GROUP_MISMATCH: ['Benefits', 'Submitted and enrolled groups', 'Verify the dated enrollment'],
  NON_ORIGINAL: [
    'Claims Review',
    'Original control and payment history',
    'Verify linkage and route prior exposure to Finance',
  ],
  INTAKE_REVIEW: [
    'Claims Review',
    'Archived 837 and edit findings',
    'Resolve the source edit and recheck',
  ],
  SPECIAL_REVIEW: [
    'Assigned team',
    'Ordered submission checks below',
    'Complete the outstanding source checks',
  ],
  SCHEDULE_MISMATCH: [
    'Pricing',
    'Version and signed source digest',
    'Obtain the assigned schedule',
  ],
  SCHEDULE_NOT_SIGNED: ['Pricing', 'Signature and status', 'Request signed terms'],
  SCHEDULE_NOT_EFFECTIVE: ['Pricing', 'Service date and rate interval', 'Request applicable terms'],
  LINE_REVIEW: ['Pricing', 'Date, service and units', 'Verify the line with Claims Review'],
  AMBIGUOUS_RATE: [
    'Pricing',
    'Competing entries and precedence',
    'Request written precedence and a corrected schedule',
  ],
  RATE_MISSING: [
    'Pricing',
    'Archived line and amendment',
    'Request dated terms and recheck on activation',
  ],
  SETTING_NOT_AUTHORIZED: [
    'Pricing',
    'Site, revenue and entry mapping',
    'Verify authorized mapping',
  ],
  METHOD_UNCONFIRMED: ['Pricing', 'Contract method and unit basis', 'Obtain written method'],
  AMOUNT_REVIEW: ['Pricing', 'Billed and computed amounts', 'Check units and contract limits'],
  ZERO_PAY_REVIEW: ['Pricing', 'Zero rate and plan rule', 'Verify the zero-payment provision'],
};
const workflows = JSON.parse(
  readFileSync(new URL('../docs/workflows/catalog.json', import.meta.url)),
);
const sources = {
  merchant: 'direct-test.mjs',
  recovery: 'recovery-handoff.test.mjs',
  enrollment: 'enrollment-drill.mjs',
  clock: 'service-clock-drill.mjs',
  audience: 'report-browser.mjs',
  certification: 'certification-drill.mjs',
  posting: '../apps/worker/tests/posting.test.ts',
  benefits: 'copay-browser.mjs',
  submission: 'submission.test.mjs',
  schedule: 'schedule-gates.test.mjs',
  managed: 'managed-processing.mjs',
};
const families = {
  merchant: 1750,
  recovery: 1755,
  enrollment: 1750,
  clock: 1804,
  audience: 1756,
  certification: 1805,
  posting: 1803,
  benefits: 1737,
  workspace: 1790,
  managed: 1790,
  schedule: 1736,
  submission: 1724,
  plan: 1787,
  rule: 1738,
  scenario: 1790,
  demo: 1757,
  local: 1742,
  ops: 1743,
  flow: 1742,
  roster: 1731,
  hold: 1738,
  followup: 1738,
  reply: 1738,
  site: 1733,
  intake: 1727,
  lookup: 1787,
  provision: 1737,
  support: 1738,
  investigation: 1790,
  review: 1742,
  edi: 1746,
  reference: 1730,
  patient: 1732,
  response: 1747,
  replay: 1725,
  ack: 1726,
  work: 1743,
  service: 1736,
};

export function inventory() {
  const claims = testFiles.flatMap(({ name, text }) =>
    inspectTestSubmissions(Buffer.from(text)).map((item, i) => {
      const plan = submissionTasks(item, library);
      const off = submissionGate(item, plan, null, null);
      const gate = submissionGate(item, plan, policy, schedule);
      if (off.reason !== 'PROCESSING_DISABLED' || off.paymentAllowed || gate.paymentAllowed)
        throw Error('Unexpected authority for ' + name);
      return {
        name: name + '#' + (i + 1),
        form: item.form,
        reason: gate.reason,
        status: gate.status,
        tasks: [plan.primary, ...plan.remaining].map((t) => t.key),
      };
    }),
  );
  const decisions = keys.map((key) => {
    const family = key.split('/')[0];
    const card = instruction(key);
    const examples = claims.filter((c) => c.tasks.includes(key)).map((c) => c.name);
    if (!Object.hasOwn(families, family) || (family === 'submission' && !examples.length))
      throw Error('Missing scenario mapping for ' + key);
    const correspondence = ['workspace/EMPLOYER_INQUIRY','workspace/CONFIGURE_MAILBOX','workspace/REVIEW_RECEIPT','workspace/SAVE_CONTACT_DRAFT','workspace/RECORD_SECURE_REQUEST','workspace/SUBMIT_TEST_REQUEST'].includes(key);
    const coding =
      ['workspace/CODING_REPLY', 'workspace/CLOSE_REQUEST'].includes(key) ||
      codingRoutes.some((route) => key === 'schedule/' + route);
    const matches = workflows.filter((w) => w.coverage.includes(key));
    if (matches.length !== 1) throw Error('Expected one workflow for ' + key);
    const [workflow] = matches;
    return {
      key,
      ...card,
      examples,
      workflow,
      ticket: correspondence ? 1804 : key === 'workspace/CONFIRM_POSTING' ? 1802 : key === 'schedule/CONFIRM_PROVIDER' ? 1731 : ['review/EXPORT_REVIEW_HISTORY','posting/EXPORT_AUDIT'].includes(key) ? 1721 : coding ? 1801 : families[family],
      suite: key === 'workspace/EMPLOYER_INQUIRY' ? 'provider-review-browser.mjs' : correspondence ? sources.managed : key === 'workspace/CONFIRM_POSTING' ? 'schedule-inbox-browser.mjs' : key === 'schedule/CONFIRM_PROVIDER' ? 'provider-review-browser.mjs' : key === 'review/EXPORT_REVIEW_HISTORY' ? 'investigation-drill.mjs' : key === 'posting/EXPORT_AUDIT' ? 'posting-followup.mjs' : coding ? sources.managed : (sources[family] ?? 'guided.test.mjs'),
    };
  });
  return { claims, decisions, blockers, intake: intakeInventory(), remittances: remittanceInventory() };
}

export function renderInventory() {
  const { claims, decisions, intake, remittances } = inventory();
  const table = (headers, rows) =>
    [headers, headers.map(() => '---'), ...rows]
      .map((row) => '| ' + row.map((v) => String(v).replaceAll('|', '&#124;')).join(' | ') + ' |')
      .join('\n');
  const lines = [
    '# Claims scenario inventory',
    '',
    'Generated by `npm run inventory` after build. Update the [decision table](GUIDED_ASSISTANCE.md) and executable fixtures before regenerating. The guided regression checks every decision with assistance disabled, interrupted and enabled. A comparison is optional and never grants authority. Human and check rows use the manual route. Demo stays isolated.',
    '',
    '## 837 test profile',
    '',
    'All inputs default to disabled. The isolated profile below allows comparison only. Disabled indicates a closed processing gate. Unsupported inputs require scope review. Held cases need the listed source or policy check. A comparison still requires employee review. No fixture authorizes payment.',
    '',
    table(
      ['File and ordinal', 'Form', 'Test result', 'Reason', 'Ordered checks'],
      claims.map((c) => [
        c.name,
        c.form,
        c.tasks.includes('submission/unsupported')
          ? 'Unsupported'
          : c.reason === 'PROCESSING_DISABLED'
            ? 'Disabled'
            : c.status === 'HELD'
              ? 'Held'
              : 'Comparison',
        c.reason,
        c.tasks.map((k) => k.slice('submission/'.length)).join(', '),
      ]),
    ),
    '',
    '## Intake checks · RP-1727 and RP-1790',
    '',
    'The [intake drill](../scripts/scenario-inventory.mjs) changes one parsed synthetic field at a time and also checks combined failures. These are checks before pricing. Passing intake grants no payment authority. Rejected claims require source review. Possible duplicates stay on hold for encounter comparison. The decision rows below list evidence and manual alternatives.',
    '',
    table(
      ['Form', 'Parsed example', 'Result', 'Review owner', 'Decision keys'],
      intake.map(r => [r.form, r.name, r.status, r.owners.join(', ') || '—', r.routes.join(', ') || '—']),
    ),
    '',
    '## 835 generation · RP-1746 and RP-1790',
    '',
    'The [generation drill](../scripts/remittance-inventory.mjs) uses synthetic inputs for each source form. Every error blocks generation. Continue manually with the listed role. No case permits payment or publication. Check [delivery](../apps/worker/tests/testDelivery.test.ts), response decisions below and [posting](../apps/worker/tests/posting.test.ts) separately.',
    '',
    table(
      ['Source', 'Case', 'Result', 'Owner', 'Manual next check'],
      remittances.map((r) => [r.form, r.name, r.result, r.owner, r.next]),
    ),
    '',
    '## Schedule holds · RP-1736 and RP-1790',
    '',
    'See [gate tests](../scripts/schedule-gates.test.mjs) and the [schedule workflow](workflows/schedule-gates.md). Competing terms require written precedence. An applicable amendment alone cannot select a winner. Continue manually unless a separate authorized comparison is available.',
    '',
    table(
      ['Service reason', 'Review team', 'Source', 'Manual follow-up'],
      Object.entries(blockers).map(([k, v]) => [k, ...v]),
    ),
    '',
    '## Decision coverage',
    '',
    'Each row identifies the review owner and suggested check. The service validates any action. The regression column links to the applicable drill or instruction test. A decision-only test does not prove an end-to-end workflow. Use the [scope map](SCOPE_LANES.md) for remaining approvals and external dependencies.',
    '',
  ];
  for (const family of Object.keys(families)) {
    const group = decisions.filter((d) => d.key.startsWith(family + '/'));
    if (!group.length) throw Error('Unused decision family ' + family);
    lines.push(
      '### ' + family + ' · ' + [...new Set(group.map((d) => 'RP-' + d.ticket))].join(', '),
      '',
      table(
        [
          'Decision',
          'Owner',
          'Evidence',
          'Manual next check',
          'If unresolved',
          'Method',
          'Regression',
        ],
        group.map((d) => [
          '[' + d.key + '](../' + d.workflow.file + ')',
          d.owner,
          d.evidence.join(', '),
          d.next,
          d.missing,
          d.method,
          '[' + (d.examples.join(', ') || d.key) + '](../scripts/' + d.suite + ')',
        ]),
      ),
      '',
    );
  }
  return lines.join('\n');
}
