// Read-only diagnostics. Run with node scripts/orchestration-audit.mjs after building the workspaces.
// These observations intentionally do not assert that current gaps are correct behavior.
import { resolvePlan } from '@rez-claims/domain';
import {
  reviewDecision,
  investigationDraft,
  documentedHolds,
  LocalCommand,
} from '@rez-claims/contracts';
import { checkEligibility } from '../packages/domain/dist/eligibility.js';
import { localLine } from '../packages/domain/dist/localPricing.js';
const date = '2026-04-10',
  period = { start: '2026-01-01', end: '2026-12-31' };
const submitted = [{ lineNo: 1, serviceDate: date }];
const keys = [
  ...documentedHolds,
  'ZERO_PAY_REVIEW',
  'SCHEDULE_NOT_EFFECTIVE',
  'UNSUPPORTED_RATE_OR_UNITS',
  'PRICING_REQUIRED',
];
console.log(
  'Standalone templates',
  keys.filter((k) => investigationDraft([k], false, null)),
  'out of',
  keys.length,
);
for (const change of [
  { engaged: 'N' },
  { raleigh: 'N' },
  { employer: 'SYN-OTHER' },
  { end: '2026-03-10' },
  {},
]) {
  const records = {
    members: [
      { ...period, member: 'SYN-M', employer: 'SYN-E', engaged: 'Y', raleigh: 'Y', ...change },
    ],
    employers: [{ ...period, employer: 'SYN-E' }],
    providers: [{ ...period, npi: '0000000006' }],
  };
  const { evidence, holds } = checkEligibility(
    { records },
    { serviceDates: [date], memberId: 'SYN-M', employerId: 'SYN-E', billingNpi: '0000000006' },
  );
  const l = localLine(
    { type: '837P' },
    {
      ...submitted[0],
      code: 'VISIT',
      codeSystem: 'SYN',
      units: Object.keys(change).length ? '1' : '1000000000',
      modifiers: [],
      billedCents: 30000,
    },
    {
      effective_from: new Date(period.start),
      effective_through: new Date(period.end),
      entries: [
        {
          entry_id: 'SYN-1',
          code_start: 'VISIT',
          code_end: 'VISIT',
          code_system: 'SYN',
          setting: 'PROFESSIONAL',
          modifiers: [],
          basis: 'PER_UNIT',
          rate_cents: Object.keys(change).length ? 100 : 10000000,
        },
      ],
    },
  );
  const reasons = l.hold ? [l.hold, 'PRICING_REQUIRED'] : holds;
  const d = reviewDecision({
    submitted,
    reasons,
    review: {
      lines: [l],
      roster: 'SYN-R',
      schedule: 'SYN-S',
      evidence,
      total: l.paid,
      eligible: !holds.length,
    },
    authorized: true,
    blocked: false,
    hasWork: false,
    owner: null,
    escalated: false,
    pricingReturned: false,
  });
  console.log(Object.keys(change)[0] ?? 'large product', reasons, d.kind, d.evidence?.lines);
}
const command = {
  action: 'review_update',
  id: crypto.randomUUID(),
  version: 1,
  ...investigationDraft(['PROVIDER_NOT_ON_LIST'], false, null),
  investigation: {
    source: 'a'.repeat(64),
    roster: crypto.randomUUID(),
    schedule: crypto.randomUUID(),
  },
};
console.log(
  'Assisted referral contract without reviewId',
  LocalCommand.safeParse(command).success,
  'with reviewId',
  LocalCommand.safeParse({ ...command, reviewId: crypto.randomUUID() }).success,
);

const asOf = '2026-04-11T00:00:00Z';
const enrollment = {
  ...period,
  personId: 'SYN-PERSON',
  plan: 'SYN-PLAN',
  group: 'SYN-G',
  recordedAt: asOf,
};
function published(version, start, service = 'ZERO') {
  const request = crypto.randomUUID();
  const event = {
    request,
    version,
    at: asOf,
    actor: 'sandbox',
    claim: null,
    batch: null,
    revision: null,
    line: {
      group: enrollment.group,
      service,
      reference: {
        plan: enrollment.plan,
        section: 'B',
        version: 'V' + version,
        kind: 'BUNDLE',
        start,
        end: period.end,
      },
    },
  };
  return [
    { ...event, id: request, action: 'propose' },
    { ...event, id: crypto.randomUUID(), action: 'publish' },
  ];
}
const first = published(1, period.start);
for (const [name, events, coverage] of [
  ['empty', first, []],
  ['overlap', first, [enrollment, { ...enrollment, plan: 'SYN-OTHER' }]],
  ['unpublished', first.slice(0, 1), [enrollment]],
  ['different service', published(1, period.start, 'VISIT'), [enrollment]],
  ['competing periods', [...first, ...published(2, '2026-03-01')], [enrollment]],
  ['applicable', first, [enrollment]],
]) {
  const { status } = resolvePlan(events, coverage, {
    personId: enrollment.personId,
    date,
    asOf,
    service: 'ZERO',
  });
  console.log(name, status);
}
