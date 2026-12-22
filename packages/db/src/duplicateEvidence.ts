import { originalSubmission, replayChecks, type ReplayCheck } from './originalSubmission.js';
import { intakeChecks, syntheticPreparer } from '@rez-claims/domain';
import { Prisma } from './generated/prisma/client.js';
import { verifyAcknowledgments } from './acknowledgmentEvidence.js';
import { identityEvidence, verifyClaimIdentity } from './remittanceEvidence.js';

type Submission = {
  id: string;
  batch_id: string;
  scenario: string;
  job_id: string | null;
  canonical: unknown;
  receipt_id: string;
  receipt: { size: bigint };
  person_id: string | null;
  claim_state: string;
  events: {
    action: string;
    revision: number;
    actor: string;
    actor_id: string | null;
    evidence_ref: string | null;
    resolution: string | null;
  }[];
};

function duplicateSource(
  row: Submission,
  original: Submission | undefined,
  batch: { s3_demo: boolean; replay_of: string | null },
  replay?: ReplayCheck,
) {
  const exact = row.scenario === 'exact-duplicate';
  if (!exact && row.scenario !== 'possible-duplicate') return;
  if (
    !original ||
    original.scenario !== 'professional' ||
    original.batch_id !== row.batch_id ||
    original.receipt_id === row.receipt_id ||
    !original.job_id ||
    original.claim_state === 'REJECTED' ||
    !row.person_id ||
    original.person_id !== row.person_id ||
    Boolean(row.job_id) === exact ||
    !original.events.some(
      (e) => e.revision === 0 && e.action === 'ACCEPTED_AND_QUEUED' && e.actor === 'worker',
    )
  )
    return;
  const current = originalSubmission(row, batch, replay);
  const prior = originalSubmission(original, batch, replay);
  if (!current || !prior) return;
  const verdict = intakeChecks(current, 'SYN-P', [prior]);
  if (
    exact
      ? verdict.errors.includes('EXACT_DUPLICATE')
      : verdict.holds.includes('POTENTIAL_DUPLICATE')
  )
    return original.id;
}

// Legacy writes can have distinct millisecond timestamps. The audit follows
// the resolution and precedes any subsequent lifecycle event.
// A legacy simulation has no employee fields. Managed decisions require both.
const resolutionAudit = Prisma.sql`(
  SELECT CASE WHEN count(*) = 0 THEN NOT EXISTS (
    SELECT 1 FROM local_events e WHERE e.claim_id=c.id AND e.action='RESOLVE'
  ) ELSE count(*)=1 AND count(e.id)=1 AND bool_and(
    a.actor='simulated reviewer' AND e.actor=a.actor AND a.at>=e.at
    AND NOT EXISTS (SELECT 1 FROM local_events later WHERE later.claim_id=e.claim_id
      AND later.revision>e.revision AND later.at<a.at)
    AND e.revision BETWEEN 1 AND c.version
    AND ((a.employee_id IS NULL AND a.employee_role IS NULL)
      OR (a.employee_id IS NOT NULL AND a.employee_role IS NOT DISTINCT FROM 'reviewer'))
  ) END
  FROM audit_events a LEFT JOIN local_events e ON e.claim_id=a.entity_id AND e.action='RESOLVE'
  WHERE a.entity='local_claim' AND a.entity_id=c.id AND a.action='RESOLVE'
)`;

export async function resolutionAuditValid(tx: Prisma.TransactionClient, id: string) {
  const [row] = await tx.$queryRaw<{ valid: boolean }[]>`
    SELECT ${resolutionAudit} AS valid FROM local_claims c WHERE c.id=${id}::uuid`;
  return row?.valid === true;
}

export function verifiedResolution(row: Submission, preparer: string) {
  const confirmations = row.events.filter((e) => e.action === 'RESOLVE');
  const [proof] = confirmations;
  return (
    confirmations.length === 1 &&
    proof?.evidence_ref === row.receipt_id &&
    proof.resolution === 'DISTINCT_SYNTHETIC_ENCOUNTER' &&
    proof.actor_id === preparer
  );
}

export async function verifyDuplicate(
  tx: Prisma.TransactionClient,
  c: Submission & { batch: { s3_demo: boolean; replay_of: string | null } },
  preparer: string,
  resolving: boolean,
) {
  const original = await tx.local_claims.findFirst({
    where: { batch_id: c.batch_id, scenario: 'professional' },
    include: { ...identityEvidence, events: { where: { revision: 0 } } },
  });
  const replay = (await replayChecks(tx, [c.batch_id])).get(c.batch_id);
  if (c.scenario !== 'possible-duplicate' || !original || !duplicateSource(c, original, c.batch, replay))
    throw Error('DUPLICATE_EVIDENCE_MISMATCH');
  verifyClaimIdentity(original);
  await verifyAcknowledgments(tx, original.id, c.batch.s3_demo ? c.batch_id : undefined);
  if (!(await resolutionAuditValid(tx, c.id))) throw Error('DUPLICATE_EVIDENCE_MISMATCH');
  if (resolving ? c.events.some((e) => e.action === 'RESOLVE') : !verifiedResolution(c, preparer))
    throw Error('DUPLICATE_EVIDENCE_MISMATCH');
}

// Keep list, queue and report decisions in the same repeatable-read snapshot as
// the patient and acknowledgment checks. Only load the three paired scenarios.
export async function duplicateChecks(
  tx: Prisma.TransactionClient,
  patients: ReadonlySet<string>,
  acknowledgments: ReadonlyMap<string, unknown>,
  batches?: string[],
) {
  const links = new Map<string, string>();
  const issues = new Set<string>();
  if (batches?.length === 0) return { links, issues };
  type Evidence = Omit<Submission, 'receipt'> & {
    auditValid: boolean; size: bigint; s3_demo: boolean; replay_of: string | null; published: boolean;
  };
  const records = await tx.$queryRaw<Evidence[]>`
    SELECT c.id,c.batch_id,c.scenario,c.job_id,c.canonical,c.receipt_id,c.person_id,c.claim_state,
      CASE WHEN c.scenario='professional' THEN true ELSE ${resolutionAudit} END AS "auditValid",
      f.size, b.s3_demo, b.replay_of, (SELECT count(*)=2 FROM local_documents d WHERE d.claim_id=c.id
        AND d.kind IN ('999','277CA') AND d.sent_at IS NOT NULL) AS published,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('action',e.action,'revision',e.revision,
        'actor',e.actor,'actor_id',e.actor_id,'evidence_ref',e.evidence_ref,'resolution',e.resolution))
        FROM local_events e WHERE e.claim_id=c.id AND (e.revision=0 OR e.action='RESOLVE')),'[]') AS events
    FROM local_claims c JOIN local_batches b ON b.id=c.batch_id
    JOIN inbound_files f ON f.receipt_id=c.receipt_id
    WHERE b.ready AND c.scenario IN ('professional','exact-duplicate','possible-duplicate')
    ${batches ? Prisma.sql`AND c.batch_id=ANY(${batches}::uuid[])` : Prisma.empty}`;
  const rows = records.map(r => ({ ...r, receipt: { size: r.size } }));
  const checks = await replayChecks(tx, batches);
  const originals = new Map(
    rows.filter((r) => r.scenario === 'professional').map((r) => [r.batch_id, r]),
  );
  for (const row of rows) {
    if (row.scenario === 'professional') continue;
    const original = originals.get(row.batch_id);
    const resolved =
      row.scenario === 'possible-duplicate' && ['REVIEW', 'APPROVED'].includes(row.claim_state);
    const valid = resolved
      ? verifiedResolution(row, syntheticPreparer)
      : !row.events.some((e) => e.action === 'RESOLVE');
    const prior = duplicateSource(row, original, row, checks.get(row.batch_id));
    if (
      !row.auditValid ||
      !valid ||
      !original ||
      !prior ||
      [row, original].some((r) => patients.has(r.id) || acknowledgments.has(r.id))
    ) {
      issues.add(row.id);
    } else if (row.published && original.published) {
      links.set(row.id, prior);
    } else if (resolved) {
      // Initial delivery can still be pending on a new hold. A decision already
      // on record requires evidence of both completed intake responses.
      issues.add(row.id);
    }
  }
  return { links, issues };
}
