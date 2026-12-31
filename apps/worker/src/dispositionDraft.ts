import { createHash } from 'node:crypto';
import {
  DispositionReview,
  RemittanceAuthority,
  ReviewedClaim,
  ReplyPolicy,
} from '@rez-claims/contracts';
import { reconcileDisposition } from '@rez-claims/domain';
import { indexClaimArchive, inspectTestSubmissions } from '@rez-claims/x12';
import { writeDisposition835, readDisposition835 } from './dispositionWire.js';

const digest = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
export const reviewDigest = (claim: unknown, policy: unknown) =>
  digest(JSON.stringify([ReviewedClaim.parse(claim), ReplyPolicy.parse(policy)]));
const blocked = (owner: string, reason: string) =>
  ({ status: 'held', owner, reason, paymentAllowed: false, releaseAllowed: false }) as const;

function matches(c: ReviewedClaim, bytes: Uint8Array, policy: ReplyPolicy) {
  const p = policy.edi.profile;
  indexClaimArchive(
    bytes,
    { sha256: c.archive, size: bytes.length },
    {
      usage: 'T',
      direction: 'inbound',
      interchangeVersion: '00501',
      sender: { qualifier: p.partnerQualifier, interchangeId: p.partnerIsa, applicationId: p.partnerGs },
      receiver: { qualifier: p.rezQualifier, interchangeId: p.rezIsa, applicationId: p.rezGs },
      guides: [{ group: 'HC', version: p.guides[c.form], format: c.form }],
    },
  );
  const item = inspectTestSubmissions(bytes, p.payerId)[c.ordinal - 1];
  return (
    item &&
    item.reference === c.reference &&
    item.form === c.form &&
    item.billingNpi === c.provider &&
    item.subscriber &&
    item.patient &&
    !item.issues.length &&
    item.order === 'P' &&
    !item.otherCoverage &&
    !item.drugDetail &&
    !item.prior.length &&
    item.frequency === '1' &&
    item.group === c.group &&
    item.cents === c.billed &&
    item.lines.length === c.lines.length &&
    item.lines.every((l, i) => {
      const expected = c.lines[i]!;
      return (
        l.number === String(expected.line) &&
        l.code === expected.procedure &&
        l.control === expected.reference &&
        l.modifiers.join('|') === expected.modifiers.join('|') &&
        l.revenue === expected.revenue &&
        l.units === String(expected.units) &&
        l.unitBasis === 'UN' &&
        l.cents === expected.billed &&
        l.dates.length === 1 &&
        l.dates[0] === expected.date.replaceAll('-', '')
      );
    })
  );
}

// Test worker only. Read grants, immutable decisions and Finance allocations separately
// from the archived submission. No HTTP endpoint, outbox or payment capability.
export async function draftReviewed835(
  authority: unknown,
  records: readonly unknown[],
  readArchive: (receipt: string, sha: string) => Promise<Uint8Array>,
) {
  const a = RemittanceAuthority.safeParse(authority).data;
  if (!a) return blocked('Integration', 'Verify the test remittance policy and allocation.');
  const { policy } = a,
    p = policy.edi.profile;
  if (
    a.revision !== policy.revision ||
    a.profileDigest !== digest(JSON.stringify(policy)) ||
    a.payer !== p.payerId ||
    a.organization !== policy.organization ||
    !p.remittance ||
    p.release === 'Confirm' ||
    p.batching === 'Confirm' ||
    (p.batching === 'One claim' && records.length !== 1) ||
    a.now < policy.validFrom ||
    a.now > policy.through ||
    Date.parse(policy.edi.at) > a.now ||
    Date.parse(a.date) > a.now ||
    p.partnerQualifier !== 'ZZ' ||
    p.rezQualifier !== 'ZZ' ||
    ![p.partnerIsa, p.rezIsa, p.partnerGs, p.rezGs].every((id) => /^SYN-[A-Z0-9-]{1,11}$/.test(id))
  )
    return blocked('Integration', 'Confirm the current partner, timing and grouping rules.');
  if (records.length !== a.allocations.length || !records.length)
    return blocked('Finance', 'Match every allocation to a claim.');
  const reviews = records.map((item) => DispositionReview.safeParse(item).data);
  const seen = new Set<string>();
  const unique = (id: string) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  };
  const verified: DispositionReview[] = [];
  let amount = 0;
  for (const [i, r] of reviews.entries()) {
    if (!r) return blocked('Benefits & Claims', 'Verify the claim decision and required references.');
    const c = r.claim;
    if (r.stage !== 'accepted')
      return blocked('Integration', 'Preserve the intake decision. No 835 is due.');
    if (r.priorResponse !== 'none')
      return blocked('Integration', 'Locate the original 835 before any retry.');
    if (r.holds.length)
      return blocked('Benefits & Claims', 'Resolve the open holds before disposition.');
    if (
      c.organization !== a.organization ||
      c.group !== policy.group ||
      c.policy !== a.revision ||
      c.profile !== policy.edi.version ||
      c.form !== policy.form ||
      c.payee !== a.payee ||
      !a.permit.includes(c.outcome) ||
      c.lines.some((l) => l.date > a.date) ||
      !unique('claim/' + c.reference) ||
      !unique('control/' + c.control) ||
      !unique('item/' + c.archive + '/' + c.ordinal)
    )
      return blocked('Operations', 'Verify claim scope, version and uniqueness.');
    const pin = reviewDigest(c, policy);
    let needsExclusion;
    try {
      needsExclusion = reconcileDisposition(c).requiresExclusionApproval;
    } catch {
      return blocked('Finance', 'Reconcile the decision, service charges and adjustments.');
    }
    const roles: Array<keyof RemittanceAuthority['authority']> = ['claims'];
    if (needsExclusion || c.member > 0) roles.push('benefits');
    if (needsExclusion) roles.push('policy', 'legal');
    if (
      roles.length !== r.approvals.length ||
      new Set(r.approvals.map((v) => v.actor)).size !== roles.length ||
      !roles.every((role) =>
        r.approvals.some(
          (v) =>
            v.role === role &&
            v.actor === a.authority[role] &&
            v.digest === pin &&
            v.at >= Math.max(policy.validFrom, Date.parse(policy.edi.at)) &&
            v.at <= a.now &&
            unique(v.event),
        ),
      )
    )
      return blocked('Benefits & Claims', 'Obtain independent approvals for this exact decision.');
    const allocation = a.allocations[i]!;
    if (
      allocation.trace !== a.trace ||
      allocation.date !== a.date ||
      allocation.method !== (c.paid ? 'synthetic-check' : 'none') ||
      allocation.recordedAt > a.now ||
      allocation.recordedAt < Math.max(Date.parse(a.date), ...r.approvals.map((v) => v.at)) ||
      allocation.reference !== c.reference ||
      allocation.control !== c.control ||
      allocation.payee !== c.payee ||
      allocation.provider !== c.provider ||
      allocation.revision !== c.revision ||
      allocation.digest !== pin ||
      allocation.paid !== c.paid ||
      !unique(allocation.event) ||
      (c.paid === 0
        ? allocation.stage !== 'no-payment'
        : allocation.stage === 'no-payment' ||
          (p.release === 'Settlement' && allocation.stage !== 'settled'))
    )
      return blocked('Finance', 'Verify the payment trace, payee, release timing and claim allocation.');
    try {
      const bytes = await readArchive(c.receipt, c.archive);
      if (!matches(c, bytes, policy)) throw Error('SERVICE_MISMATCH');
    } catch {
      return blocked('Operations', 'Verify the original 837 and submitted service lines.');
    }
    amount += c.paid;
    verified.push(r);
  }
  if (amount !== a.amount) return blocked('Finance', 'Review the total against the payment record.');
  const claims = verified.map((r) => r.claim);
  const bytes = writeDisposition835(a, claims);
  const evidence = readDisposition835(bytes, a, claims);
  return {
    status: 'draft',
    paymentAllowed: false,
    releaseAllowed: false,
    bytes,
    evidence: {
      ...evidence,
      sha256: digest(bytes),
      catalog: policy.catalog,
      profile: policy.edi.version,
      revision: a.revision,
      trace: a.trace,
      control: a.control,
      decisions: verified.map((r, i) => ({
        reference: r.claim.reference,
        archive: r.claim.archive,
        revision: r.claim.revision,
        outcome: r.claim.outcome,
        approvals: r.approvals,
        allocation: a.allocations[i]!.event,
      })),
    },
  } as const;
}
