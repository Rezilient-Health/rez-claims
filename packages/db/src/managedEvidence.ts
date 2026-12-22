import { createHash } from 'node:crypto';
import type { ManagedSettings, ProcessingPolicy } from '@rez-claims/contracts';
import { inspectEnvelope, type Submission } from '@rez-claims/x12';
import { financeReview } from '@rez-claims/domain';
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
  };
  const differences = Object.entries(checks)
    .filter(([, passed]) => !passed)
    .map(([field]) => field);
  return {
    ...a,
    differences,
    matches: differences.length === 0,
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
    const { segments: s } = inspectEnvelope(Buffer.from(c.document), {
      usage: 'T',
      versions: ['005010X221A1'],
    });
    const money = (amount: number) =>
      '-' + Math.floor(amount / 100) + '.' + String(amount % 100).padStart(2, '0');
    if (s.map((r) => r[0]).join('/') !== 'ISA/GS/ST/BPR/TRN/N1/CLP/SE/GE/IEA') return false;
    return (
      s[0]?.[6]?.trim() === 'SYN-REZ' &&
      s[0]?.[8]?.trim() === 'SYN-PARTNER' &&
      s[1]?.[1] === 'HP' &&
      s[1]?.[2] === 'SYN-CLAIMS' &&
      s[1]?.[3] === 'SYN-INBOX' &&
      s[2]?.[1] === '835' &&
      s[3]?.join('*') === 'BPR*I*0*C*NON' &&
      s[4]?.join('*') === 'TRN*1*' + c.trace &&
      s[5]?.join('*') === 'N1*PE*SAMPLE PROVIDER*XX*' + c.payee &&
      s[6]?.join('*') ===
        [
          'CLP',
          c.reference,
          '22',
          money(c.billed),
          money(p.expected),
          '0',
          '',
          p.payerControl,
        ].join('*')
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
    !source.lines.length ||
    !Number.isSafeInteger(item.cents) ||
    item.lines.reduce((sum, l) => sum + l.cents, 0) !== item.cents ||
    prior.form !== item.form ||
    item.frequency !== '7' ||
    item.issues.length ||
    !item.lines.length ||
    item.prior.length !== 1 ||
    item.prior[0] !== prior.payerControl ||
    matches.length !== item.lines.length ||
    source.lines.reduce((sum, l) => sum + l.billed, 0) !== prior.billed ||
    source.lines.some((l) => (l.revenue !== null) !== (item.form === '837I'))
  )
    return null;
  type Service = (typeof source.lines)[number];
  const original = new Map(source.lines.map((l) => [l.control, l]));
  if (original.size !== source.lines.length) return null;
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
      !/^[A-Za-z0-9_.:-]{1,80}$/.test(l.code) ||
      l.modifiers.some((m) => !/^[A-Za-z0-9_.:-]{1,80}$/.test(m))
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
