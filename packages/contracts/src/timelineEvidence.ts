import { pricingReturnEvidenceText, reviewEvidenceText, timelineHeader, type LocalCommand, type LocalRuns } from './localRun.js';

type Claim = LocalRuns[number]['claims'][number];

type SignedStep = NonNullable<Claim['investigationSteps']>[number];

function currentEvidence(claim: Claim, evidence: SignedStep['evidence']) {
  return claim.submission?.source.sha256 === evidence.source &&
    claim.review?.roster === evidence.roster && claim.review.schedule === evidence.schedule;
}

// A step records an inspection or decline without advancing the claim revision.
// Never infer a successful decision from a review ID alone.
export function investigationReadback(before: Claim, current: Claim, id: string,
  action: SignedStep['step'], summary: string) {
  const team = before.escalated ? before.owner : 'REVIEWER';
  if (before.id !== current.id || before.version !== current.version || before.owner !== current.owner ||
      before.escalated !== current.escalated || !team || current.updates.some(u => u.review_id === id))
    return 'CONFLICT';
  const steps = current.investigationSteps?.filter(s => s.review_id === id) ?? [];
  if (!steps.length) return action === 'REVIEWED' ? 'MISSING' : 'CONFLICT';
  const signed = steps.find(s => s.step === 'REVIEWED');
  if (!signed || steps.some(s => s.revision !== before.version || s.team !== team ||
      s.employee_id !== signed.employee_id || s.employee_role !== signed.employee_role ||
      (s.employee_id === null) !== (s.employee_role === null) ||
      !currentEvidence(before,s.evidence) || !currentEvidence(current,s.evidence))) return 'CONFLICT';
  if (action === 'REVIEWED')
    return steps.length === 1 && signed.summary === summary &&
      (summary === reviewEvidenceText || summary === pricingReturnEvidenceText) ? 'SAVED' : 'CONFLICT';
  if (signed.summary !== reviewEvidenceText) return 'CONFLICT';
  if (steps.length === 1) return 'MISSING';
  const decline = steps.find(s => s.step === 'DECLINED');
  return steps.length === 2 && decline && decline.event_id !== signed.event_id &&
    Date.parse(decline.at) >= Date.parse(signed.at) && decline.summary === summary ? 'SAVED' : 'CONFLICT';
}

// A lost POST response is ambiguous. Match the exact signed review and its
// resulting write in a refreshed snapshot. Never infer success from owner alone.
export function confirmedReviewWrite(claim: Claim, command: LocalCommand) {
  if (command.action !== 'review_update' || !command.reviewId || !command.investigation ||
      !['NOTE', 'ESCALATE'].includes(command.operation) || claim.id !== command.id ||
      claim.version !== command.version + 1 || !claim.escalated || claim.owner !== command.owner) return false;
  const steps = claim.investigationSteps?.filter(s => s.review_id === command.reviewId);
  const step = steps?.[0];
  if (!step || steps.length !== 1 || step.step !== 'REVIEWED' || step.revision !== command.version ||
      step.summary !== reviewEvidenceText || !currentEvidence(claim, step.evidence) ||
      step.team !== (command.operation === 'NOTE' ? command.owner : 'REVIEWER')) return false;
  const writes = claim.updates.filter(u => u.review_id === command.reviewId);
  const write = writes[0];
  const evidence = command.investigation;
  return !!write && writes.length === 1 && write.revision === claim.version &&
    write.action === command.operation && write.acting_role === step.team &&
    write.owner === command.owner && write.note === command.note &&
    [step.evidence, write.investigation].every(item => item?.source === evidence.source &&
      item.roster === evidence.roster && item.schedule === evidence.schedule);
}

const postings = new Map([
  ['REPLENISH', 'FUNDING_RECEIVED'], ['RESERVE', 'PAYMENT_RESERVED'],
  ['INITIATE', 'PAYMENT_INITIATED'], ['SETTLE', 'PAYMENT_SETTLED'],
  ['PAYMENT_RETURNED', 'PAYMENT_RETURNED'],
]);

function reviewOutcome(update: Claim['updates'][number], action: string) {
  const { roster_record: roster, plan_record: plan, support_record: support } = update;
  if (roster) return ['Roster ' + roster.result + ' / ' + roster.version, roster.result];
  if (plan) return [
    ['Plan ' + plan.step, plan.reference?.kind, plan.reason, plan.ruleId].filter(Boolean).join(' / '),
    plan.reason ?? '',
  ];
  if (support) return [
    [support.step === 'SOURCE_DISPUTE' && 'Return confirmed', 'Evidence ' + support.step,
      'plan ' + support.planEvent, 'request ' + support.request,
      support.response && 'response ' + support.response].filter(Boolean).join(' / '),
    support.step,
  ];
  if (update.confirmation) return ['Return confirmed', ''];
  if (update.action === 'RETURN') return ['Confirmation unavailable', ''];
  if (update.action === 'NOTE') return ['Note recorded', ''];
  if (action === 'ESCALATION_TRANSFERRED') return ['Transferred', ''];
  return [update.action === 'ESCALATE' ? 'Escalated' : 'Assigned', ''];
}

// These lifecycle events are written only by the worker. A staff member
// requesting an export or triggering a run is not the actor of those events.
const workerEvents = new Set([
  'ACCEPTED_AND_QUEUED', 'INTAKE_REJECTED', 'REVIEW_HELD',
  'REVIEW_REQUIRED', 'PRICING_EXHAUSTED', 'REMITTANCE_SENT',
]);

export function validClaimAttribution(action: string, actor: string, employee: string | null) {
  return workerEvents.has(action) ? actor === 'worker' && !employee : actor !== 'worker';
}

// The server quotes every cell and rejects embedded line breaks.
export function matchesTimeline(text: string, claim: LocalRuns[number]['claims'][number], full: boolean) {
  const rows = text.split('\r\n');
  const header = timelineHeader(full);
  if (rows.shift() !== header || rows.pop() !== '') return false;
  const expected = claim.updates.length + (claim.investigationSteps?.length ?? 0) +
    (full ? 1 + claim.events.length + (claim.serviceReviews?.length ?? 0) : 0);
  if (!expected || rows.length !== expected) return false;
  const columns = header.split(',').length;
  const events = new Set<string>();
  const evidence = claim.receiptEvidence;
  if (!evidence) return false;
  const remit = claim.documents.find(d => d.kind === '835')?.sha256;
  const steps = new Map(claim.investigationSteps?.map(step => [step.event_id, step]));
  const updates = new Map(claim.updates.map(update => [update.revision, update]));
  const actions = new Map(claim.events.map(action => [action.revision, action]));
  const services = new Map(claim.serviceReviews?.map(service => [service.eventId, service]));
  let receiptSeen = false;
  let prior = -1;
  for (const row of rows) {
    const cells = row.match(/"(?:[^"\r\n]|"")*"/g);
    if (!cells || cells.length !== columns || cells.join(',') !== row) return false;
    const values = cells.map(cell => cell.slice(1, -1));
    const [id, receipt, source, revision, at, action, role, owner, result,
      identity, employee, employeeRole, event, review, linked, roster, schedule,
      fingerprint, origin, reason, amount, posting] = values;
    if (id !== claim.id || receipt !== claim.receipt || source !== evidence.digest ||
        !revision || !/^(0|[1-9]\d*)$/.test(revision) || !action || !result ||
        !at || !Number.isFinite(Date.parse(at)) || (linked && linked !== source)) return false;
    if (fingerprint && !/^[a-f0-9]{64}$/.test(fingerprint)) return false;
    if (full) {
      if (origin !== 'Claim' && (amount || posting || values[23] !== at)) return false;
      if (origin !== 'Review' && (fingerprint || owner || review || roster || schedule)) return false;
      const remittance = origin === 'Claim' &&
        ['REMITTANCE_SENT', '999_ACCEPTED', '999_REJECTED', 'TA1_REJECTED'].includes(action);
      if (values[22] !== (remittance ? remit : '') || !values[23] ||
          !Number.isFinite(Date.parse(values[23]))) return false;
    }
    const rev = Number(revision);
    if (rev < prior || rev > claim.version || !!employee !== !!employeeRole ||
        identity !== (employee ? 'Employee' : event ? 'Simulation' : 'Unverified')) return false;
    prior = rev;
    if (event && events.has(event)) return false;
    if (event) events.add(event);
    if (origin === 'Receipt') {
      if (!evidence.record || event !== evidence.record.id || at !== evidence.record.at) return false;
      if (reason || employee || receiptSeen || rev !== 0 || action !== evidence.action || role !== 'system' ||
          !event || linked !== source || result !== 'Receipt recorded') return false;
      receiptSeen = true;
    } else if (origin === 'Claim') {
      const entry = actions.get(rev);
      if (!role || !validClaimAttribution(action, role, employee ?? null)) return false;
      if (!entry || !event || entry.action !== action || entry.actor !== role || entry.at !== at ||
          linked !== source || amount !== String(entry.amount ?? '') ||
          result !== (action === '999_ACCEPTED' ? 'Acknowledged by gateway' : action.replaceAll('_', ' '))) return false;
      const distinct = 'DISTINCT_SYNTHETIC_ENCOUNTER';
      const expectedReason = ['INTAKE_REJECTED', 'PRICING_EXHAUSTED', 'REVIEW_HELD'].includes(action)
        ? claim.reasons.join('|') || (claim.events.some(e => e.resolution === distinct) ? 'POTENTIAL_DUPLICATE' : '')
        : entry.resolution === distinct ? distinct : '';
      if (reason !== expectedReason || posting !== (postings.get(action) ?? '')) return false;
      actions.delete(rev);
    } else if (origin === 'Service review') {
      const service = event && services.get(event);
      if (!service || service.revision !== rev || service.at !== at || linked !== source ||
          action !== 'SERVICE_CORRECTION_NEEDED' || role !== 'simulated operations') return false;
      if (reason || result !== 'Service correction requested') return false;
      services.delete(event);
    } else {
      if (full && origin !== 'Review') return false;
      const step = event && steps.get(event);
      if (step) {
        if (reason || fingerprint || rev !== step.revision || at !== step.at || role !== step.team || owner !== step.team ||
            review !== step.review_id || result !== step.step || action !== 'INVESTIGATION_' + step.step ||
            employee !== (step.employee_id ?? '') || employeeRole !== (step.employee_role ?? '') ||
            linked !== step.evidence.source || roster !== step.evidence.roster ||
            schedule !== step.evidence.schedule) return false;
        steps.delete(step.event_id);
        continue;
      }
      const update = updates.get(rev);
      if (!update || update.at !== at || update.owner !== owner || role !== (update.acting_role ?? '')) return false;
      const sourceRecord = update.roster_record ?? update.investigation;
      if (review !== (update.review_id ?? '') || linked !== (sourceRecord?.source ?? '') ||
          roster !== (sourceRecord?.roster ?? '') ||
          schedule !== (update.support_record?.pricing?.schedule ?? update.investigation?.schedule ?? '')) return false;
      const record = update.plan_record ?? update.roster_record ?? update.support_record;
      if (record && (event !== record.event || employee !== (record.employee ?? ''))) return false;
      if (update.audit_expected && (!event || !fingerprint)) return false;
      if (update.audit_expected === false && fingerprint) return false;
      const [outcome, expectedReason] = reviewOutcome(update, action);
      if (result !== outcome || (full && reason !== expectedReason)) return false;
      const confirmation = update.confirmation;
      if (confirmation && (event !== confirmation.event_id ||
          employee !== (confirmation.event.employee_id ?? '') ||
          employeeRole !== (confirmation.event.employee_role ?? ''))) return false;
      const expectedAction = confirmation ? 'REVIEW_RETURN'
        : update.support_record ? 'PLAN_SUPPORT_' + update.support_record.step
        : update.plan_record ? 'PLAN_EVIDENCE_' + update.plan_record.step
        : update.roster_record ? 'ROSTER_' + update.roster_record.step
        : update.proposal ? 'LINE_CHANGE_PROPOSED'
        : 'REVIEW_' + update.action;
      if (action !== expectedAction &&
          !(update.action === 'ASSIGN' && action === 'ESCALATION_TRANSFERRED') &&
          !(!fingerprint && !event && action === 'LEGACY_' + update.action)) return false;
      updates.delete(rev);
    }
  }
  return !steps.size && !updates.size && (!full || (receiptSeen && !actions.size && !services.size));
}
