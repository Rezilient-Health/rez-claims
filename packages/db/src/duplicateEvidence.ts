import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { CanonicalClaim, scenarios } from '@rez-claims/contracts';
import { intakeChecks, syntheticPreparer } from '@rez-claims/domain';
import { Prisma } from './generated/prisma/client.js';
import { verifyAcknowledgments } from './acknowledgmentEvidence.js';
import { identityEvidence, verifyClaimIdentity } from './remittanceEvidence.js';
import { fixture } from './fixture.js';

type Submission = {
  id: string;
  batch_id: string;
  scenario: string;
  job_id: string | null;
  canonical: unknown;
  receipt_id: string;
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

// This adapter knows the generated source files and the fixed order in which
// the two rehearsal workers admit them. Never infer real intake order this way.
export function verifiedSubmission(
  row: Pick<Submission, 'scenario' | 'canonical' | 'batch_id' | 'receipt_id'>,
  exchange: boolean,
  delivery?: { correction: string | undefined; size: bigint },
) {
  const scenario = scenarios.find((s) => s === row.scenario);
  const parsed = CanonicalClaim.safeParse(row.canonical);
  if (!scenario || !parsed.success) return;
  const claim = parsed.data;
  const bytes = fixture(row.batch_id, scenario, delivery?.correction);
  const { envelope, companion } = JSON.parse(bytes.toString());
  const received = exchange ? envelope : bytes;
  if (delivery && BigInt(Buffer.byteLength(received)) !== delivery.size) return;
  const sha = createHash('sha256')
    .update(received)
    .digest('hex');
  const { source, claimReference, billedCents, ...fields } = claim;
  const [isa, gs, st, clm] = envelope.split('~');
  if (
    source.receiptId !== row.receipt_id ||
    sha !== source.sha256 ||
    !isDeepStrictEqual(fields, companion) ||
    clm !== 'CLM*' + claimReference + '*' + billedCents ||
    source.interchange !== isa.split('*')[13] ||
    source.group !== gs.split('*')[6] ||
    source.transaction !== st.split('*')[2] ||
    source.version !== st.split('*')[3] ||
    source.claimSegment !== 4
  )
    return;
  return claim;
}

export function duplicateSource(
  row: Submission,
  original: Submission | undefined,
  exchange: boolean,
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
  const current = verifiedSubmission(row, exchange);
  const prior = verifiedSubmission(original, exchange);
  if (!current || !prior) return;
  const verdict = intakeChecks(current, 'SYN-P', [prior]);
  if (
    exact
      ? verdict.errors.includes('EXACT_DUPLICATE')
      : verdict.holds.includes('POTENTIAL_DUPLICATE')
  )
    return original.id;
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
  c: Submission,
  exchange: boolean,
  preparer: string,
  resolving: boolean,
) {
  const original = await tx.local_claims.findFirst({
    where: { batch_id: c.batch_id, scenario: 'professional' },
    include: { ...identityEvidence, events: { where: { revision: 0 } } },
  });
  if (c.scenario !== 'possible-duplicate' || !original || !duplicateSource(c, original, exchange))
    throw Error('DUPLICATE_EVIDENCE_MISMATCH');
  verifyClaimIdentity(original);
  await verifyAcknowledgments(tx, original.id, exchange ? c.batch_id : undefined);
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
  type Evidence = Submission & { s3_demo: boolean; published: boolean };
  const rows = await tx.$queryRaw<Evidence[]>`
    SELECT c.id,c.batch_id,c.scenario,c.job_id,c.canonical,c.receipt_id,c.person_id,c.claim_state,
      b.s3_demo, (SELECT count(*)=2 FROM local_documents d WHERE d.claim_id=c.id
        AND d.kind IN ('999','277CA') AND d.sent_at IS NOT NULL) AS published,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('action',e.action,'revision',e.revision,
        'actor',e.actor,'actor_id',e.actor_id,'evidence_ref',e.evidence_ref,'resolution',e.resolution))
        FROM local_events e WHERE e.claim_id=c.id AND (e.revision=0 OR e.action='RESOLVE')),'[]') AS events
    FROM local_claims c JOIN local_batches b ON b.id=c.batch_id
    WHERE b.ready AND c.scenario IN ('professional','exact-duplicate','possible-duplicate')
    ${batches ? Prisma.sql`AND c.batch_id=ANY(${batches}::uuid[])` : Prisma.empty}`;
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
    const prior = duplicateSource(row, original, row.s3_demo);
    if (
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
