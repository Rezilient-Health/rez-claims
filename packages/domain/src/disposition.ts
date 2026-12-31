import { ReviewedClaim, responseCatalog } from '@rez-claims/contracts';
import { assertBalanced } from './balance.js';

export function reconcileDisposition(input: unknown) {
  const claim = ReviewedClaim.parse(input);
  const catalog = responseCatalog['835'];
  const services = claim.lines.map((line) => {
    const result = line.result;
    const reasons: { code: string; cents: number }[] = [];
    let responsibility = 0;
    if (result.kind === 'excluded') {
      reasons.push({ code: catalog.excluded, cents: line.billed });
    } else {
      if (result.allowed > line.billed) throw Error('ALLOWANCE_EXCEEDS_BILLED');
      if (result.allowed < line.billed)
        reasons.push({ code: catalog.contract, cents: line.billed - result.allowed });
      for (const field of ['deductible', 'coinsurance', 'copay'] as const) {
        const amount = result[field];
        if (amount) reasons.push({ code: catalog[field], cents: amount });
        responsibility += amount;
      }
      if (result.allowed !== result.paid + responsibility) throw Error('INVALID_MEMBER_SHARE');
    }
    return { line, reasons, responsibility };
  });
  const member = services.reduce((sum, s) => sum + s.responsibility, 0);
  if (claim.member !== member) throw Error('CLAIM_RESPONSIBILITY');
  assertBalanced({
    amount: claim.paid,
    claims: [
      {
        id: claim.control,
        paid: claim.paid,
        billed: claim.billed,
        lines: services.map((s) => ({
          billed: s.line.billed,
          paid: s.line.result.paid,
          adjustments: s.reasons.map((r) => r.cents),
        })),
      },
    ],
  });
  const excluded = services.filter((s) => s.line.result.kind === 'excluded').length;
  const unpaid = services.filter((s) => s.line.result.paid === 0).length;
  // An outcome must be selected explicitly. Arithmetic can only reject an inconsistent decision.
  const consistent = {
    paid: claim.billed === claim.paid,
    adjusted: claim.paid < claim.billed && !unpaid,
    partial: unpaid > 0 && claim.paid > 0,
    denied: excluded === services.length,
    zero: claim.paid === 0 && !excluded && member > 0,
  };
  if (!consistent[claim.outcome]) throw Error('OUTCOME_DISAGREES_WITH_LINES');
  return { claim, services, requiresExclusionApproval: excluded > 0 };
}
