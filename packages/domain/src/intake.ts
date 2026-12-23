import { CanonicalClaim } from '@rez-claims/contracts';

// CMS NPI Check Digit, identifier-only variant with the prefix contribution included.
export function validNpiChecksum(npi: string) {
  if (!/^\d{10}$/.test(npi)) return false;
  let sum = 24;
  for (let i = 0; i < 10; i++) {
    const value = Number(npi[i]) * (i % 2 === 0 ? 2 : 1);
    sum += value > 9 ? value - 9 : value;
  }
  return sum % 10 === 0;
}

function dates(c: CanonicalClaim) {
  return JSON.stringify([...new Set(c.lines.map((l) => l.serviceDate))].sort());
}
function services(c: CanonicalClaim) {
  return JSON.stringify(
    c.lines.map((l) => JSON.stringify([l.serviceDate, l.codeSystem, l.code, l.revenueCode])).sort(),
  );
}

// Exclude archive positions and order, but keep each service's financial and coding facts.
// A reused reference alone cannot prove a second delivery is an exact duplicate.
function submittedTerms(c: CanonicalClaim) {
  const lines = c.lines.map(l => JSON.stringify([
    l.serviceDate, l.codeSystem, l.code, l.modifiers, l.revenueCode, l.units, l.billedCents,
  ])).sort();
  // Compare party evidence in memory only. A family coverage ID cannot establish
  // that the submitted patient and relationship were unchanged.
  const parties = c.syntheticParties;
  const person = (p: NonNullable<CanonicalClaim['syntheticParties']>['patient']) =>
    [p.name, p.birthDate, p.sex, p.address];
  return JSON.stringify([c.type, c.billType, c.payerId, c.filingIndicator, c.billedCents,
    parties && [parties.groupNumber, parties.subscriberId, parties.relationship,
      person(parties.patient), person(parties.subscriber)], lines]);
}

// Only compare with distinct, previously accepted submissions. Transport replay is handled upstream.
export function intakeChecks(input: unknown, payer: string, prior: readonly CanonicalClaim[]) {
  if (!payer.trim()) throw new Error('PAYER_CONFIGURATION_REQUIRED');
  const result = CanonicalClaim.safeParse(input);
  if (!result.success) return { errors: ['INVALID_CLAIM'], holds: [] };
  const c = result.data;
  const errors: string[] = [];
  if (c.payerId !== payer) errors.push('PAYER_MISMATCH');
  if (c.filingIndicator !== 'CI') errors.push('INVALID_FILING_INDICATOR');
  if (!validNpiChecksum(c.billingNpi)) errors.push('INVALID_NPI_CHECKSUM');
  if (BigInt(c.billedCents) !== c.lines.reduce((sum, l) => sum + BigInt(l.billedCents), 0n))
    errors.push('CHARGE_MISMATCH');
  const candidates = prior.filter(
    (p) => p.memberId === c.memberId && p.billingNpi === c.billingNpi,
  );
  // A date edit cannot evade review under the same member, provider and reference.
  // submittedTerms includes the individual dates, so only unchanged terms can reject.
  const reused = candidates.filter(p => p.claimReference === c.claimReference);
  const terms = submittedTerms(c);
  if (reused.some(p => submittedTerms(p) === terms)) errors.push('EXACT_DUPLICATE');
  const possible = !errors.length && (reused.length > 0 || candidates.some((p) => services(p) === services(c)));
  return { errors, holds: possible ? ['POTENTIAL_DUPLICATE'] : [] };
}

// Synthetic shadow scope is one original receipt. Transport replays are excluded
// before this step. Only claims passing intake can establish duplicate history.
export function mixedIntake(claims: readonly CanonicalClaim[], payer: string) {
  const first = claims[0]?.source;
  const exact = new Map<string, CanonicalClaim>();
  const references = new Map<string, CanonicalClaim>();
  const datedReferences = new Map<string, CanonicalClaim>();
  const encounters = new Map<string, CanonicalClaim>();
  let previous = 0;
  return claims.map((claim) => {
    const source = claim.source;
    if (
      source.receiptId !== first?.receiptId ||
      source.sha256 !== first.sha256 ||
      source.interchange !== first.interchange ||
      source.claimSegment <= previous
    )
      throw Error('INVALID_MIXED_SEQUENCE');
    previous = source.claimSegment;
    const match = [claim.memberId, claim.billingNpi];
    const ref = JSON.stringify([...match, claim.claimReference]);
    const datedRef = JSON.stringify([ref, dates(claim)]);
    const encounter = JSON.stringify([...match, services(claim)]);
    const key = JSON.stringify([ref, submittedTerms(claim)]);
    const prior = exact.get(key) ?? datedReferences.get(datedRef) ??
      encounters.get(encounter) ?? references.get(ref);
    const { errors, holds } = intakeChecks(claim, payer, prior ? [prior] : []);
    if (!errors.length) {
      exact.set(key, claim);
      if (!datedReferences.has(datedRef)) datedReferences.set(datedRef, claim);
      if (!references.has(ref)) references.set(ref, claim);
      if (!encounters.has(encounter)) encounters.set(encounter, claim);
    }
    return {
      status: errors.length
        ? ('rejected' as const)
        : holds.length
          ? ('held' as const)
          : ('passed' as const),
      reasons: errors.length ? errors : holds,
      matchedSegment:
        errors.includes('EXACT_DUPLICATE') || holds.length ? prior!.source.claimSegment : null,
    };
  });
}
