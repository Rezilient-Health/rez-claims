import { documentedHolds, HoldChecks, Roster, parseCanonicalClaim } from '@rez-claims/contracts';
import { syntheticAdvisor } from './advice.js';
import { priceLocal } from './localPricing.js';
import { reviewGate } from './reviewGate.js';
import { reviewPreflight } from './reviewPolicy.js';
import { scheduleHold } from './scheduleReadiness.js';

type Reason = (typeof documentedHolds)[number];
const id = '00000000-0000-4000-8000-000000000000';

async function detect(reason: Reason | null) {
  const period = { start: '2026-01-01', end: '2026-12-31' };
  const snapshot = {
    id,
    sourceHash: 'a'.repeat(64),
    records: Roster.parse({
      members: [
        {
          member: 'SYN-M',
          employer: 'SYN-E',
          engaged: 'Y',
          raleigh: 'Y',
          ...period,
          ...(reason === 'NOT_ELIGIBLE_ON_DOS' ? { end: '2026-03-31' } : {}),
        },
      ],
      employers: [{ employer: 'SYN-E', ...period }],
      providers: [
        {
          provider: 'SYN-P',
          npi: '0000000006',
          ...period,
          ...(reason === 'PROVIDER_NOT_ON_LIST' ? { end: '2026-03-31' } : {}),
        },
      ],
    }),
  };
  const billType =
    reason === 'INPATIENT_METHOD_UNSET' ? '11X' : reason === 'UNSUPPORTED_BILL_TYPE' ? '99X' : null;
  const billedCents = reason === 'BILLED_LESS_THAN_ALLOWED' ? 49 : 100;
  const claim = parseCanonicalClaim({
    source: {
      receiptId: id,
      sha256: 'a'.repeat(64),
      interchange: 'I',
      group: 'G',
      transaction: 'T',
      version: 'TEST',
      claimSegment: 6,
    },
    type: billType ? '837I' : '837P',
    billType,
    claimReference: 'SYN-A',
    memberId: reason === 'MEMBER_NOT_FOUND' ? 'SYN-X' : 'SYN-M',
    billingNpi: '0000000006',
    payerId: 'SYN-P',
    filingIndicator: 'CI',
    billedCents,
    lines: [
      {
        lineNo: 1,
        sourceSegment: 8,
        codeSystem: 'SYN',
        code: reason === 'CODE_NOT_ON_SCHEDULE' ? 'UNKNOWN' : 'VISIT',
        modifiers: [],
        revenueCode: billType ? '0001' : null,
        serviceDate: '2026-04-01',
        billedCents,
        units: '1',
      },
    ],
  });
  const entry = {
    entry_id: 'SYN-A',
    code_system: 'SYN',
    code_start: 'VISIT',
    code_end: 'VISIT',
    setting: 'PROFESSIONAL',
    basis: 'PER_UNIT',
    rate_cents: 50,
    percent_bps: null,
    modifiers: [],
  };
  const prior = reason === 'POTENTIAL_DUPLICATE' ? [{ ...claim, claimReference: 'SYN-B' }] : [];
  const gate = (hold: string | null, adjustment?: number) => {
    const result = reviewGate({
      claim,
      prior,
      snapshot,
      employerId: 'SYN-E',
      expectedPayer: 'SYN-P',
      pricingHolds: hold ? [hold] : [],
      ...(adjustment === undefined
        ? {}
        : {
            amounts: {
              id: claim.claimReference,
              billed: billedCents,
              paid: 50,
              lines: [{ billed: billedCents, paid: 50, adjustments: [adjustment] }],
            },
          }),
    });
    if (result.route !== 'MANUAL_REVIEW') throw Error('CHECK_INTAKE');
    return result.holds;
  };
  if (reason === 'SCHEDULE_NOT_SIGNED')
    return gate(
      scheduleHold(
        {
          status: 'PROPOSED',
          signedBy: null,
          effectiveFrom: period.start,
          effectiveThrough: period.end,
        },
        claim.lines.map((l) => l.serviceDate),
      ),
    );
  if (reason === 'BALANCE_ERROR') return gate(null, 49);
  if (reason === 'AI_LOW_CONFIDENCE' || reason === 'AI_DISAGREES') {
    const disagree = reason === 'AI_DISAGREES';
    const advise = syntheticAdvisor(
      { timeoutMs: 100, attempts: 1, maxTokens: 20, tokenBudget: 20 },
      async () => ({
        value: {
          purpose: 'check',
          agree: !disagree,
          confidence: disagree ? 'high' : 'medium',
          discrepancies: disagree ? ['mismatch'] : [],
        },
        tokens: 5,
      }),
      () => {},
    );
    const result = await advise('synthetic_only', {
      purpose: 'check',
      line: { code: 'VISIT', setting: 'PROFESSIONAL', modifiers: [] },
      entry: { entryId: 'SYN-A', codeStart: 'VISIT', codeEnd: 'VISIT', setting: 'PROFESSIONAL', modifiers: [] },
      billed: 100,
      paid: 50,
    });
    return gate(result.hold ?? null, 50);
  }
  return priceLocal(claim, prior, snapshot, {
    id,
    effective_from: new Date(period.start),
    effective_through: new Date(period.end),
    entries: reason === 'AMBIGUOUS_CODE_MATCH' ? [entry, { ...entry, entry_id: 'SYN-B' }] : [entry],
  }).holds;
}

// Isolate one reason on an otherwise approvable task. A second hold or an
// authorization error must never make a broken rule look successful.
async function blocked(holds: readonly string[]) {
  try {
    await reviewPreflight(
      {
        async verifyBearer() {
          return id;
        },
        async grant() {
          return { actorId: id, employerId: id, role: 'reviewer' };
        },
      },
      'Bearer fixture',
      { id, employerId: id, revision: 1, open: true, balanced: true, priced: true, holds },
      { taskId: id, revision: 1, action: 'approve_as_priced' },
    );
    return false;
  } catch (error) {
    if (error instanceof Error && error.message === 'REVIEW_BLOCKED') return true;
    throw error;
  }
}
export async function runHoldChecks() {
  const control = await detect(null);
  const checks = await Promise.all(
    documentedHolds.map(async (code) => {
      const holds = await detect(code);
      const detected = holds.includes(code);
      return {
        code,
        detected,
        approvalBlocked: detected && (await blocked(holds.filter((h) => h === code))),
      };
    }),
  );
  return HoldChecks.parse({
    controlPassed: control.length === 0 && !(await blocked(control)),
    checks,
  });
}
