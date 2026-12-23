import { createHash } from 'node:crypto';
import {
  SiteEvidence, type CanonicalClaim, type EmployeeAudit, type MixedEligibility, type Operator,
  type Reference, type SiteConfirmation, type SiteReview,
} from '@rez-claims/contracts';
import { localLine } from '@rez-claims/domain';
import type { Prisma } from './generated/prisma/client.js';
import type { receiptEligibility } from './mixedEligibility.js';

type Directory = Awaited<ReturnType<typeof receiptEligibility>>;
type Assignment = Directory['routes'][number];

function compare(claim: CanonicalClaim, line: CanonicalClaim['lines'][number], route: Assignment, ref?: Reference) {
  const { schedule, contract } = route;
  if (!ref) return { schedule, contract, entry: null, amount: null, hold: 'REFERENCE_UNAVAILABLE' };
  const rate = localLine(claim, line, {
    id: ref.version, effective_from: new Date(ref.effectiveFrom), effective_through: new Date(ref.effectiveThrough),
    entries: ref.entries.map(e => ({
      entry_id:e.id, setting:e.setting, code_system:e.codeSystem, code_start:e.codeStart,
      code_end:e.codeEnd, modifiers:e.modifiers, basis:e.basis, rate_cents:e.rateCents,
      percent_bps:e.percentBps,
    })),
  });
  return { schedule, contract, entry: rate.entryId, amount: rate.paid,
    hold: rate.hold ?? (rate.paid === 0 ? 'ZERO_PAY_REVIEW' : null) };
}

export async function siteReview(
  tx: Prisma.TransactionClient, directory: Directory, claim: CanonicalClaim, id: string,
  review: MixedEligibility, role?: Operator,
  write?: {command: SiteConfirmation; employee: EmployeeAudit | undefined},
) {
  const rows = await tx.local_service_sites.findMany({where:{claim_id:id}, orderBy:[{line_no:'asc'},{revision:'asc'}]});
  const audit = await tx.audit_events.findMany({where:{entity:'service_site', entity_id:id}});
  if (audit.length !== rows.length) throw Error('SITE_HISTORY');
  const eligible = review.outcome === 'Site required';
  if (!eligible && write) throw Error('STALE');
  if (rows.some(row => !review.lines.some(line => line.lineNo === row.line_no))) throw Error('SITE_HISTORY');
  const editable = role === 'reviewer' || role === 'benefits' || role === 'sandbox';
  const funding = new Set<string>();
  // Bind every open form to its own claim's site choices and funding evidence.
  // Keep line contexts stable for existing specialist requests and audit history.
  const confirmationContexts = new Map<number, string>();
  const revisions = rows.map(r => [r.line_no, r.revision, r.id]);
  const scope = createHash('sha256').update(JSON.stringify([
    revisions,
    review.lines.map(({ group, plan, date }) => directory.routes
      .filter(r => r.group === group && r.plan === plan && r.start <= date && date <= r.end)
      .map(r => [r, directory.referenceDigests.get(r.schedule)])),
  ])).digest('hex');
  let saved = false;
  for (const line of review.lines) {
    const { group, plan, date, lineNo } = line;
    const original = claim.lines.find(l => l.lineNo === lineNo);
    if (!original || original.serviceDate !== date || (eligible && (!group || !plan))) throw Error('STALE');
    const routes = directory.routes.filter(r =>
      r.group === group && r.plan === plan && r.start <= date && date <= r.end);
    const history: SiteReview['history'] = [];
    let last: SiteEvidence | undefined;
    for (const row of rows.filter(r => r.line_no === lineNo)) {
      const parsed = SiteEvidence.safeParse(row.evidence);
      if (!parsed.success) throw Error('SITE_HISTORY');
      const record = parsed.data;
      const event = audit.find(a => a.id === row.id);
      if (!event || record.claim !== id || record.receipt !== claim.source.receiptId ||
          record.lineNo !== lineNo || record.date !== date || record.revision !== history.length ||
          row.revision !== history.length + 1 || record.action !== (history.length ? 'correct_site' : 'confirm_site') ||
          event.action !== record.action.toUpperCase() ||
          (event.actor !== 'reviewer' && event.actor !== 'benefits' && event.actor !== 'sandbox') ||
          (event.employee_id && event.employee_role !== event.actor)) throw Error('SITE_HISTORY');
      const { system, location, source, schedule, contract } = record;
      history.push({system, location, source, schedule, contract, at:event.at.toISOString(), event:event.id, actor:event.actor});
      last = record;
    }
    if (!eligible && !history.length) continue;
    const context = createHash('sha256').update(JSON.stringify([
      claim.source.sha256, id, line, routes, history,
    ])).digest('hex');
    const confirmation = createHash('sha256').update(context).update(scope).digest('hex');
    confirmationContexts.set(lineNo, confirmation);
    const match = (input: SiteConfirmation) =>
      routes.filter(r => r.system === input.system && r.location === input.location);
    const site: SiteReview = { context, canConfirm: editable, history,
      choices: editable ? routes.map(({system, location}) => ({system, location})) : [] };
    if (!eligible) {
      line.site = {context, history, choices: [], canConfirm: false};
      continue;
    }
    if (last) {
      const found = match(last);
      const current = found[0];
      if (found.length === 1 && current && last.group === group && last.plan === plan &&
          current.schedule === last.schedule && current.contract === last.contract) {
        funding.add(current.funding);
        site.comparison = compare(claim, original, current, directory.references.get(current.schedule));
      } else site.needsRecheck = true;
    }
    line.site = site;
    if (write && write.command.lineNo === lineNo) {
      const {command, employee} = write;
      const candidates = match(command);
      const route = candidates[0];
      if (!editable || !route || candidates.length !== 1 || confirmation !== command.context ||
          command.revision !== history.length || command.date !== date ||
          command.action !== (last ? 'correct_site' : 'confirm_site') ||
          (last && last.system === command.system && last.location === command.location &&
            last.source === command.source && site.comparison)) throw Error('STALE');
      const evidence = SiteEvidence.parse({...command, group, plan, schedule:route.schedule, contract:route.contract});
      const event = await tx.audit_events.create({data:{
        entity:'service_site', entity_id:id, actor:role, action:command.action.toUpperCase(),
        ...(employee && {employee_id:employee.employeeId, employee_role:employee.role}),
      }});
      await tx.local_service_sites.create({data:{id:event.id, claim_id:id, line_no:lineNo,
        revision:history.length + 1, evidence}});
      saved = true;
    }
  }
  if (write && !saved) throw Error('STALE');
  if (!eligible) return confirmationContexts;
  if (review.lines.some(l => l.site?.history.length && !l.site.comparison)) review.outcome = 'Check site';
  else if (funding.size > 1) review.outcome = 'Funding conflict';
  else if (review.lines.every(l => l.site?.comparison))
    review.outcome = review.lines.some(l => l.site?.comparison?.hold) ? 'Rate review' : 'Rate comparison';
  // Never quote a partial claim when another line lacks evidence or funding differs.
  for (const {site} of review.lines) {
    if (!site?.comparison || review.outcome === 'Rate comparison') continue;
    if (review.outcome === 'Rate review') site.comparison.amount = null;
    else delete site.comparison;
  }
  review.owner = review.outcome === 'Funding conflict' ? 'Finance'
    : review.outcome === 'Rate review' ? 'Pricing' : 'Claims Review';
  return confirmationContexts;
}
