import { accumulatorIssue } from './accumulatorEvidence.js';
import { singleZeroService, type LocalReview } from './localRun.js';
import { beyondRoster, investigationDraft } from './investigation.js';

// A decision reads only the relevant slice of the already authorized claim.
// The source references are for local validation and audit, never a model payload.
const questions = {
  PROVIDER_NOT_ON_LIST: ['roster', 'Is the billing provider listed on each service date?'],
  NOT_ELIGIBLE_ON_DOS: ['coverage', 'Which service dates lack confirmed coverage?'],
  ZERO_PAY_REVIEW: ['rates', 'Which matched entries produced a zero payment?'],
  CODE_NOT_ON_SCHEDULE: ['rates', 'Which services lack a dated rate?'],
  AMBIGUOUS_CODE_MATCH: ['rates', 'Which services have competing rates?'],
  BILLED_LESS_THAN_ALLOWED: ['rates', 'Which charges fall below the allowance?'],
  BALANCE_ERROR: ['balance', 'Which service amounts fail to balance?'],
} as const;
type Issue = keyof typeof questions;

function relevantLines(issue: Issue, review: LocalReview, submitted: ReviewInput['submitted']) {
  const [source, question] = questions[issue];
  const lines: number[] = [];
  const dates: string[] = [];
  const expired: { line: number; date: string; verifiedThrough: string }[] = [];
  review.lines.forEach((line, i) => {
    const check = review.evidence?.[i];
    if (source === 'coverage' && check?.verifiedThrough && beyondRoster(check)) {
      expired.push({ line: submitted[i]!.lineNo, date: check.date, verifiedThrough: check.verifiedThrough });
    }
    const relevant = source === 'roster' ? check?.providerListed === false
      : source === 'coverage' ? !!check && (beyondRoster(check) || [check.covered, check.engaged, check.raleigh, check.employerActive].includes(false))
      : source === 'balance' ? line.hold === 'BALANCE_ERROR' ||
        (line.paid != null && line.adjustment != null && line.billed !== line.paid + line.adjustment)
      : issue === 'ZERO_PAY_REVIEW' ? line.paid === 0 && !!line.entryId
      : line.hold === issue;
    if (relevant) {
      lines.push(submitted[i]!.lineNo);
      dates.push(submitted[i]!.serviceDate);
    }
  });
  const reference = source === 'coverage' || source === 'roster' ? review.roster : review.schedule;
  return { source, lines, dates, reference, question: expired.length
    ? 'Roster update required' : question,
    ...(expired.length && { expired }) };
}

type ReviewInput = {
  submitted: readonly { lineNo: number; serviceDate: string }[];
  reasons: readonly string[];
  owner: string | null;
  escalated: boolean;
  review: LocalReview | null | undefined;
  authorized: boolean;
  blocked: boolean;
  hasWork: boolean;
  pricingReturned: boolean;
};

export function combinedRosterHolds(reasons: readonly string[]) {
  return reasons.length === 2 && reasons.includes('NOT_ELIGIBLE_ON_DOS') &&
    reasons.includes('PROVIDER_NOT_ON_LIST');
}

export function reviewDecision(input: ReviewInput) {
  if (!input.authorized) return { kind: 'WAIT_FOR_OWNER' } as const;
  if (input.blocked || !input.review) return { kind: 'MANUAL' } as const;
  const { submitted, review } = input;
  // The draft reads the entire roster array. Every row must belong to a submitted line.
  if (!submitted.length || submitted.length !== review.lines.length ||
      submitted.length !== review.evidence?.length ||
      new Set(submitted.map(l => l.lineNo)).size !== submitted.length ||
      submitted.some((line, i) => line.serviceDate !== review.evidence?.[i]?.date ||
        line.serviceDate !== review.lines[i]?.serviceDate))
    return { kind: 'MANUAL' } as const;
  if (input.pricingReturned) {
    if (input.reasons.length !== 1 || input.reasons[0] !== 'ZERO_PAY_REVIEW' || !singleZeroService(review))
      return { kind: 'MANUAL' } as const;
    return { kind: 'PLAN_RULE' } as const;
  }
  if (input.hasWork) return { kind: 'CONTINUE_WORK' } as const;
  const draft = investigationDraft(input.reasons, input.escalated, input.owner, review.evidence);
  // An expired roster cannot establish a provider mismatch. Show both sets
  // of affected lines, but do not create a referral or accept a replacement.
  if (!draft && combinedRosterHolds(input.reasons) && (!input.escalated || input.owner === 'BENEFITS')) {
    const coverage = relevantLines('NOT_ELIGIBLE_ON_DOS', review, submitted);
    const provider = relevantLines('PROVIDER_NOT_ON_LIST', review, submitted);
    if (coverage.expired?.length && provider.lines.length)
      return { kind: 'MANUAL', rosterReview: { coverage, providerLines: provider.lines } } as const;
  }
  if (!draft) return { kind: 'MANUAL' } as const;
  const issue = input.reasons.find(r => r !== 'PRICING_REQUIRED');
  const evidence = issue && Object.hasOwn(questions, issue)
    ? relevantLines(issue as Issue, review, submitted) : undefined;
  // Do not send an outdated missing-provider finding when the roster disagrees.
  if (issue === 'PROVIDER_NOT_ON_LIST' && !evidence?.lines.length)
    return { kind: 'CONFLICT' } as const;
  // A claim-level total mismatch may have no failing line. Keep that review manual.
  if (evidence && !evidence.lines.length) return { kind: 'MANUAL' } as const;
  return { kind: 'PROPOSE', draft, evidence } as const;
}

// The application owns the read catalog. An adapter can only request a
// comparison returned here. Neither model text nor an attachment grants access.
const comparisons = {
  roster: ['UPDATED_ROSTER', 'Compare the updated provider roster', 'RECHECK_PROVIDER', 'REQUEST_ROSTER'],
  coverage: ['DATED_ENROLLMENT', 'Compare the corrected enrollment', 'RECHECK_COVERAGE', 'REQUEST_COVERAGE'],
  rates: ['CORRECTED_SCHEDULE', 'Compare the corrected rate', 'REPRICE', 'REQUEST_RATE'],
  balance: ['LINE_LEDGER', 'Trace the line adjustments', 'RECHECK_TOTALS', 'REQUEST_RECONCILIATION'],
} as const;
type Read = (typeof comparisons)[keyof typeof comparisons][0];
type Source = { read: Read; version: string };

// Supply only server-authorized sources for this decision and role. Callers
// must bind history to the same organization, claim, revision and question.
export function nextComparison(
  decision: ReturnType<typeof reviewDecision>,
  available: readonly Source[],
  inspected: readonly Source[],
) {
  if (decision.kind !== 'PROPOSE' || !decision.evidence?.lines.length) return;
  // An enrollment entry alone cannot extend the roster verification period.
  if (decision.evidence.expired) return;
  const { source, reference } = decision.evidence;
  const [read, question, match, unresolved] = comparisons[source];
  if (reference.trim() !== reference || [...available, ...inspected].some(item =>
      item.read === read && item.version.trim() !== item.version)) return;
  const versions = new Set(available
    .filter(item => item.read === read && item.version.trim() && item.version !== reference)
    .map(item => item.version));
  // Ambiguous versions require a person to select the authoritative source.
  if (versions.size !== 1) return;
  const version = [...versions][0]!;
  if (inspected.some(item => item.read === read && item.version === version)) return;
  return { read, version, question, outcomes: [match, unresolved] } as const;
}

// Scope a discrepancy to the confirmed reply and one schedule entry. No notes,
// identifiers or live model calls are needed to choose the next review step.
export function allowanceDecision(
  record: import('./planRule.js').SupportRecord,
  review: LocalReview | null,
  authorized: boolean,
) {
  if (!authorized) return {kind:'WAIT'} as const;
  const line = review?.lines[0];
  const p = record.pricing;
  const reply = record.reply;
  if (!review?.eligible || review.lines.length !== 1 || !line || !p || !record.response ||
      !reply?.balances || reply.outcome !== 'SUPPORTS' || reply.kind !== 'COST_SHARE' ||
      record.reference.kind !== reply.kind || reply.serviceDate !== record.serviceDate ||
      accumulatorIssue(reply.balances,record.serviceDate) ||
      (line.serviceDate && line.serviceDate !== record.serviceDate) ||
      record.reference.start > record.serviceDate || record.reference.end < record.serviceDate ||
      record.reference.plan !== reply.plan || record.reference.section !== reply.section ||
      record.reference.version !== reply.version || p.schedule !== review.schedule ||
      p.entry !== line.entryId || p.code !== line.code || p.priced !== line.paid ||
      review.total !== p.priced || p.priced !== 0 || reply.balances.allowed <= 0 ||
      !['PRICE_REVIEW','RATE_DISPUTE'].includes(record.step)) return {kind:'REFRESH'} as const;
  return {
    kind:record.step === 'PRICE_REVIEW' ? 'COMPARE' : 'CORRECTION',
    difference:reply.balances.allowed - p.priced,
    citations:{source:reply.source,entry:p.entry,section:reply.section,version:reply.version},
    requiresReview:true,
  } as const;
}
