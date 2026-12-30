import { createHash } from 'node:crypto';
import { ComparisonReview, ComparisonTerms, ContractEncounter, ScheduleReview } from '@rez-claims/contracts';
import { compareContract } from '@rez-claims/domain';
import type { inspectComponents } from './claimArchive.js';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');

// Isolated test worker. The host loads the review record independently of the staged files.
// Never accept an approval, prior payment state or component decision from a web request.
export function previewContract(
  record: unknown,
  source: string,
  terms: string,
  encounter: string,
  components: Awaited<ReturnType<typeof inspectComponents>>,
) {
  const hold = (reason: string) => ({ status: 'held', reason, paymentAllowed: false }) as const;
  const r = ComparisonReview.safeParse(record).data;
  if (!r || r.author === r.reviewer) return hold('Verify independent review');
  if (r.state === 'reserved' || r.state === 'paid')
    return hold('Review historical correction separately');
  if (components.status !== 'compare') return hold(components.reason);
  if (
    hash(source) !== r.source ||
    hash(terms) !== r.terms ||
    hash(encounter) !== r.encounter ||
    hash(JSON.stringify(components)) !== r.components
  )
    return hold('Refresh reviewed evidence');
  try {
    const policy = ComparisonTerms.parse(JSON.parse(terms));
    const claim = ContractEncounter.parse(JSON.parse(encounter));
    const schedule = ScheduleReview.parse(JSON.parse(source));
    const submitted = hash(
      JSON.stringify([
        claim.organization,
        claim.group,
        claim.plan,
        claim.claim,
        claim.setting === 'PB' ? '837P' : '837I',
        claim.member === 'Dependent',
        claim.lines.map((l) => [
          String(l.line),
          l.code,
          l.modifiers,
          l.revenue,
          l.site,
          l.billed,
          String(l.units),
          { days: 'DA', units: 'UN', minutes: 'MJ' }[l.basis],
        ]),
      ]),
    );
    if (submitted !== components.evidence.submitted) return hold('Verify original services');
    if (
      components.schedule !== claim.schedule ||
      components.lines.length !== claim.lines.length ||
      components.lines.some(
        (l, i) =>
          l.decision !== 'include' || l.date !== claim.lines[i]?.date || l.line !== String(i + 1),
      )
    )
      return hold('Verify included components');
    const result = compareContract(policy, claim, schedule);
    return { ...result, review: r, receipt: components.evidence };
  } catch {
    return hold('Verify comparison inputs');
  }
}
