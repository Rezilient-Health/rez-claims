import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import type { ManagedSettings, ProcessingPolicy } from '@rez-claims/contracts';
import type { Submission } from '@rez-claims/x12';
import { testCorrectionEnvelope } from './testCorrectionEnvelope.js';
import { financeReview, serviceCodingIssue } from '@rez-claims/domain';
type Assignment = ManagedSettings['receipts'][number];
type Prior = NonNullable<Assignment['prior']>;

export function compareAmendment(
  item: Submission,
  line: string | null,
  p: ProcessingPolicy,
  a: Assignment['amendment'],
) {
  const target = item.lines.find((l) => l.number === line);
  if (
    !target ||
    !a ||
    a.digest === p.sourceSha256 ||
    a.from > a.through ||
    target.dates.length !== 1
  )
    return null;
  const day = target.dates[0]!.replace(/^(....)(..)(..)$/, '$1-$2-$3');
  const setting = item.form === '837P' ? 'PROFESSIONAL' : 'OUTPATIENT';
  const checks = {
    setting: a.setting === setting,
    location: a.location === (setting === 'PROFESSIONAL' ? target.pos : item.facility),
    service: target.code === a.service,
    modifiers: JSON.stringify(target.modifiers) === JSON.stringify(a.modifier ? [a.modifier] : []),
    'effective dates': day >= a.from && day <= a.through,
    'revenue code': setting === 'OUTPATIENT'
      ? /^\d{4}$/.test(target.revenue) && target.revenue === a.revenue
      : a.revenue === undefined,
  };
  const differences = Object.entries(checks)
    .filter(([, passed]) => !passed)
    .map(([field]) => field);
  return {
    ...a,
    differences,
    matches: differences.length === 0,
    ...(setting === 'OUTPATIENT' && { submittedRevenue: target.revenue }),
    submitted: target.code,
    submittedModifiers: target.modifiers,
    submittedLocation: setting === 'PROFESSIONAL' ? target.pos : item.facility,
  };
}

// Only a pre-approved, fixed test envelope can enter the quarantined store.
// A void reverses one prior settlement. Replacement pricing is a separate decision.
function authorizedVoid(p: Prior) {
  const c = p.correction;
  if (
    !c ||
    c.reference !== p.submittedReference ||
    c.payee !== p.provider ||
    c.billed !== p.billed ||
    c.billed < p.expected ||
    c.trace === p.trace ||
    createHash('sha256').update(c.document).digest('hex') !== c.approvedDigest
  )
    return false;
  try {
    const s = testCorrectionEnvelope(c.document);
    const money = (amount: number) =>
      '-' + Math.floor(amount / 100) + '.' + String(amount % 100).padStart(2, '0');
    return (
      isDeepStrictEqual(s[4], ['TRN', '1', c.trace]) &&
      isDeepStrictEqual(s[5], ['N1', 'PE', 'SAMPLE PROVIDER', 'XX', c.payee]) &&
      isDeepStrictEqual(s[6], [
        'CLP',
        c.reference,
        '22',
        money(c.billed),
        money(p.expected),
        '0',
        '',
        p.payerControl,
      ])
    );
  } catch {
    return false;
  }
}
export function verifiedSettlement(item: Submission, p: Prior | undefined, step?: string) {
  if (
    !p ||
    step !== 'REVIEW_REVERSAL_AND_835' ||
    item.frequency !== '8' ||
    item.issues.length !== 0 ||
    item.form !== p.form ||
    item.prior.length !== 1 ||
    item.prior[0] !== p.payerControl ||
    financeReview({ issues: p.issues, evidence: p }, p.bank, p.expected, p.acknowledged).step !==
      'CONFIRM_RECONCILIATION'
  )
    return null;
  return {
    original: p.original,
    trace: p.trace,
    amount: p.expected,
    authorized: authorizedVoid(p),
    correctionTrace: p.correction?.trace ?? null,
    payee: p.correction?.payee ?? null,
  };
}

// The assigned snapshot must explicitly establish stable 6R controls across
// versions. LX order or a similar charge is never proof of line identity.
export function originalLineHold(prior: NonNullable<Assignment['unpaidOriginal']>) {
  const source = prior.comparison;
  if (!source?.stableControls || !source.lines.length) return 'MISSING_LINES';
  if (new Set(source.lines.map(l => l.control)).size !== source.lines.length)
    return 'DUPLICATE_CONTROL';
  if (source.lines.some(l => (l.revenue !== null) !== (prior.form === '837I')))
    return 'REVENUE';
  // Removed services also belong to the original institutional setting.
  if (prior.form === '837I' && source.lines.some(l => l.location !== '13'))
    return 'ORIGINAL_SETTING';
  if (source.lines.reduce((sum, l) => sum + l.billed, 0) !== prior.billed)
    return 'TOTAL';
  return undefined;
}

export function compareReplacementLines(
  item: Submission,
  prior: NonNullable<Assignment['unpaidOriginal']>,
  matches: readonly { line: string; allowedCents: number }[],
) {
  const source = prior.comparison;
  if (
    source?.stableControls !== true ||
    prior.payment !== 'NONE' ||
    prior.remit !== 'NONE' ||
    originalLineHold(prior) ||
    !Number.isSafeInteger(item.cents) ||
    item.lines.reduce((sum, l) => sum + l.cents, 0) !== item.cents ||
    prior.form !== item.form ||
    item.frequency !== '7' ||
    item.issues.length ||
    !item.lines.length ||
    item.prior.length !== 1 ||
    item.prior[0] !== prior.payerControl ||
    matches.length !== item.lines.length ||
    source.lines.some(l => serviceCodingIssue(l.service, l.modifiers))
  )
    return null;
  type Service = (typeof source.lines)[number];
  const original = new Map(source.lines.map((l) => [l.control, l]));
  const byLine = new Map(matches.map((match) => [match.line, match]));
  if (byLine.size !== matches.length) return null;
  const seen = new Set<string>();
  const changes: {
    kind: 'Added' | 'Removed' | 'Changed' | 'Unchanged';
    before: Service | null;
    after: Service | null;
    allowed: number | null;
  }[] = [];
  for (const l of item.lines) {
    const control = l.control;
    const match = byLine.get(l.number);
    byLine.delete(l.number);
    if (
      !control ||
      !/^[A-Za-z0-9_.:-]{1,80}$/.test(control) ||
      seen.has(control) ||
      !match ||
      !Number.isSafeInteger(match.allowedCents) ||
      match.allowedCents <= 0 ||
      match.allowedCents > l.cents ||
      serviceCodingIssue(l.code, l.modifiers)
    )
      return null;
    seen.add(control);
    const before = original.get(control) ?? null;
    const after: Service = {
      control,
      service: l.code,
      modifiers: l.modifiers,
      date: l.dates[0]!.replace(/^(....)(..)(..)$/, '$1-$2-$3'),
      location: item.form === '837I' ? item.facility : l.pos,
      revenue: l.revenue || null,
      units: Number(l.units),
      billed: l.cents,
    };
    const same =
      before &&
      before.service === after.service &&
      before.date === after.date &&
      before.location === after.location &&
      before.revenue === after.revenue &&
      before.units === after.units &&
      before.billed === after.billed &&
      JSON.stringify(before.modifiers) === JSON.stringify(after.modifiers);
    changes.push({
      kind: !before ? 'Added' : same ? 'Unchanged' : 'Changed',
      before,
      after,
      allowed: match.allowedCents,
    });
  }
  for (const before of original.values())
    if (!seen.has(before.control))
      changes.push({ kind: 'Removed', before, after: null, allowed: null });
  return changes;
}
