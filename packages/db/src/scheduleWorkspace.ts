import { intakeRejections } from './intakeRejections.js';
import {identifyInquiry,inquiryQueue,inquiryTasks,recordInquiry,verifyCallback} from './employerInquiries.js';
import { configureMailbox, mailboxSetup } from './mailboxSetup.js';
import { financialContacts } from './financialContacts.js';
import { contactOwner, receiptQueue, reviewReceipt, contactViews, receiveContact, recordContact } from './correspondence.js';
import { checkStoredSource } from './lockedSchedule.js';
import { invalidCodingHistory, matchesSubmission } from './codingHistory.js';
import { compareAmendment } from './managedEvidence.js';
import { providerEvidence } from './providerEvidence.js';
import { disputeHistory } from './dispute.js';
import { invalidVoidHistory } from './voidHistory.js';
import { payeeWorkspace } from './payeeWorkspace.js';
import { correctionAudit } from './correctionAudit.js';
import { isDeepStrictEqual } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import {
  ProcessingPolicy,
  rejectedMapping,
  ScheduleCommand,
  ScheduleInbox,
  type EmployeeAudit,
  type decisionLibrary,
  type ManagedSettings,
} from '@rez-claims/contracts';
import type { Prisma, PrismaClient } from './generated/prisma/client.js';
import { indexClaimArchive, inspectTestSubmissions, type ClaimRoute } from '@rez-claims/x12';
import type { createScheduleTasks } from './scheduleTasks.js';
import { serviceCodingIssue } from '@rez-claims/domain';

// Read-only projection. Never change a historical task fingerprint to add display fields.
type Submission = ReturnType<typeof inspectTestSubmissions>[number];
function submittedCoding(item: Submission | undefined, form: string, lines: unknown[] | undefined) {
  if (!item || item.form !== form || item.frequency !== '1' || item.issues.length || item.drugDetail ||
      !(form === '837P' || (form === '837I' && item.facility === '13')) ||
      !isDeepStrictEqual(lines, item.lines.map(l => ({
        line: l.number, billedCents: l.cents, units: l.units, dates: l.dates,
      })))) return;
  const fields = [];
  for (const l of item.lines) {
    if (serviceCodingIssue(l.code, l.modifiers) || l.unitBasis !== 'UN' ||
        (form === '837P' ? !/^\d{2}$/.test(l.pos) : !/^\d{4}$/.test(l.revenue))) return;
    fields.push({
      service: l.code, modifiers: l.modifiers, location: form === '837P' ? l.pos : item.facility,
      revenue: l.revenue || null,
    });
  }
  return fields;
}

// Suppress unsupported proposals on older snapshots until the worker rechecks
// them. Preserve any recorded decision and separately staged audit evidence.
function visibleExposure(data: NonNullable<ScheduleInbox['rows'][number]['exposure']>) {
  if (data.adjustment?.kind !== 'CORRECT_835' || data.bankAmount === data.expected)
    return data;
  const { adjustment, chain, ...prior } = data;
  return prior;
}

export const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
type Tx = Prisma.TransactionClient;
// The worker evaluates archived inputs without an employee. The API supplies
// a session check for every employee command. Guard all return paths, including
// early returns after a response or a linked change of task ownership.
export function scheduleTransaction<T>(
  db: PrismaClient,
  authorized: (() => Promise<boolean>) | undefined,
  work: (tx: Tx) => Promise<T>,
) {
  return db.$transaction(async (tx) => {
    const result = await work(tx);
    if (authorized && !(await authorized())) throw Error('SERVICE_DENIED');
    return result;
  }, { isolationLevel: 'ReadCommitted' });
}

export async function currentPolicy(tx: Tx, p: ProcessingPolicy) {
  const { organization, group: employer_group } = p;
  await tx.$executeRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${JSON.stringify([organization, employer_group])}, 8))`;
  return tx.local_schedule_policies.findFirst({
    where: { organization, employer_group },
    orderBy: { revision: 'desc' },
  });
}
export type ScheduleHost = {
  sourceKey?: import('node:crypto').KeyObject | undefined;
  profiles: readonly unknown[];
  finance?: ManagedSettings['finance'];
  testMailbox?: ManagedSettings['testMailbox'];
  intakeResends?: ManagedSettings['intakeResends'];
  intakeEvidence?: ManagedSettings['intakeEvidence'];
  assignments?: ReadonlyMap<string, ManagedSettings['receipts'][number]>;
  route: ClaimRoute;
  readVerifiedArchive: (hash: string) => Promise<Uint8Array | null | undefined>;
};
function summary(p: ProcessingPolicy) {
  const { mappings, sourceSha256, providerRoster, ...profile } = p;
  return {
    ...profile,
    ...(providerRoster && { rosterVersion: providerRoster.version }),
    fingerprint: digest(p),
  };
}

// One trusted host per employer scope. Only preconfigured profiles can be selected.
export function scheduleWorkspace(
  db: PrismaClient,
  evaluate: ReturnType<typeof createScheduleTasks>['evaluate'],
  host: ScheduleHost,
  library: ReturnType<typeof decisionLibrary>,
  guide?: ManagedSettings['guidance'],
) {
  function currentGuide(
    value: unknown,
    basis: string | undefined,
    matches: boolean | undefined,
    inspected: boolean,
  ) {
    if (!guide || !value || matches === undefined || basis !== (matches ? 'APPLICABLE' : 'CONFLICT'))
      return null;
    const instruction = 'hold/CODE_NOT_ON_SCHEDULE';
    const { question, evidence: sources } = library.instruction(instruction);
    const { version, provider } = guide;
    const result = matches ? guide.signed : guide.missing;
    if (!isDeepStrictEqual(value, { version, provider, instruction, question, sources, ...result }))
      return null;
    return inspected ? { provider, question, ...result } : { provider, action: null };
  }
  const profiles = host.profiles.map((p) => ProcessingPolicy.parse(p));
  const first = profiles[0];
  if (
    !first ||
    profiles.some((p) => p.organization !== first.organization || p.group !== first.group) ||
    new Set(profiles.map((p) => p.revision)).size !== profiles.length
  )
    throw Error('INVALID_SCOPE');
  const rosterVersions = new Map<string, string>();
  for (const p of profiles) {
    const r = p.providerRoster;
    if (!r) continue;
    if (
      r.organization !== p.organization ||
      r.group !== p.group ||
      (rosterVersions.has(r.version) && rosterVersions.get(r.version) !== digest(r))
    )
      throw Error('INVALID_ROSTER_SCOPE');
    rosterVersions.set(r.version, digest(r));
  }
  const scope = first;
  const route = structuredClone(host.route);
  async function active(tx: Tx) {
    const row = await currentPolicy(tx, scope);
    if (!row) return null;
    const profile = profiles.find(
      (p) => digest(p) === row.policy_hash && p.revision === row.revision,
    );
    if (!profile) throw Error('UNKNOWN_POLICY');
    return profile;
  }
  async function load(receiptId: string) {
    const receipt = await db.inbound_files.findUniqueOrThrow({ where: { receipt_id: receiptId } });
    const bytes = await host.readVerifiedArchive(receipt.sha256);
    if (!bytes) throw Error('ARCHIVE_READ_FAILED');
    return bytes;
  }
  // A changed scope must not silently discard work from an earlier activation.
  async function stale(tx: Tx, p: ProcessingPolicy) {
    return tx.$queryRaw<Array<{ receipt: string; ordinal: number }>>`
 SELECT t.receipt_id AS receipt,t.ordinal FROM local_schedule_tasks t
 JOIN local_schedule_policies a ON a.policy_hash=t.policy_hash
 WHERE a.organization=${p.organization} AND a.employer_group=${p.group} AND a.revision<${p.revision}
 AND NOT EXISTS (SELECT 1 FROM local_schedule_tasks n WHERE n.receipt_id=t.receipt_id AND n.ordinal=t.ordinal AND n.revision>t.revision)
 ORDER BY t.receipt_id,t.ordinal`;
  }
  async function contactCases(tx: Tx, p: ProcessingPolicy) {
    // Project only signed, outstanding source questions into Claims Review.
    // Pricing retains the task, its evidence and all write authority.
    const sourceRequests = [];
    const candidates = await tx.$queryRaw<Array<{
      requestId: string; line: string; revision: number; correction: boolean;
      responses: number; receipt: string; ordinal: number; archive: string; assignmentHash: string;
    }>>`
      SELECT (SELECT count(*)::integer FROM local_coding_events WHERE request_id=old.id) AS responses, old.id AS "requestId", old.evidence#>>'{rateEvidence,line}' AS line,
        old.revision, t.receipt_id AS receipt, t.ordinal, f.sha256 AS archive,
        t.evidence->>'assignmentHash' AS "assignmentHash",
        COALESCE(event.result='CORRECTION_REQUIRED',false) AS correction
      FROM local_schedule_tasks t
      JOIN inbound_files f ON f.receipt_id=t.receipt_id AND f.sha256=t.evidence->>'archive'
      JOIN local_schedule_tasks old ON old.receipt_id=t.receipt_id AND old.ordinal=t.ordinal
        AND old.revision<=t.revision
      JOIN local_schedule_reviews r ON r.task_id=old.id AND r.outcome='SOURCE_CODING'
      LEFT JOIN LATERAL (
        SELECT result FROM local_coding_events WHERE request_id=old.id AND result<>'INCOMPLETE'
        ORDER BY sequence DESC LIMIT 1
      ) event ON true
      WHERE t.policy_hash=${digest(p)} AND t.policy_revision=${p.revision} AND t.evidence->>'owner'='pricing'
        AND t.evidence->>'organization'=${p.organization} AND t.evidence->>'group'=${p.group}
        AND (event.result IS NULL OR event.result='CORRECTION_REQUIRED')
        AND NOT EXISTS (SELECT 1 FROM local_schedule_tasks n WHERE n.receipt_id=t.receipt_id
          AND n.ordinal=t.ordinal AND n.revision>t.revision)
      ORDER BY old.id`;
    const terms = await tx.$queryRaw<(typeof candidates)[number][]>`
      SELECT t.id AS "requestId",t.evidence#>>'{rateEvidence,line}' AS line,t.revision,
        t.receipt_id AS receipt,t.ordinal,f.sha256 AS archive,t.evidence->>'assignmentHash' AS "assignmentHash",
        false AS correction,0 AS responses
      FROM local_schedule_tasks t
      JOIN inbound_files f ON f.receipt_id=t.receipt_id AND f.sha256=t.evidence->>'archive'
      JOIN local_schedule_reviews r ON r.task_id=t.id AND r.confirmed AND r.outcome='REQUEST_EVIDENCE'
      JOIN audit_events a ON a.id=r.event_id AND a.entity='schedule_task' AND a.entity_id=t.id
        AND a.action=r.outcome AND a.actor='pricing' AND a.employee_role='pricing' AND a.employee_id IS NOT NULL
      WHERE t.policy_hash=${digest(p)} AND t.policy_revision=${p.revision} AND t.evidence->>'owner'='pricing'
        AND t.evidence->>'organization'=${p.organization} AND t.evidence->>'group'=${p.group}
        AND t.evidence#>>'{rateEvidence,line}'=t.evidence#>>'{gate,line}'
        AND EXISTS (SELECT 1 FROM local_schedule_steps s JOIN audit_events i ON i.id=s.event_id
          WHERE s.task_id=t.id AND s.step='INSPECT' AND i.entity='schedule_task' AND i.entity_id=t.id
            AND i.actor='pricing' AND i.employee_role='pricing' AND i.action='INSPECT'
            AND i.employee_id=a.employee_id AND i.at<=a.at)
        AND NOT EXISTS (SELECT 1 FROM local_schedule_tasks n WHERE n.receipt_id=t.receipt_id
          AND n.ordinal=t.ordinal AND n.revision>t.revision)`;
    const invalid = await invalidCodingHistory(tx, p, [...candidates,...terms]);
    for (const {receipt, ordinal, archive, assignmentHash, ...request} of candidates) {
      const key = receipt + '/' + ordinal;
      const assignment = host.assignments?.get(key);
      if (invalid.has(key) || !assignment || assignment.sha256 !== archive ||
          digest(assignment) !== assignmentHash) continue;
      sourceRequests.push(request);
    }
    for (const {receipt,ordinal,archive,assignmentHash,...request} of terms) {
      const key=receipt+'/'+ordinal;
      const assignment=host.assignments?.get(key);
      if (invalid.has(key) || !assignment || assignment.sha256!==archive || digest(assignment)!==assignmentHash) continue;
      sourceRequests.push({...request,terms:true});
    }
    if (p.providerRoster) {
      const roster=await tx.$queryRaw<Array<{requestId:string;receipt:string;ordinal:number;revision:number;archive:string;
        assignmentHash:string}>>`
        SELECT t.id AS "requestId",t.receipt_id AS receipt,t.ordinal,t.revision,f.sha256 AS archive,
          t.evidence->>'assignmentHash' AS "assignmentHash"
        FROM local_schedule_tasks t
        JOIN inbound_files f ON f.receipt_id=t.receipt_id AND f.sha256=t.evidence->>'archive'
        JOIN local_schedule_reviews r ON r.task_id=t.id AND r.confirmed AND r.outcome='REQUEST_EVIDENCE'
        JOIN audit_events a ON a.id=r.event_id AND a.entity='schedule_task' AND a.entity_id=t.id
          AND a.action=r.outcome AND a.actor='benefits' AND a.employee_role='benefits' AND a.employee_id IS NOT NULL
        WHERE t.policy_hash=${digest(p)} AND t.policy_revision=${p.revision} AND t.evidence->>'owner'='benefits'
          AND t.evidence->>'organization'=${p.organization} AND t.evidence->>'group'=${p.group}
          AND t.evidence#>>'{participation,version}'=${p.providerRoster.version}
          AND NOT EXISTS (SELECT 1 FROM local_schedule_tasks n WHERE n.receipt_id=t.receipt_id
            AND n.ordinal=t.ordinal AND n.revision>t.revision)`;
      for (const item of roster) {
        const assignment=host.assignments?.get(item.receipt+'/'+item.ordinal);
        if (!assignment || assignment.sha256!==item.archive || digest(assignment)!==item.assignmentHash) continue;
        sourceRequests.push({requestId:item.requestId,line:'all',revision:item.revision,
          correction:false,responses:0,roster:true});
      }
    }
    const setup=await mailboxSetup(tx,p,host.testMailbox);
    sourceRequests.push(...await financialContacts(tx,p,host.assignments,digest));
    return contactViews(tx,p,sourceRequests,setup.enabled ? host.testMailbox : undefined,setup.sequence);
  }
  return {
    // Internal receipt worker only. This is deliberately absent from the HTTP command surface.
    async receiveTestReceipt(input:unknown) {
      const mailbox = host.testMailbox?.mailbox;
      if (!mailbox) throw Error('MAILBOX_DISABLED');
      return db.$transaction(async tx => {
        const p = await active(tx);
        if (!p) throw Error('NO_POLICY');
        if (!(await mailboxSetup(tx,p,host.testMailbox)).enabled) throw Error('MAILBOX_DISABLED');
        return receiveContact(tx,p,mailbox,await contactCases(tx,p),input);
      });
    },
    intakeRejections: intakeRejections(db, host, active, digest),
    ...(host.finance && {payees:payeeWorkspace(db, host, profiles, host.finance, library)}),
    async correctionExport(employee: EmployeeAudit, requestId: string) {
      return db.$transaction(
        async (tx) => {
          const p = await active(tx);
          if (!p) throw Error('NO_POLICY');
          return correctionAudit(tx, employee, p, requestId);
        },
        { isolationLevel: 'RepeatableRead' },
      );
    },
    async activeRevision() {
      return (await db.$transaction(active))?.revision ?? null;
    },
    async recheck() {
      const { profile, rows } = await db.$transaction(async (tx) => {
        const profile = await active(tx);
        if (!profile) throw Error('NO_POLICY');
        return { profile, rows: await stale(tx, profile) };
      });
      let failed = 0;
      for (const { receipt, ordinal } of rows) {
        try {
          await evaluate(receipt, ordinal, await load(receipt), route, profile);
        } catch {
          failed++;
        }
      }
      return { checked: rows.length - failed, failed };
    },
    async process(receiptId: string, ordinal: number, intakeRevision?: number) {
      const p = await db.$transaction(active);
      if (!p) throw Error('NO_POLICY');
      // Intake checked quarantine for this revision. Evaluation rechecks the
      // selected policy under the employer lock before writing a task.
      if (intakeRevision !== undefined && p.revision !== intakeRevision) throw Error('STALE_POLICY');
      return evaluate(receiptId, ordinal, await load(receiptId), route, p);
    },
    async inbox(employee: EmployeeAudit, selected?: string, authorized?: () => Promise<boolean>) {
      // Never read a whole queue of files or accept a browser-supplied archive key.
      // Release the policy lock before reading storage. The query below resolves the
      // current policy, revision and assignment again after the read.
      let verified: { task: string; hash: string; item: Submission } | undefined;
      if (employee.role === 'pricing' && selected) {
        const source = await db.$transaction(async tx => {
          const profile = await active(tx);
          if (!profile) return;
          const matches = await tx.$queryRaw<Array<{
            task: string; receipt: string; ordinal: number; hash: string; assignment: string | null;
          }>>`
            SELECT t.id AS task,t.receipt_id AS receipt,t.ordinal,f.sha256 AS hash,
                   t.evidence->>'assignmentHash' AS assignment
            FROM local_schedule_tasks t JOIN inbound_files f ON f.receipt_id=t.receipt_id
            WHERE t.policy_hash=${digest(profile)} AND t.fingerprint=${selected}
              AND t.evidence->>'owner'='pricing' AND t.evidence->>'archive'=f.sha256
              AND t.evidence->>'organization'=${profile.organization}
              AND t.evidence->>'group'=${profile.group}
              AND NOT EXISTS (SELECT 1 FROM local_schedule_tasks n WHERE n.receipt_id=t.receipt_id
                AND n.ordinal=t.ordinal AND n.revision>t.revision)
            LIMIT 2`;
          const match = matches[0];
          if (matches.length !== 1 || !match) return;
          const assignment = host.assignments?.get(match.receipt + '/' + match.ordinal);
          if (host.assignments && (!assignment || assignment.sha256 !== match.hash ||
            digest(assignment) !== match.assignment)) return;
          return { ...match, group: profile.group };
        });
        if (source) {
          if (authorized && !(await authorized())) throw Error('SERVICE_DENIED');
          let bytes: Uint8Array | null | undefined;
          try {
            bytes = await host.readVerifiedArchive(source.hash);
          } catch {
            // A storage failure leaves the task blocked until a successful retry.
            bytes = null;
          }
          if (authorized && !(await authorized())) throw Error('SERVICE_DENIED');
          if (bytes && createHash('sha256').update(bytes).digest('hex') === source.hash) {
            try {
              const item = inspectTestSubmissions(bytes)[source.ordinal - 1];
              if (item?.ordinal === source.ordinal && item.group === source.group)
                verified = { ...source, item };
            } catch {
              // An unreadable submission must not expose a suggestion or enable a decision.
              verified = undefined;
            }
          }
        }
      }
      return db.$transaction(async (tx) => {
        const p = await active(tx);
        const choices =
          employee.role === 'admin'
            ? profiles.filter((v) => v.revision > (p?.revision ?? 0)).map(summary)
            : [];
        const rows = p
          ? await tx.$queryRaw<
              Array<{
                signature: { fingerprint: string; evidence: unknown } | null;
                steps: string[];
                inspected: boolean;
                guidanceDecided: boolean;
                receipt: string;
                taskId: string;
                fingerprint: string;
                ordinal: number;
                revision: number;
                data: {
                  guidance?: { provider: string; action: string };
                  participation?: unknown;
                  confirmedRoster?: string;
                  providerEvent?: string;
                  rateEvidence?: { basis: string };
                  handoffTeam?: string;
                  assignmentHash?: string;
                  replacement?: unknown;
                  settlement?: unknown;
                  unpaidVoid?: unknown;
                  exposure?: ScheduleInbox['rows'][number]['exposure'];
                  amendment?: {
                    differences?: string[];
                    submitted: string;
                    submittedModifiers: string[];
                    location: string;
                    submittedLocation: string;
                    revenue?: string;
                    submittedRevenue?: string;
                    document: string;
                    from: string;
                    through: string;
                    service: string;
                    modifier: string | null;
                    matches: boolean;
                  };
                  archive: string;
                  lines?: unknown[];
                  form: string;
                  schedule: string;
                  gate: { reason: string; line: string | null; status: string; matches: { line: string; entry: string }[] };
                  followup?: string;
                };
                codingHistory: { line: string; route: string; rejected: unknown[] }[];
                providerHistory: unknown;
                pricingHistory: unknown;
                disputes: unknown;
                requested: Date | null;
                outcome: string | null;
              }>
            >`
 SELECT (
   SELECT jsonb_build_object('fingerprint',old.fingerprint,'evidence',old.evidence)
   FROM local_schedule_tasks old
   JOIN local_schedule_reviews approval ON approval.task_id=old.id AND approval.confirmed
   JOIN audit_events ev ON ev.id=approval.event_id AND ev.entity='schedule_task' AND ev.entity_id=old.id
   WHERE ev.id::text=t.evidence->>'providerEvent' AND approval.outcome='CONFIRM_PROVIDER'
     AND ev.action=approval.outcome AND ev.actor='benefits' AND ev.employee_role='benefits'
     AND ev.employee_id IS NOT NULL AND old.receipt_id=t.receipt_id AND old.ordinal=t.ordinal
     AND old.policy_hash=t.policy_hash AND old.policy_revision=t.policy_revision AND old.revision<t.revision
     AND old.evidence->>'owner'='benefits' AND old.evidence#>>'{participation,matched}'='true'
     AND old.evidence#>>'{participation,version}'=t.evidence->>'confirmedRoster'
     AND old.evidence->>'archive'=t.evidence->>'archive'
     AND old.evidence->>'assignmentHash' IS NOT DISTINCT FROM t.evidence->>'assignmentHash'
     AND NOT EXISTS (SELECT 1 FROM audit_events other WHERE other.entity='schedule_task'
       AND other.entity_id=old.id AND other.id<>ev.id)
 ) AS signature, COALESCE((
 SELECT jsonb_agg(jsonb_build_object(
   'revision',old.revision,'outcome',finding.outcome,
   'recordedAt',to_char(ev.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   'participation',old.evidence->'participation') ORDER BY old.revision DESC)
 FROM local_schedule_tasks old
 JOIN local_schedule_reviews finding ON finding.task_id=old.id AND finding.confirmed
 JOIN audit_events ev ON ev.id=finding.event_id AND ev.entity='schedule_task' AND ev.entity_id=old.id
   AND ev.action=finding.outcome AND ev.employee_role='benefits' AND ev.employee_id IS NOT NULL
 WHERE old.receipt_id=t.receipt_id AND old.ordinal=t.ordinal AND old.revision<t.revision
 AND old.evidence->'participation' IS NOT NULL
 AND finding.outcome IN ('REQUEST_EVIDENCE','CONFIRM_PROVIDER')
 AND old.evidence->>'owner'='benefits' AND t.evidence->>'owner'='benefits'
 AND old.evidence->>'organization'=t.evidence->>'organization'
 AND old.evidence->>'group'=t.evidence->>'group'
 AND old.evidence->>'archive'=t.evidence->>'archive'
 AND old.evidence->>'assignmentHash'=t.evidence->>'assignmentHash'
 ),'[]'::jsonb) AS "providerHistory", COALESCE((
 SELECT jsonb_agg(jsonb_build_object(
   'revision',old.revision,'outcome',finding.outcome,
   'recordedAt',to_char(ev.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   'schedule',old.evidence->>'schedule','reason',old.evidence#>>'{gate,reason}',
   'entries',CASE WHEN finding.outcome='CONFIRM_COMPARISON'
     THEN old.evidence#>'{gate,matches}' ELSE '[]'::jsonb END,
   'line',old.evidence#>>'{rateEvidence,line}','service',old.evidence#>>'{rateEvidence,service}',
   'date',old.evidence#>>'{rateEvidence,date}') ORDER BY old.revision DESC)
 FROM local_schedule_tasks old
 JOIN local_schedule_reviews finding ON finding.task_id=old.id AND finding.confirmed
 JOIN audit_events ev ON ev.id=finding.event_id AND ev.entity='schedule_task' AND ev.entity_id=old.id
   AND ev.action=finding.outcome AND ev.employee_role='pricing' AND ev.employee_id IS NOT NULL
 WHERE old.receipt_id=t.receipt_id AND old.ordinal=t.ordinal AND old.revision<t.revision
 AND finding.outcome IN ('REQUEST_EVIDENCE','CONFIRM_COMPARISON')
 AND old.evidence->>'owner'='pricing' AND t.evidence->>'owner'='pricing'
 AND old.evidence->>'organization'=t.evidence->>'organization'
 AND old.evidence->>'group'=t.evidence->>'group'
 AND old.evidence->>'archive'=t.evidence->>'archive'
 AND old.evidence->>'assignmentHash'=t.evidence->>'assignmentHash'
 ),'[]'::jsonb) AS "pricingHistory", COALESCE((
 SELECT jsonb_agg(jsonb_build_object('requestId',old.id,'reason',d.reason,'amount',d.amount,
 'deadline',to_char(d.deadline,'YYYY-MM-DD'),'reference',d.reference,
 'contract',old.evidence->>'schedule','owner',old.evidence->>'owner',
 'postingConfirmation',(SELECT jsonb_build_object(
 'reference',proof.evidence#>>'{exposure,adjustment,posting}',
 'amount',proof.evidence#>'{exposure,adjustment,posted}', 'current',proof.id=t.id,
 'recordedAt',to_char(ev.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
 FROM local_posting_confirmations pc JOIN audit_events ev ON ev.id=pc.event_id
 JOIN local_schedule_tasks proof ON proof.id=pc.task_id
 JOIN local_dispute_events auth ON auth.event_id=pc.authorization_id
 WHERE auth.request_id=old.id AND auth.decision='AUTHORIZE'
 AND proof.receipt_id=t.receipt_id AND proof.ordinal=t.ordinal
 AND proof.evidence#>>'{exposure,postingCandidate}'=old.id::text
 AND ev.entity='schedule_task' AND ev.entity_id=proof.id AND ev.action='CONFIRM_POSTING'
 AND ev.actor='finance' AND ev.employee_role='finance' AND ev.employee_id IS NOT NULL),
 'staged',(SELECT jsonb_build_object('chain',q.chain,'recordedAt',to_char(ev.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
 FROM local_correction_chains q JOIN audit_events ev ON ev.id=q.event_id
 JOIN local_dispute_events auth ON auth.event_id=q.authorization_id WHERE auth.request_id=old.id),
 'events',(SELECT jsonb_agg(jsonb_build_object('decision',e.decision,'reference',e.reference,
 'adjustment',e.adjustment,'current',e.task_id=t.id,
 'mine',a.employee_id=${employee.employeeId}::uuid,
 'recordedAt',to_char(a.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY e.sequence)
 FROM local_dispute_events e JOIN audit_events a ON a.id=e.event_id WHERE e.request_id=old.id))
 ORDER BY old.revision)
 FROM local_schedule_tasks old JOIN local_dispute_events d ON d.request_id=old.id AND d.sequence=1
 WHERE old.receipt_id=t.receipt_id AND old.ordinal=t.ordinal AND old.revision<=t.revision
 AND old.evidence->>'archive'=t.evidence->>'archive' AND old.evidence->>'owner'=t.evidence->>'owner'
 AND old.evidence->>'organization'=t.evidence->>'organization'
 AND old.evidence->>'group'=t.evidence->>'group'
 ),'[]'::jsonb) AS disputes, COALESCE((
 SELECT jsonb_agg(jsonb_build_object('revision',old.revision,'route',finding.outcome,'requestId',old.id,
 'rejected',COALESCE((SELECT jsonb_agg(jsonb_build_object('schedule',checked.evidence->'schedule',
 'gate',jsonb_build_object('matches',checked.evidence#>'{gate,matches}')))
 FROM local_coding_events log JOIN local_schedule_tasks checked ON checked.id=log.task_id
 WHERE log.request_id=old.id AND log.result='CORRECTION_REQUIRED'),'[]'::jsonb),
 'events',COALESCE((SELECT jsonb_agg(jsonb_build_object('result',log.result,'received',log.received,
 'revision',checked.revision,'reference',log.reference,
 'recordedAt',to_char(audit.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY log.sequence)
 FROM local_coding_events log JOIN audit_events audit ON audit.id=log.event_id
 JOIN local_schedule_tasks checked ON checked.id=log.task_id
 WHERE log.request_id=old.id),'[]'::jsonb),
 'service',old.evidence#>>'{rateEvidence,service}', 'date',old.evidence#>>'{rateEvidence,date}',
 'modifiers',old.evidence#>'{rateEvidence,modifiers}',
 'line',old.evidence#>>'{rateEvidence,line}',
 'requestedAt',to_char(ev.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY old.revision)
 FROM local_schedule_tasks old JOIN local_schedule_reviews finding ON finding.task_id=old.id
 JOIN audit_events ev ON ev.id=finding.event_id AND ev.entity_id=old.id
 WHERE old.receipt_id=t.receipt_id AND old.ordinal=t.ordinal AND old.revision<=t.revision
 AND finding.outcome IN ('SOURCE_CODING','INTERNAL_MAPPING')
 AND old.evidence->>'owner'='pricing' AND t.evidence->>'owner'='pricing'
 AND old.evidence->>'organization'=t.evidence->>'organization'
 AND old.evidence->>'group'=t.evidence->>'group'
 AND old.evidence->>'archive'=t.evidence->>'archive'
 AND old.evidence->>'assignmentHash'=t.evidence->>'assignmentHash'
 ),'[]'::jsonb) AS "codingHistory",
 EXISTS(SELECT 1 FROM local_schedule_steps s
 WHERE s.task_id=t.id AND s.step IN ('ACCEPT_GUIDANCE','DECLINE_GUIDANCE')) AS "guidanceDecided",
 ARRAY(SELECT s.step FROM local_schedule_steps s JOIN local_schedule_tasks old ON old.id=s.task_id
 JOIN audit_events signer ON signer.id=s.event_id
 WHERE (s.step NOT IN ('INSPECT','ACCEPT_GUIDANCE','DECLINE_GUIDANCE') OR signer.employee_id=${employee.employeeId}::uuid)
 AND old.receipt_id=t.receipt_id AND old.ordinal=t.ordinal AND (old.id=t.id OR (
 old.revision<t.revision AND s.step IN ('VOID_UNPAID','REVERSE','STAGE_835')
 AND old.evidence->>'assignmentHash'=t.evidence->>'assignmentHash'
 AND old.evidence->>'organization'=t.evidence->>'organization'
 AND old.evidence->>'group'=t.evidence->>'group'
 AND old.evidence->>'owner'=t.evidence->>'owner'
 AND (t.evidence->>'settlement' IS NOT NULL OR t.evidence->>'unpaidVoid' IS NOT NULL)))) AS steps,
 EXISTS(SELECT 1 FROM local_schedule_steps e JOIN audit_events a ON a.id=e.event_id WHERE e.task_id=t.id AND e.step='INSPECT' AND a.employee_id=${employee.employeeId}::uuid) AS inspected,
 t.receipt_id AS receipt,t.id AS "taskId", t.fingerprint,t.ordinal,t.revision,t.evidence AS data,r.outcome,a.at AS requested
 FROM local_schedule_tasks t LEFT JOIN local_schedule_reviews r ON r.task_id=t.id
 LEFT JOIN audit_events a ON a.id=r.event_id AND a.entity_id=t.id
 WHERE t.policy_hash=${digest(p)} AND t.evidence->>'owner'=${employee.role}
 AND NOT EXISTS (SELECT 1 FROM local_schedule_tasks n WHERE n.receipt_id=t.receipt_id AND n.ordinal=t.ordinal AND n.revision>t.revision)
 ORDER BY r.outcome IS NOT NULL,t.id`
          : [];
        // Inspect the approval for each row without fetching the entire archive
        // queue. Rebuild the selected claim's exact Benefits evidence on open.
        const invalidAmendments = new Set<string>();
        const invalidProviders = new Set<string>();
        for (const {signature, data, taskId, receipt, ordinal} of rows) {
          if (employee.role === 'pricing' && data.amendment && data.form === '837I') {
            // Earlier facility comparisons did not check revenue. Never reuse
            // their conclusion. Rebuild selected evidence from the verified 837.
            const assignment = host.assignments?.get(receipt + '/' + ordinal);
            if (!data.amendment.submittedRevenue || (verified?.task === taskId && (
              !p || !isDeepStrictEqual(data.amendment,
                compareAmendment(verified.item, data.gate.line, p, assignment?.amendment))
            ))) invalidAmendments.add(taskId);
          }
          // Original Pricing comparisons under a roster policy always need
          // a Benefits decision, even when both restored pointers are missing.
          const required = employee.role === 'pricing' && p?.providerRoster && !data.followup;
          if (!required && !data.providerEvent && !data.confirmedRoster) continue;
          if (!signature || !p?.providerRoster || data.confirmedRoster !== p.providerRoster.version) {
            invalidProviders.add(taskId);
            continue;
          }
          if (verified?.task !== taskId || verified.hash !== data.archive) continue;
          const evidence = providerEvidence(verified.item, p, verified.hash, data.assignmentHash);
          if (!evidence.participation.matched || !isDeepStrictEqual(signature.evidence, evidence) ||
              signature.fingerprint !== digest({ receiptId: receipt, ordinal, policyHash: digest(p), evidence }))
            invalidProviders.add(taskId);
        }
        const damagedCoding = p && employee.role === 'pricing'
          ? await invalidCodingHistory(tx, p, rows.map(r => ({
              ...(verified?.task === r.taskId && verified.hash === r.data.archive && { submitted: verified.item }),
              receipt: r.receipt, ordinal: r.ordinal, archive: r.data.archive, assignmentHash: r.data.assignmentHash,
            })))
          : new Set<string>();
        const { invalid: damagedDisputes } = p && rows.length
          ? await disputeHistory(tx, rows.map(r => ({
              receipt: r.receipt, ordinal: r.ordinal, group: p.group,
              organization: p.organization, archive: r.data.archive,
            })))
          : { invalid: new Set<string>() };
        const voids = rows.flatMap(row => {
          const a = host.assignments?.get(row.receipt + '/' + row.ordinal);
          return a && (row.data.unpaidVoid || row.data.settlement) && digest(a) === row.data.assignmentHash
            ? [a] : [];
        });
        if (p && voids.length) {
          const invalid = await invalidVoidHistory(tx, p, voids);
          for (const row of rows) {
            if (!invalid.has(row.receipt + '/' + row.ordinal)) continue;
            row.steps = [];
            delete row.data.unpaidVoid;
            row.data.settlement = null;
            row.data.followup = 'VERIFY_VOID_HISTORY';
          }
        }
        const contacts=p ? await contactCases(tx,p) : [];
        const sourceRequests=contacts.filter(c=>!c.view.terms && !c.view.roster && contactOwner(c.view)===employee.role).map(c=>c.view);
        const rosterByTask=new Map(contacts.filter(c=>c.view.roster).map(c=>[c.view.requestId,c.view.contact]));
        const termsByTask=new Map(contacts.filter(c=>c.view.terms).map(c=>[c.view.requestId,c.view.contact]));
        const queue=p && host.assignments ? await inquiryQueue(tx,p,host,employee) : null;
        return ScheduleInbox.parse({
          ...(queue && {inquiries:queue.inquiries}),
          ...(queue && employee.role==='admin' && {heldInquiryCount:queue.held.size}),
          ...(p && employee.role === "admin" && {receiptReview:await receiptQueue(tx,p), mailboxSetup:await mailboxSetup(tx,p,host.testMailbox)}),
          ...(sourceRequests.length && {sourceRequests}),
          outstanding: p && employee.role === 'admin' ? (await stale(tx, p)).length : 0,
          active: p ? summary(p) : null,
          choices,
          rows: rows
            .filter(
              (r) =>
                !host.assignments ||
                (host.assignments.get(r.receipt + '/' + r.ordinal)?.sha256 === r.data.archive &&
                  digest(host.assignments.get(r.receipt + '/' + r.ordinal)) ===
                    r.data.assignmentHash),
            )
            .map(({ data, receipt, requested, guidanceDecided, providerHistory, signature: _signature, ...row }) =>
              invalidProviders.has(row.taskId) || invalidAmendments.has(row.taskId) ||
              damagedCoding.has(receipt + '/' + row.ordinal) || damagedDisputes.has(receipt + '/' + row.ordinal) ? {
                taskId: row.taskId, ordinal: row.ordinal, fingerprint: row.fingerprint,
                revision: row.revision, form: data.form,
                reason: invalidProviders.has(row.taskId) ? 'VERIFY_PROVIDER_HISTORY' :
                  invalidAmendments.has(row.taskId) ? 'VERIFY_AMENDMENT' :
                  damagedCoding.has(receipt + '/' + row.ordinal) ? 'VERIFY_CODING_HISTORY' : 'VERIFY_DISPUTE_HISTORY',
                steps: [], inspected: false, line: null, comparable: false, outcome: null,
                disputes: [], matches: [], lines: [], guidance: null, amendment: null,
                settlement: null, codingHistory: [], pricingHistory: [],
              } : ({
              ...(requested &&
              (row.outcome === 'SOURCE_CODING' || row.outcome === 'INTERNAL_MAPPING')
                ? { requestedAt: requested.toISOString() }
                : {}),
              ...row,
              codingHistory: row.codingHistory.map(({ rejected, ...request }) => ({
                ...request,
                mappingBlocked: request.route === 'INTERNAL_MAPPING' &&
                  rejectedMapping(request.line, data, rejected),
              })),
              ...(data.participation && employee.role === 'benefits'
                ? { participation: data.participation, providerHistory, rosterContact:rosterByTask.get(row.taskId) }
                : {}),
              ...(data.confirmedRoster ? { confirmedRoster: data.confirmedRoster } : {}),
              ...(termsByTask.has(row.taskId) && {termsContact:termsByTask.get(row.taskId)}),
              ...(data.rateEvidence ? { rateEvidence: data.rateEvidence } : {}),
              ...(employee.role === 'pricing' && selected === row.fingerprint
                ? verified?.task === row.taskId && verified.hash === data.archive
                  ? { archiveCheck: 'VERIFIED', submittedCoding: submittedCoding(verified.item, data.form, data.lines) }
                  : { archiveCheck: 'UNAVAILABLE' }
                : {}),
              guidance:
                p?.assistance && employee.role === 'pricing' && !guidanceDecided && !row.outcome &&
                verified?.task === row.taskId && verified.hash === data.archive
                  ? currentGuide(data.guidance, data.rateEvidence?.basis, data.amendment?.matches, row.inspected)
                  : null,
              ...(data.replacement ? { replacement: data.replacement } : {}),
              ...(data.exposure && employee.role === 'finance' ? { exposure: visibleExposure(data.exposure) } : {}),
              ...(data.unpaidVoid ? { unpaidVoid: data.unpaidVoid } : {}),
              settlement: data.settlement ?? null,
              amendment: data.amendment
                ? {
                    differences: data.amendment.differences,
                    document: data.amendment.document,
                    from: data.amendment.from,
                    through: data.amendment.through,
                    submitted: data.amendment.submitted,
                    submittedModifiers: data.amendment.submittedModifiers,
                    location: data.amendment.location,
                    ...(data.amendment.revenue && { revenue: data.amendment.revenue }),
                    submittedLocation: data.amendment.submittedLocation,
                    service: data.amendment.service,
                    modifier: data.amendment.modifier,
                    matches: data.amendment.matches,
                  }
                : null,
              ...(data.handoffTeam && { handoffTeam: data.handoffTeam }),
              lines: data.lines ?? [],
              form: data.form,
              reason: data.followup ?? data.gate.reason,
              line: data.gate.line,
              matches: data.gate.matches,
              comparable: data.gate.status === 'REVIEW_REQUIRED',
            })),
        });
      });
    },
    async command(employee: EmployeeAudit, input: ScheduleCommand, authorized?: () => Promise<boolean>) {
      const cmd = ScheduleCommand.parse(input);
      if (cmd.action==='EMPLOYER_INQUIRY') {
        const check=async(tx:Tx)=>{
          const p=await active(tx);
          if(!host.assignments || !p || digest(p)!==cmd.policy) throw Error('STALE_REVIEW');
          return p;
        };
        if (cmd.request.kind!=='OPEN' && cmd.request.task!==null) return scheduleTransaction(db,authorized,async tx=>
          recordInquiry(tx,await check(tx),host,employee,cmd));
        if(employee.role!=='reviewer' && employee.role!=='admin') throw Error('NOT_ALLOWED');
        const request=cmd.request;
        const {p,tasks,target}=await scheduleTransaction(db,authorized,async tx=>{
          const p=await check(tx);
          const target=request.kind==='OPEN'?undefined:
            (await inquiryQueue(tx,p,host,employee)).inquiries.find(i=>i.id===request.id)?.intake;
          return {p,tasks:await inquiryTasks(tx,p,host),target};
        });
        const verified=request.kind==='OPEN'?await identifyInquiry(host,p,tasks,request):
          await verifyCallback(host,p,tasks.find(t=>t.receipt===target?.receipt && t.ordinal===target.ordinal));
        return scheduleTransaction(db,authorized,async tx=>{
          const fresh=await check(tx);
          if(!isDeepStrictEqual(tasks,await inquiryTasks(tx,fresh,host))) throw Error('STALE_REVIEW');
          await recordInquiry(tx,fresh,host,employee,cmd,verified);
        });
      }
      if (cmd.action === 'CONFIGURE_MAILBOX') {
        if (employee.role !== 'admin') throw Error('NOT_ALLOWED');
        return scheduleTransaction(db, authorized, async tx => {
          const p = await active(tx);
          if (!p) throw Error('NO_POLICY');
          await configureMailbox(tx,p,host.testMailbox,employee,cmd);
        });
      }
      if (cmd.action === 'REVIEW_RECEIPT') {
        if (employee.role !== 'admin') throw Error('NOT_ALLOWED');
        return scheduleTransaction(db, authorized, async tx => {
          const p = await active(tx);
          if (!p) throw Error('NO_POLICY');
          await reviewReceipt(tx,p,employee,cmd);
        });
      }
      if (cmd.action === 'SUBMIT_TEST_REQUEST' || cmd.action === 'SAVE_CONTACT_DRAFT' || cmd.action === 'RECORD_SECURE_REQUEST') {
        if (!['finance','admin','reviewer','pricing','benefits'].includes(employee.role)) throw Error('NOT_ALLOWED');
        // Confirm the scoped signed request before reading its archive outside the lock.
        const original=await scheduleTransaction(db,authorized,async tx=>{
          const p=await active(tx);
          if (!p) throw Error('NO_POLICY');
          const current=(await contactCases(tx,p)).find(c=>c.view.requestId===cmd.requestId);
          if (!current) throw Error('STALE_REVIEW');
          if (employee.role!==contactOwner(current.view)) throw Error('NOT_ALLOWED');
          if (current.view.contact.context!==cmd.context) throw Error('STALE_REVIEW');
          return tx.local_schedule_tasks.findUniqueOrThrow({where:{id:cmd.requestId}});
        });
        const proof=original.evidence as unknown as Parameters<typeof matchesSubmission>[0];
        const bytes=await host.readVerifiedArchive(proof.archive);
        if (!bytes || createHash('sha256').update(bytes).digest('hex')!==proof.archive) throw Error('ARCHIVE_READ_FAILED');
        const submitted=inspectTestSubmissions(bytes)[original.ordinal-1];
        const prior=host.assignments?.get(original.receipt_id+'/'+original.ordinal)?.prior;
        if (!submitted || submitted.ordinal!==original.ordinal || submitted.group!==proof.group ||
            (['admin','finance'].includes(employee.role)
              ? !prior || submitted.issues.length>0 || !['7','8'].includes(submitted.frequency??'') ||
                indexClaimArchive(bytes,{size:bytes.length,sha256:proof.archive},host.route).entries[submitted.transaction-1]?.format!==prior.form || submitted.form!==prior.form || submitted.prior.length!==1 || submitted.prior[0]!==prior.payerControl
              : employee.role!=='benefits' && !matchesSubmission(proof,submitted))) throw Error('STALE_REVIEW');
        return scheduleTransaction(db, authorized, async tx => {
          const p = await active(tx);
          if (!p) throw Error('NO_POLICY');
          const current = (await contactCases(tx,p)).find(c => c.view.requestId === cmd.requestId);
          if (!current) throw Error('STALE_REVIEW');
          if (employee.role!==contactOwner(current.view)) throw Error('NOT_ALLOWED');
          const fresh=await tx.local_schedule_tasks.findUniqueOrThrow({where:{id:cmd.requestId}});
          if (!isDeepStrictEqual(original,fresh)) throw Error('STALE_REVIEW');
          if (current.view.roster) {
            const evidence=providerEvidence(submitted,p,proof.archive,proof.assignmentHash);
            if (!isDeepStrictEqual(evidence,fresh.evidence) ||
                digest({receiptId:fresh.receipt_id,ordinal:fresh.ordinal,policyHash:digest(p),evidence})!==fresh.fingerprint)
              throw Error('STALE_REVIEW');
          }
          await recordContact(tx,p,employee,current,cmd);
        });
      }
      if (cmd.action === 'ACTIVATE') {
        const profile = profiles.find((v) => digest(v) === cmd.fingerprint);
        if (employee.role !== 'admin' || !profile || profile.revision <= cmd.previous)
          throw Error('NOT_ALLOWED');
        return scheduleTransaction(db, authorized, async (tx) => {
          const prev = await active(tx);
          if ((prev?.revision ?? 0) !== cmd.previous) throw Error('STALE_POLICY');
          if (prev?.providerRoster && !profile.providerRoster) throw Error('ROSTER_REQUIRED');
          if (profile.professional || profile.outpatient) {
            await tx.$queryRaw`SELECT id FROM fee_schedules WHERE version=${profile.scheduleVersion} FOR UPDATE`;
            await tx.$queryRaw`SELECT entry_id FROM fee_schedule_entries WHERE schedule_id IN (SELECT id FROM fee_schedules WHERE version=${profile.scheduleVersion}) ORDER BY entry_id FOR SHARE`;
            const s = await tx.fee_schedules.findUnique({
              where: { version: profile.scheduleVersion },
              include: { entries: true },
            });
            if (
              !s ||
              s.status !== 'SIGNED' ||
              !s.signed_by?.trim() ||
              s.source_sha256 !== profile.sourceSha256 ||
              s.effective_from > s.effective_through
            )
              throw Error('UNSIGNED');
            await checkStoredSource(tx, s, host.sourceKey);
            for (const setting of ['PROFESSIONAL', 'OUTPATIENT']) {
              if (!(setting === 'PROFESSIONAL' ? profile.professional : profile.outpatient))
                continue;
              const maps = profile.mappings.filter((m) => m.setting === setting);
              if (
                !maps.length ||
                maps.some(
                  (m) =>
                    !s.entries.some(
                      (e) =>
                        e.setting === setting && e.entry_id === m.entry && e.basis === 'PER_UNIT',
                    ),
                )
              )
                throw Error('INVALID_MAPPING');
            }
          }
          const event = await tx.audit_events.create({
            data: {
              actor: 'admin',
              employee_id: employee.employeeId,
              employee_role: 'admin',
              entity: 'schedule_policy',
              entity_id: randomUUID(),
              action: 'ACTIVATE',
            },
          });
          await tx.local_schedule_policies.create({
            data: {
              organization: profile.organization,
              employer_group: profile.group,
              revision: profile.revision,
              policy_hash: cmd.fingerprint,
              event_id: event.id,
            },
          });
        });
      }
      const { task, p } = await db.$transaction(async (tx) => {
        const p = await active(tx);
        const task = await tx.local_schedule_tasks.findUniqueOrThrow({ where: { id: cmd.taskId } });
        if (
          !p ||
          task.policy_revision !== p.revision ||
          task.policy_hash !== digest(p) ||
          task.fingerprint !== cmd.fingerprint ||
          (task.evidence as { owner: string }).owner !== employee.role
        )
          throw Error('STALE_REVIEW');
        return { task, p };
      });
      await evaluate(task.receipt_id, task.ordinal, await load(task.receipt_id), route, p, {
        employee,
        review: cmd,
      }, authorized);
    },
  };
}
