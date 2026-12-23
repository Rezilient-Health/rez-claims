import { timelineHeader, type LocalCommand, type LocalRuns } from './localRun.js';

type Claim = LocalRuns[number]['claims'][number];

// A lost POST response is ambiguous. Match the exact signed review and its
// resulting write in a refreshed snapshot. Never infer success from owner alone.
export function confirmedReviewWrite(claim: Claim, command: LocalCommand) {
  if (command.action !== 'review_update' || !command.reviewId || !command.investigation ||
      !['NOTE', 'ESCALATE'].includes(command.operation) || claim.id !== command.id ||
      claim.version !== command.version + 1 || !claim.escalated || claim.owner !== command.owner) return false;
  const steps = claim.investigationSteps?.filter(s => s.review_id === command.reviewId);
  const step = steps?.[0];
  if (!step || steps.length !== 1 || step.step !== 'REVIEWED' || step.revision !== command.version) return false;
  const writes = claim.updates.filter(u => u.review_id === command.reviewId);
  const write = writes[0];
  const evidence = command.investigation;
  return !!write && writes.length === 1 && write.revision === claim.version &&
    write.action === command.operation && write.acting_role === step.team &&
    write.owner === command.owner && write.note === command.note &&
    [step.evidence, write.investigation].every(item => item?.source === evidence.source &&
      item.roster === evidence.roster && item.schedule === evidence.schedule);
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
      fingerprint, origin, , amount] = values;
    if (id !== claim.id || receipt !== claim.receipt || source !== evidence.digest ||
        !revision || !/^(0|[1-9]\d*)$/.test(revision) || !action || !result ||
        !at || !Number.isFinite(Date.parse(at)) || (linked && linked !== source)) return false;
    if (full) {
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
      if (receiptSeen || rev !== 0 || action !== evidence.action || role !== 'system' ||
          !event || linked !== source || result !== 'Receipt recorded') return false;
      receiptSeen = true;
    } else if (origin === 'Claim') {
      const entry = actions.get(rev);
      if (!entry || !event || entry.action !== action || entry.actor !== role || entry.at !== at ||
          linked !== source || amount !== String(entry.amount ?? '') ||
          result !== (action === '999_ACCEPTED' ? 'Acknowledged by gateway' : action.replaceAll('_', ' '))) return false;
      actions.delete(rev);
    } else if (origin === 'Service review') {
      const service = event && services.get(event);
      if (!service || service.revision !== rev || service.at !== at || linked !== source ||
          action !== 'SERVICE_CORRECTION_NEEDED' || role !== 'simulated operations') return false;
      services.delete(event);
    } else {
      if (full && origin !== 'Review') return false;
      const step = event && steps.get(event);
      if (step) {
        if (rev !== step.revision || at !== step.at || role !== step.team || owner !== step.team ||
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
      if (record && event !== record.event) return false;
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
