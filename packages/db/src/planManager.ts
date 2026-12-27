import { patientLinkIssues, patientLinkFindings } from './patientLinkIssues.js';
import { invalidPlanCorrespondence, planHistory, requirePlanCorrespondence } from './planHistory.js';
import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import {
  CanonicalClaim, LocalReview, PlanEvent, PlanReassessments, PlanImpact,
  matchesDecision, PlanDecisionEvidence, PlanPreview,
  PlanLibrary,
  PlanRecord,
  PlanFinding,
  PlanLine,
  PlanChange,
  planRequests, pendingCorrection,
  samePlan,
  parseCanonicalClaim,
  type EmployeeAudit,
  type Operator,
} from '@rez-claims/contracts';
import { claimForm, planRoute, resolvePlan, scheduleHold } from '@rez-claims/domain';
import type { PrismaClient, Prisma } from './generated/prisma/client.js';
import { balancedReview, planReferenceCheck, impact, pricingDigest, serviceDigest, sameEnrollment } from './planImpact.js';
import { recheckHeldLines } from './planRecheck.js';
import { verifiedEmployerHistory } from './employerEvidence.js';

type Tx = Prisma.TransactionClient;
async function library(tx: Tx) {
  const history = await verifiedEmployerHistory(tx);
  // Avoid loading claim-level snapshots for ordinary library and finding reads.
  const reviewed = new Set(
    (
      await tx.$queryRaw<{ id: string }[]>`SELECT id FROM local_plan_events WHERE impact_snapshot IS NOT NULL`
    ).map((r) => r.id),
  );
  const events = (
    await tx.local_plan_events.findMany({
      omit: { impact_snapshot: true },
      orderBy: [{ at: 'desc' }, { id: 'asc' }],
    })
  ).map((row) => PlanEvent.parse({ ...row, hasImpact: reviewed.has(row.id), at: row.at.toISOString() }));
  const routes = history.flatMap(({ change, at }) => (change.action === 'add_route' ? [{ ...change, recordedAt: at }] : []));
  const scopes = [
    ...new Map(routes.map(({ group, plan }) => [group + '/' + plan, { group, plan }])).values(),
  ];
  const coverage = history.flatMap(({ change, at }) =>
    change.action === 'add_coverage' ? [{ ...change, recordedAt: at }] : [],
  );
  return { events, scopes, coverage, routes };
}

async function inspect(tx: Tx, lib: Awaited<ReturnType<typeof library>>, id: string, role: Operator) {
  await requirePlanCorrespondence(tx, [id]);
  const c = await tx.local_claims.findUniqueOrThrow({
    where: { id },
    include: { updates: { orderBy: { revision: 'desc' } } },
  });
  if ((await patientLinkFindings(tx,undefined,id)).size) throw Error('STALE');
  const claim = parseCanonicalClaim(c.canonical);
  const lines = claim.lines;
  const line = lines[0];
  if (lines.length !== 1 || !line?.code) throw Error('SINGLE_LINE_REQUIRED');
  const asOf = new Date().toISOString();
  const result = resolvePlan(lib.events, lib.coverage, {
    personId: c.person_id,
    submittedGroup: claim.syntheticParties?.groupNumber,
    date: line.serviceDate,
    service: line.code,
    asOf,
  });
  const route = result.group && result.plan ? planRoute(lib.routes, {
    form: claimForm(claim), group: result.group, plan: result.plan, date: line.serviceDate, asOf,
  }) : result.status === 'Group conflict' ? { status: result.status } as const : undefined;
  let routing: PlanFinding['routing'];
  if (route?.status === 'Routed') {
    const schedule = await tx.fee_schedules.findUnique({
      where: { version: route.schedule },
      select: { status: true, signed_by: true, effective_from: true, effective_through: true },
    });
    const period = schedule && {
      effectiveFrom: schedule.effective_from.toISOString().slice(0, 10),
      effectiveThrough: schedule.effective_through.toISOString().slice(0, 10),
    };
    const status = !schedule || !period ? 'Missing schedule'
      : schedule.status !== 'SIGNED' || !schedule.signed_by?.trim() ? 'Unsigned schedule'
      : scheduleHold({status: 'SIGNED', signedBy: schedule.signed_by, ...period}, [line.serviceDate])
        ? 'Outside effective dates' : 'Signed schedule';
    routing = { ...route, ...period, status };
  } else routing = route;
  const evidence = PlanRecord.safeParse(c.updates.find((u) => u.plan_record)?.plan_record).data;
  const proposal =
    (evidence?.step === 'VERIFY' || evidence?.step === 'DRAFT' || evidence?.step === 'CORRECT') &&
    !evidence.ruleId && evidence.reference &&
    result.group &&
    result.plan === evidence.reference.plan
      ? PlanLine.parse({
          group: result.group,
          service: line.code,
          reference: evidence.reference,
        })
      : undefined;
  const requests = planRequests(lib.events);
  const open = requests.find((r) => !r.decision && proposal && samePlan(r.line, proposal));
  const linked = requests.find((r) => r.decision?.action !== 'reject' && r.links.some((l) => l.claim === id));
  // A historical claim link prevents duplicate submissions but cannot override
  // the current comparison or disclose an unrelated enrollment's request.
  const visibleLink = result.status !== 'Conflicting provisions' && linked && linked.line.group === result.group &&
    linked.line.reference.plan === result.plan && linked.line.service === line.code &&
    linked.line.reference.start <= line.serviceDate && line.serviceDate <= linked.line.reference.end &&
    (!linked.decision || result.status === 'Matched') ? linked : undefined;
  const previous = requests.filter(r => proposal && samePlan(r.line, proposal));
  const base = Math.max(0, ...previous.map(r => r.version));
  const correction = pendingCorrection(previous,proposal,evidence?.written);
  const reviewable = result.status !== 'Conflicting provisions' && !correction &&
    !!proposal && !!evidence?.written &&
    !linked &&
    !previous.some(r => {
      if (r.decision?.action !== 'publish') return false;
      const a = r.line.reference, b = proposal.reference;
      return a.start <= b.end && b.start <= a.end && (a.start !== b.start || a.end !== b.end);
    }) &&
    (!result.reference || !isDeepStrictEqual(result.reference, proposal.reference)) &&
    c.claim_state === 'HELD' &&
    c.payment_state === 'NONE' &&
    c.remit_state === 'NONE' &&
    c.reasons.length === 1 &&
    c.reasons[0] === 'ZERO_PAY_REVIEW' &&
    (role === 'sandbox' ||
      (role === 'benefits' && c.owner === 'BENEFITS') ||
      (role === 'reviewer' && c.owner === 'REVIEWER'));
  const pending = reviewable && open ? {
    version: open.version,
    reference: open.line.reference,
    matches: isDeepStrictEqual(open.line, proposal),
  } : undefined;
  const canSubmit = reviewable && (!pending || pending.matches);
  return {
    written: evidence?.written,
    proposal: evidence?.step === 'VERIFY' ? proposal : undefined,
    base,
    batch: c.batch_id,
    finding: PlanFinding.parse({
      ...result,
      correction,
      routing,
      claim: id,
      revision: c.version,
      service: line.code,
      date: line.serviceDate,
      asOf,
      pending,
      candidate: pending?.matches ? open?.id : undefined,
      linked: visibleLink?.id,
      linkedVersion: visibleLink?.version,
      canLink: canSubmit && evidence?.step === 'VERIFY',
      linkBase: canSubmit && evidence?.step === 'VERIFY' ? base : undefined,
      draftBase: canSubmit && evidence?.step !== 'VERIFY' ? base : undefined,
      linkedStatus: !visibleLink ? undefined : !visibleLink.decision ? 'Pending approval'
        : visibleLink.id === result.request ? 'Approved for comparison' : 'Historical comparison',
    }),
  };
}

export async function currentPlanFinding(tx: Tx, id: string, role: Operator) {
  return (await inspect(tx, await library(tx), id, role)).finding;
}

function comparisonAccess(role: Operator, employee?: EmployeeAudit) {
  return role === 'sandbox'
    ? !employee
    : role === 'admin' && employee?.role === 'admin' && !!employee.employeeId;
}

// Compare the immutable plan events and audit records before relying on an identity.
async function planAttribution(tx: Tx, events: PlanEvent[]) {
  const records = await tx.audit_events.findMany({
    where: { entity: 'plan_change', entity_id: { in: events.map((e) => e.id) } },
    select: { id: true, entity_id: true, employee_id: true, employee_role: true,
      actor: true, action: true },
  });
  const index = new Map(records.map((r) => [r.entity_id, r]));
  if (!events.length || records.length !== events.length || index.size !== events.length)
    throw Error('FORBIDDEN');
  for (const event of events) {
    const audit = index.get(event.id);
    const action = event.correction ? 'PLAN_REQUEST_CHANGES' : 'PLAN_' + event.action.toUpperCase();
    if (!audit || audit.action !== action || audit.actor !== event.actor ||
        audit.employee_role !== (audit.employee_id ? event.actor : null))
      throw Error('FORBIDDEN');
  }
  return index;
}

// Recording and verifying a claim response may precede the link and involve
// different employees. Only consider evidence up to the linked revision.
async function evidenceContributors(tx: Tx, events: PlanEvent[]) {
  const links = events.filter(e => e.claim !== null);
  if (links.some(e => !e.revision)) throw Error('FORBIDDEN');
  if (!links.length) return [];
  await requirePlanCorrespondence(tx, links.map(link => link.claim!));
  const rows = await tx.local_review_actions.findMany({
    where: { claim_id: { in: links.map(e => e.claim!) } },
    select: { claim_id: true, revision: true, plan_record: true },
    orderBy: { revision: 'desc' },
  });
  const byClaim = new Map<string, typeof rows>();
  for (const row of rows) {
    if (!row.plan_record) continue;
    const group = byClaim.get(row.claim_id) ?? [];
    group.push(row);
    byClaim.set(row.claim_id, group);
  }
  const signed = links.flatMap(link => {
    const evidence = (byClaim.get(link.claim!) ?? []).filter(r => r.revision <= link.revision!)
      .slice(0, 2).map(r => ({ ...r, record: PlanRecord.parse(r.plan_record) }));
    if (evidence[0]?.record.step !== 'VERIFY' || !['DRAFT','CORRECT'].includes(evidence[1]?.record.step ?? '') ||
        evidence.some(({ record }) => record.ruleId || !record.written ||
          JSON.stringify(record.written) !== JSON.stringify(link.written) ||
          JSON.stringify(record.reference) !== JSON.stringify(link.line.reference)))
      throw Error('FORBIDDEN');
    return evidence;
  });
  const audit = await tx.audit_events.findMany({
    where: { entity: 'local_claim', id: { in: signed.map(r => r.record.event) } },
    select: { id: true, entity_id: true, review_revision: true, action: true, employee_id: true },
  });
  const byId = new Map(audit.map(a => [a.id,a]));
  return signed.map(({record, claim_id, revision}) => {
    const entry = byId.get(record.event);
    if (!entry || entry.entity_id !== claim_id || entry.review_revision !== revision ||
        entry.action !== 'PLAN_EVIDENCE_' + record.step ||
        entry.employee_id !== (record.employee?.toLowerCase() ?? null)) throw Error('FORBIDDEN');
    return entry.employee_id;
  });
}

// PostgreSQL returns UUIDs in lowercase, regardless of how the session supplied them.
function decisionAccess(contributors: (string | null)[], reviewer: string | null): PlanPreview['decisionAccess'] {
  if (!contributors.length) return 'unverified';
  if (reviewer && contributors.some(author=>author?.toLowerCase() === reviewer.toLowerCase()))
    return 'contributor';
  if (contributors.some(author=>Boolean(author) !== Boolean(reviewer))) return 'session';
  return 'eligible';
}

function requireIndependent(contributors: (string | null)[], reviewer: string | null) {
  if (decisionAccess(contributors,reviewer) !== 'eligible') throw Error('FORBIDDEN');
}

async function checkRequest(tx: Tx, events: PlanEvent[], reviewer: string | null) {
  const audit = await planAttribution(tx, events);
  return decisionAccess([
    ...[...audit.values()].map(a=>a.employee_id),
    ...await evidenceContributors(tx,events),
  ],reviewer);
}

export async function savePlanChange(
  tx: Tx, input: PlanChange, role: Operator, employee?: EmployeeAudit,
) {
  const change = PlanChange.parse(input);
  if (employee && role !== employee.role) throw Error('FORBIDDEN');
  if (
    role !== 'sandbox' &&
    !((change.action === 'publish' || change.action === 'reject') && comparisonAccess(role, employee)) &&
    !(change.action === 'link' && role === 'reviewer') &&
    !(change.action === 'propose' && role === 'benefits') &&
    !(change.action === 'link' && role === 'benefits')
  )
    throw Error('FORBIDDEN');
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(70412026)`;
  if (change.action === 'link')
    await tx.$queryRaw`SELECT id FROM local_claims WHERE id=${change.claim}::uuid FOR UPDATE`;
  const lib = await library(tx);
  const requests = planRequests(lib.events);
  const id: string = randomUUID();
  let action: PlanEvent['action'] = change.action;
  let claim = null,
    batch = null,
    revision = null,
    request = id;
  let line: PlanLine, version: number;
  let written: PlanEvent['written'];
  let snapshot: Awaited<ReturnType<typeof impact>> | undefined;
  if (change.action === 'publish' || change.action === 'reject') {
    const row = requests.find((e) => e.id === change.target);
    if (!row || row.decision) throw Error('STALE');
    const access = await checkRequest(tx,lib.events.filter(e=>e.request===row.id),employee?.employeeId ?? null);
    if (access !== 'eligible') throw Error('FORBIDDEN');
    snapshot = await impact(tx, lib, change.target);
    if (change.digest !== snapshot.digest) throw Error('STALE');
    if (change.action === 'publish' && snapshot.conflicts.length) throw Error('STALE');
    line = row.line;
    version = row.version;
    request = row.id;
    if (action === 'publish') {
      for (const link of row.links) {
        const now = await inspect(tx, lib, link.claim!, role);
        if (!now.proposal || JSON.stringify(now.proposal) !== JSON.stringify(line))
          throw Error('STALE');
      }
    }
  } else {
    if (change.action === 'link') {
      const { proposal, finding, batch: run, base, written: source } = await inspect(tx, lib, change.claim, role);
      written = source;
      if (
        !proposal ||
        !finding.canLink ||
        change.group !== finding.group || change.base !== base ||
        finding.revision !== change.revision ||
        finding.candidate !== change.target
      )
        throw Error('STALE');
      line = proposal;
      claim = change.claim;
      batch = run;
      revision = change.revision;
      if (change.target) {
        const sources = await planAttribution(tx, lib.events.filter((e) => e.request === change.target));
        if ([...sources.values()].some((a) => Boolean(a.employee_id) !== Boolean(employee)))
          throw Error('FORBIDDEN');
        request = change.target;
      } else action = 'propose';
    } else if (change.action === 'propose') {
      line = change.line;
      written = change.written;
    }
    else throw Error('INVALID');
    if (!written || written.received > new Date().toISOString().slice(0,10)) throw Error('INVALID_SOURCE');
    const prior = requests.filter((r) => samePlan(r.line, line));
    const last = Math.max(0, ...prior.map((r) => r.version));
    if (change.action === 'propose' && change.base !== last) throw Error('STALE');
    if (action === 'propose' && pendingCorrection(prior,line,written)) throw Error('UNCHANGED');
    if (action === 'propose' && prior.some((r) => !r.decision)) throw Error('OPEN_REQUEST');
    version = action === 'propose' ? last + 1 : last;
  }
  if (action !== 'reject') {
    if (!lib.scopes.some((s) => s.group === line.group && s.plan === line.reference.plan))
      throw Error('SCOPE');
    const next = line.reference;
    for (const r of requests.filter(
      (r) => r.decision?.action === 'publish' && samePlan(r.line, line),
    )) {
      const prev = r.line.reference;
      if (
        prev.start <= next.end &&
        next.start <= prev.end &&
        (prev.start !== next.start || prev.end !== next.end)
      )
        throw Error('OVERLAP');
    }
  }
  const row = await tx.local_plan_events.create({
    data: {
      id,
      request,
      action,
      actor: role,
      version,
      line,
      claim,
      batch,
      revision,
      ...(change.action === 'link' && {confirmed_base: change.base}),
      ...(change.action === 'reject' && change.correction && {correction: change.correction}),
      ...(written && { written }),
      ...(snapshot && { impact_snapshot: snapshot }),
    },
  });
  if (action === 'publish') {
    if (!snapshot) throw Error('STALE');
    await recheckHeldLines(tx, await library(tx), snapshot, id);
  }
  await tx.audit_events.create({
    data: {
      entity: 'plan_change',
      at: row.at,
      entity_id: id,
      actor: role,
      action: row.correction ? 'PLAN_REQUEST_CHANGES' : 'PLAN_' + action.toUpperCase(),
      ...(employee && {
        employee_id: employee.employeeId,
        employee_role: employee.role,
      }),
    },
  });
  return PlanEvent.parse({ ...row, at: row.at.toISOString() });
}

export function planManager(db: PrismaClient) {
  return {
    async planDecision(id: string, role: Operator, employee?: EmployeeAudit) {
      if (!comparisonAccess(role, employee)) throw Error('FORBIDDEN');
      const decision = await db.local_plan_events.findUniqueOrThrow({ where: { id } });
      if (!decision.impact_snapshot) throw Error('UNAVAILABLE');
      const results = await db.local_plan_rechecks.findMany({
        where: { decision: id },
        orderBy: [{ claim: 'asc' }, { line_no: 'asc' }],
      });
      const events = await db.local_plan_events.findMany({
        where: { request: decision.request },
        omit: { impact_snapshot: true },
      });
      const history = events.map((e) => PlanEvent.parse({ ...e, at: e.at.toISOString() }));
      const audit = await planAttribution(db, history);
      const entry = audit.get(decision.id);
      if (!entry || (decision.actor === 'admin' ? !entry.employee_id : decision.actor !== 'sandbox' || !!entry.employee_id))
        throw Error('UNAVAILABLE');
      requireIndependent(
        [
          ...[...audit.values()].filter((a) => a.entity_id !== decision.id).map((a) => a.employee_id),
          ...await evidenceContributors(db, history),
        ],
        entry.employee_id,
      );
      return PlanDecisionEvidence.parse({
        decision: { ...decision, at: decision.at.toISOString(), hasImpact: true },
        auditId: entry.id,
        employeeId: entry.employee_id,
        impact: decision.impact_snapshot,
        rechecks: results.map((r) => ({ ...r, lineNo: r.line_no })),
      });
    },
    async planImpact(target: string, role: Operator, employee?: EmployeeAudit) {
      if (!comparisonAccess(role, employee)) throw Error('FORBIDDEN');
      return db.$transaction(async (tx) => {
        const lib = await library(tx);
        const snapshot = await impact(tx,lib,target);
        let access: PlanPreview['decisionAccess'];
        try {
          access = await checkRequest(tx,lib.events.filter(e=>e.request===target),employee?.employeeId ?? null);
        } catch (error) {
          if (!(error instanceof Error && error.message === 'FORBIDDEN')) throw error;
          access = 'unverified';
        }
        return PlanPreview.parse({...snapshot, decisionAccess:access});
      }, { isolationLevel:'RepeatableRead' });
    },
    async planReassessments(role: Operator) {
      if (!['admin', 'sandbox', 'reviewer', 'benefits'].includes(role)) throw Error('FORBIDDEN');
      return db.$transaction(
        async (tx) => {
          const lib = await library(tx);
          const now = new Date().toISOString();
          const checks = await tx.$queryRaw<
            {
              claim: string;
              decision: string;
              revision: number;
              line_no: number;
              finding: string;
              person_id: string | null;
              submitted_group: string | null;
              lines: unknown;
              billed: unknown;
              review: unknown;
              batch_id: string;
              owner: string | null;
              escalated: boolean;
              reasons: string[];
            }[]
          >`
          SELECT r.claim,r.decision,r.revision,r.line_no,r.finding,
            c.person_id,c.batch_id,c.owner,c.escalated,c.reasons,
            c.canonical -> 'lines' AS lines,c.canonical -> 'billedCents' AS billed,c.review,
            c.canonical #>> '{syntheticParties,groupNumber}' AS submitted_group
          FROM local_plan_rechecks r JOIN local_claims c ON c.id=r.claim
          WHERE c.claim_state='HELD' AND c.version=r.revision
            AND c.payment_state='NONE' AND c.remit_state='NONE'
          ORDER BY r.at DESC,r.claim,r.line_no`;
          const decisions = await tx.local_plan_events.findMany({
            where: { id: { in: [...new Set(checks.map((c) => c.decision))] }, action: 'publish' },
            select: { id: true, impact_snapshot: true, request: true, version: true, line: true },
          });
          const snapshots = new Map<string, PlanImpact>();
          const disputed = new Set<string>();
          for (const d of decisions) {
            const impact = PlanImpact.parse(d.impact_snapshot);
            const line = PlanLine.parse(d.line);
            if (impact.target !== d.request || impact.version !== d.version) throw Error('STALE');
            if (matchesDecision({...d, line, action:'publish'}, impact)) snapshots.set(d.id, impact);
            else disputed.add(d.id);
          }
          const rowsByDecision = new Map(
            [...snapshots].map(
              ([id, snapshot]) =>
                [
                  id,
                  new Map(snapshot.rows.map((row) => [row.claim + '/' + row.lineNo, row])),
                ] as const,
            ),
          );
          const verified = await planReferenceCheck(tx, checks.map(c => c.batch_id));
          const invalidLinks = await patientLinkIssues(tx,[...new Set(checks.map(c=>c.batch_id))]);
          const damaged = await invalidPlanCorrespondence(tx, checks.map(c => c.claim));
          const result: PlanReassessments = [];
          for (const check of checks) {
            if (invalidLinks.has(check.claim) || damaged.has(check.claim) || disputed.has(check.decision)) continue;
            const team =
              check.escalated && check.owner === 'BENEFITS'
                ? 'Benefits'
                : check.escalated && check.owner === 'PRICING'
                  ? 'Pricing'
                  : 'Claims Review';
            if (
              (role === 'reviewer' && team !== 'Claims Review') ||
              (role === 'benefits' && team !== 'Benefits')
            )
              continue;
            const snapshot = snapshots.get(check.decision);
            const row = rowsByDecision.get(check.decision)?.get(check.claim + '/' + check.line_no);
            if (
              !snapshot ||
              !row?.date ||
              row.revision !== check.revision ||
              !row.service ||
              row.status !== 'held' ||
              row.batch !== check.batch_id
            )
              throw Error('STALE');
            const lines = CanonicalClaim.shape.lines.safeParse(check.lines).data;
            const index = lines?.findIndex(line => line.lineNo === check.line_no) ?? -1;
            const service = lines?.[index];
            if (!service || service.code !== row.service || service.serviceDate !== row.date) continue;
            const review = LocalReview.safeParse(check.review).data;
            const billed = CanonicalClaim.shape.billedCents.safeParse(check.billed).data;
            if (!lines || !review || !verified(check.batch_id, review) || billed === undefined || !balancedReview({ lines, billedCents: billed }, review))
              continue;
            if (row.pricingDigest && pricingDigest({ lines, billedCents: billed }, review) !== row.pricingDigest) continue;
            if (row.serviceDigest && serviceDigest(service, review, index) !== row.serviceDigest) continue;
            if (!sameEnrollment(row.claim,row.enrollmentDigest,lib.coverage,check.person_id,
              check.submitted_group ?? undefined,row.date,now)) continue;
            const match = resolvePlan(lib.events, lib.coverage, {
              personId: check.person_id,
              submittedGroup: check.submitted_group ?? undefined,
              service: row.service,
              date: row.date,
              asOf: now,
            });
            if (
              match.status !== 'Matched' ||
              match.request !== snapshot.target ||
              match.version !== snapshot.version ||
              match.reference.kind !== check.finding
            )
              continue;
            result.push({
              claim: row.claim,
              batch: row.batch,
              revision: row.revision,
              lineNo: check.line_no,
              version: match.version,
              date: row.date,
              service: row.service,
              current: match.reference,
              previous: row.current,
              nextCheck: row.comparison?.nextCheck,
              team,
              otherHolds: check.reasons.some((r) => r !== 'ZERO_PAY_REVIEW'),
            });
          }
          return PlanReassessments.parse(result);
        },
        { isolationLevel: 'RepeatableRead' },
      );
    },
    async planHistory(claim: string, role: Operator) {
      return db.$transaction((tx) => planHistory(tx, claim, role), {
        isolationLevel: 'RepeatableRead',
      });
    },
    async planLibrary() {
      return db.$transaction(async (tx) => PlanLibrary.parse(await library(tx)), {
        isolationLevel: 'RepeatableRead',
      });
    },
    async planFinding(id: string, role: Operator) {
      return db.$transaction(
        async (tx) => (await inspect(tx, await library(tx), id, role)).finding,
        {
          isolationLevel: 'RepeatableRead',
        },
      );
    },
    async planChange(input: PlanChange, role: Operator, employee?: EmployeeAudit,
      authorized?: () => Promise<boolean>) {
      return db.$transaction(async (tx) => {
        const result = await savePlanChange(tx, input, role, employee);
        if (authorized && !(await authorized())) throw Error('SERVICE_DENIED');
        return result;
      }, { isolationLevel: 'Serializable' });
    },
  };
}
