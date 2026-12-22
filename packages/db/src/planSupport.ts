import { randomUUID } from 'node:crypto';
import {
  activeEvidenceUpdate,
  accumulatorIssue,
  compareAccumulator,
  latestPlan,
  PlanRecord,
  planReferenceApplies,
  SupportCheck,
  SupportRecord,
  supportNotes,
} from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

// The verified section, line and prior handoff are authoritative. A supplied
// reference cannot move the request between claims or replace a provision.
export async function recordPlanSupport(
  tx: Prisma.TransactionClient,
  claim: string,
  revision: number,
  lines: { code: string | null; serviceDate: string }[],
  check: SupportCheck,
  note: string,
  employee: string | null,
  pricing?: SupportRecord['pricing'],
): Promise<SupportRecord> {
  const history = await tx.local_review_actions.findMany({
    where: { claim_id: claim },
    orderBy: { revision: 'desc' },
  });
  const verified = PlanRecord.safeParse(latestPlan(history)?.plan_record).data;
  const reference = verified?.reference;
  if (
    !verified ||
    verified.step !== 'VERIFY' ||
    !reference ||
    verified.event !== check.planEvent ||
    !planReferenceApplies(reference, lines)
  )
    throw Error('STALE');
  const serviceDate = lines[0]!.serviceDate;
  const event = randomUUID();
  const base = {
    event,
    employee,
    confirmed: true as const,
    reference,
    serviceDate,
    planEvent: verified.event,
  };
  const last = activeEvidenceUpdate(history, revision);
  const prior = last?.support_record ? SupportRecord.parse(last.support_record) : undefined;
  if (check.step === 'REQUEST') {
    if (!/^Manual review pending\. I reviewed the findings\. (?=.{3,85}$).*?[A-Za-z]{2}/.test(note))
      throw Error('INVALID_REVIEW_UPDATE');
    if (history.some(h => SupportRecord.safeParse(h.support_record).data?.planEvent === verified.event)) throw Error('STALE');
    return { ...base, step: 'REQUEST', request: event, requestRevision: revision + 1 };
  }
  if (
    !prior ||
    check.request !== prior.request ||
    prior.planEvent !== verified.event ||
    prior.serviceDate !== serviceDate
  )
    throw Error('STALE');
  if (note !== supportNotes[check.step]) throw Error('INVALID_REVIEW_UPDATE');
  const linked = { ...base, request: prior.request, requestRevision: prior.requestRevision };
  if (check.step === 'RECEIVE') {
    if (prior.step !== 'REQUEST' && prior.step !== 'DISPUTE' && prior.step !== 'SOURCE_DISPUTE') throw Error('STALE');
    const { reply } = check;
    if (
      (reply.balances && (reply.kind !== 'COST_SHARE' || 'error' in compareAccumulator(reply.balances, serviceDate))) ||
      (reply.kind === 'COST_SHARE' && reply.outcome === 'SUPPORTS' && accumulatorIssue(reply.balances, serviceDate)) ||
      reply.serviceDate !== serviceDate ||
      reply.received < (prior.reply?.received ?? serviceDate) ||
      reply.received > new Date().toISOString().slice(0, 10) ||
      reply.kind !== reference.kind ||
      reply.section !== reference.section ||
      reply.plan !== reference.plan ||
      reply.version !== reference.version
    )
      throw Error('INVALID_REVIEW_UPDATE');
    if (
      history.some((h) => {
        const saved = SupportRecord.safeParse(h.support_record).data;
        return saved?.request === prior.request && saved.reply?.source === reply.source;
      })
    )
      throw Error('STALE');
    return { ...linked, step: 'RECEIVE', reply, response: event };
  }
  if (check.step === 'PRICE_REVIEW' || check.step === 'RATE_DISPUTE' || check.step === 'SOURCE_DISPUTE') {
    const referral = check.step === 'PRICE_REVIEW';
    const reply = prior.reply;
    if (!pricing || !reply || reply.kind !== 'COST_SHARE' || reply.outcome !== 'SUPPORTS' ||
        !reply.balances || accumulatorIssue(reply.balances, serviceDate) || reply.balances.allowed === pricing.priced ||
        prior.response !== check.response || pricing.code !== lines[0]?.code ||
        (referral ? prior.step !== 'CONFIRM' :
          (prior.step !== 'PRICE_REVIEW' && !(prior.step === 'RATE_DISPUTE' && check.step === 'SOURCE_DISPUTE')) ||
          prior.pricing?.schedule !== pricing.schedule || prior.pricing.entry !== pricing.entry ||
          prior.pricing.priced !== pricing.priced || prior.pricing.code !== pricing.code))
      throw Error('STALE');
    return { ...linked, step:check.step, reply, response:check.response, pricing };
  }
  if (prior.step !== 'RECEIVE' || check.response !== prior.event || !prior.reply) throw Error('STALE');
  if (check.step === 'CONFIRM' && (prior.reply.outcome !== 'SUPPORTS' ||
    (prior.reply.kind === 'COST_SHARE' && accumulatorIssue(prior.reply.balances, serviceDate)))) throw Error('INVALID_REVIEW_UPDATE');
  return { ...linked, step: check.step, reply: prior.reply, response: prior.event };
}
