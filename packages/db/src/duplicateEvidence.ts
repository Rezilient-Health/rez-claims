import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { CanonicalClaim, scenarios } from '@rez-claims/contracts';
import { intakeChecks } from '@rez-claims/domain';
import type { Prisma } from './generated/prisma/client.js';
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
function verified(row: Submission, exchange: boolean) {
  const scenario = scenarios.find((s) => s === row.scenario);
  const parsed = CanonicalClaim.safeParse(row.canonical);
  if (!scenario || !parsed.success) return;
  const claim = parsed.data;
  const bytes = fixture(row.batch_id, scenario);
  const { envelope, companion } = JSON.parse(bytes.toString());
  const sha = createHash('sha256')
    .update(exchange ? envelope : bytes)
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
  const current = verified(row, exchange);
  const prior = verified(original, exchange);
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
