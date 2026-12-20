import { randomUUID } from 'node:crypto';
import {
  PlanEvent,
  PlanLibrary,
  PlanRecord,
  PlanFinding,
  PlanLine,
  PlanChange,
  planRequests,
  samePlan,
  parseCanonicalClaim,
  type EmployeeAudit,
  type Operator,
} from '@rez-claims/contracts';
import { resolvePlan } from '@rez-claims/domain';
import type { PrismaClient, Prisma } from './generated/prisma/client.js';
import { verifiedEmployerHistory } from './employerEvidence.js';

type Tx = Prisma.TransactionClient;
async function library(tx: Tx) {
  const history = await verifiedEmployerHistory(tx);
  const events = (await tx.local_plan_events.findMany({ orderBy: [{ at: 'desc' }, { id: 'asc' }] })).map(
    (row) => PlanEvent.parse({ ...row, at: row.at.toISOString() }),
  );
  const routes = history.flatMap(({ change }) => (change.action === 'add_route' ? [change] : []));
  const scopes = [
    ...new Map(routes.map(({ group, plan }) => [group + '/' + plan, { group, plan }])).values(),
  ];
  const coverage = history.flatMap(({ change, at }) =>
    change.action === 'add_coverage' ? [{ ...change, recordedAt: at }] : [],
  );
  return { events, scopes, coverage };
}

async function inspect(tx: Tx, lib: Awaited<ReturnType<typeof library>>, id: string, role: Operator) {
  const c = await tx.local_claims.findUniqueOrThrow({
    where: { id },
    include: { updates: { orderBy: { revision: 'desc' } } },
  });
  const lines = parseCanonicalClaim(c.canonical).lines;
  const line = lines[0];
  if (lines.length !== 1 || !line?.code) throw Error('SINGLE_LINE_REQUIRED');
  const asOf = new Date().toISOString();
  const result = resolvePlan(lib.events, lib.coverage, {
    personId: c.person_id,
    date: line.serviceDate,
    service: line.code,
    asOf,
  });
  const evidence = PlanRecord.safeParse(c.updates.find((u) => u.plan_record)?.plan_record).data;
  const proposal =
    evidence?.step === 'VERIFY' &&
    evidence.reference &&
    result.group &&
    result.plan === evidence.reference.plan
      ? PlanLine.parse({ group: result.group, service: line.code, reference: evidence.reference })
      : undefined;
  const requests = planRequests(lib.events);
  const open = requests.find((r) => !r.decision && proposal && samePlan(r.line, proposal));
  const linked = requests.find(
    (r) => r.decision?.action !== 'reject' && r.links.some((l) => l.claim === id),
  );
  const canLink =
    !!proposal &&
    !linked &&
    (!open || JSON.stringify(open.line) === JSON.stringify(proposal)) &&
    (!result.reference || JSON.stringify(result.reference) !== JSON.stringify(proposal.reference)) &&
    c.claim_state === 'HELD' &&
    c.payment_state === 'NONE' &&
    c.remit_state === 'NONE' &&
    c.reasons.length === 1 &&
    c.reasons[0] === 'ZERO_PAY_REVIEW' &&
    (role === 'sandbox' ||
      (role === 'benefits' && c.owner === 'BENEFITS') ||
      (role === 'reviewer' && c.owner === 'REVIEWER'));
  return {
    proposal,
    batch: c.batch_id,
    finding: PlanFinding.parse({
      ...result,
      claim: id,
      revision: c.version,
      service: line.code,
      date: line.serviceDate,
      asOf,
      candidate: open?.id,
      linked: linked?.id,
      canLink,
    }),
  };
}

export function planManager(db: PrismaClient) {
  return {
    async planLibrary() {
      return db.$transaction(async (tx) => PlanLibrary.parse(await library(tx)), {
        isolationLevel: 'RepeatableRead',
      });
    },
    async planFinding(id: string, role: Operator) {
      return db.$transaction(async (tx) => (await inspect(tx, await library(tx), id, role)).finding, {
        isolationLevel: 'RepeatableRead',
      });
    },
    async planChange(input: PlanChange, role: Operator, employee?: EmployeeAudit) {
      const change = PlanChange.parse(input);
      if (employee && role !== employee.role) throw Error('FORBIDDEN');
      if (
        role !== 'sandbox' &&
        !(change.action === 'link' && role === 'reviewer') &&
        !(change.action === 'propose' && role === 'benefits') &&
        !(change.action === 'link' && role === 'benefits')
      )
        throw Error('FORBIDDEN');
      return db.$transaction(
        async (tx) => {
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
          if (change.action === 'publish' || change.action === 'reject') {
            const row = requests.find((e) => e.id === change.target);
            if (!row || row.decision) throw Error('STALE');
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
              const { proposal, finding, batch: run } = await inspect(tx, lib, change.claim, role);
              if (
                !proposal ||
                !finding.canLink ||
                finding.revision !== change.revision ||
                finding.candidate !== change.target
              )
                throw Error('STALE');
              line = proposal;
              claim = change.claim;
              batch = run;
              revision = change.revision;
              if (change.target) request = change.target;
              else action = 'propose';
            } else if (change.action === 'propose') line = change.line;
            else throw Error('INVALID');
            const prior = requests.filter((r) => samePlan(r.line, line));
            const last = Math.max(0, ...prior.map((r) => r.version));
            if (change.action === 'propose' && change.base !== last) throw Error('STALE');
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
            data: { id, request, action, actor: role, version, line, claim, batch, revision },
          });
          await tx.audit_events.create({
            data: {
              entity: 'plan_change',
              entity_id: id,
              actor: role,
              action: 'PLAN_' + action.toUpperCase(),
              ...(employee && { employee_id: employee.employeeId, employee_role: employee.role }),
            },
          });
          return PlanEvent.parse({ ...row, at: row.at.toISOString() });
        },
        { isolationLevel: 'Serializable' },
      );
    },
  };
}
