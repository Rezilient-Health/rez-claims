import { mixedWork, type Followup } from './mixedRequests.js';
import { createHash } from 'node:crypto';
import { ReceivedFile, parseCanonicalClaim, type EmployeeAudit, type Operator, type SiteConfirmation, type MixedEligibility, type SpecialistHold } from '@rez-claims/contracts';
import { mixedIntake } from '@rez-claims/domain';
import { mixedExample, familyExample } from './mixedFixture.js';
import { mixedIndex } from './mixedIndex.js';
import { receiptEligibility } from './mixedEligibility.js';
import { siteReview } from './siteReview.js';
import type { Prisma, PrismaClient } from './generated/prisma/client.js';

function specialistHold(review: MixedEligibility | undefined, role?: Operator): SpecialistHold | undefined {
  if (!review) return;
  const { outcome, lines } = review;
  if (role === 'finance' && outcome === 'Funding conflict') {
    return { outcome, lines: lines.map(({lineNo, date, site}) => {
      const last = site?.history.at(-1);
      return {lineNo, date, system:last?.system, location:last?.location};
    }) };
  }
  if (role === 'pricing' && (outcome === 'No dated route' || outcome === 'Rate review')) {
    return { outcome, lines: lines.flatMap(({lineNo, date, routes, site}) => {
      if (outcome === 'No dated route') return routes ? [] : [{lineNo, date}];
      const rate = site?.comparison;
      return rate?.hold ? [{lineNo, date, schedule:rate.schedule, hold:rate.hold}] : [];
    }) };
  }
}

export async function mixedDetail(
  tx: Prisma.TransactionClient, db: PrismaClient, original: string, receipt: {size: bigint; sha256: string},
  withCoverage: boolean, siteRole?: Operator,
  write?: {command: SiteConfirmation; employee: EmployeeAudit | undefined}, followup?: Followup,
) {
  // Only reconstruct known generated examples. Never serve arbitrary archive content.
  const example = [mixedExample(), mixedExample(true), familyExample()].find(
    ({ bytes }) =>
      BigInt(bytes.length) === receipt.size &&
      createHash('sha256').update(bytes).digest('hex') === receipt.sha256,
  );
  if (!example) throw Error('RECEIPT_MISMATCH');
  const { bytes, companions, interchange } = example;
  const claims = companions.map((entry) =>
    parseCanonicalClaim({
      ...entry.companion,
      claimReference: entry.claimReference,
      billedCents: entry.companion.lines.reduce((sum, line) => sum + line.billedCents, 0),
      source: {
        receiptId: original,
        sha256: receipt.sha256,
        group: entry.group,
        interchange,
        transaction: entry.transaction,
        claimSegment: entry.claimSegment,
        version: 'FIXTURE',
      },
    }),
  );
  const verified = await mixedIndex(db, 'verify')(
    original,
    receipt.sha256,
    bytes.length,
    claims, tx,
  );
  const decisions = mixedIntake(claims, 'SYN-P');
  const directory = withCoverage || siteRole === 'pricing' || siteRole === 'finance'
    ? await receiptEligibility(tx, new Set(verified.claims.map(c => c.personId)))
    : undefined;
  const rows = [];
  let recorded = false;
  for (const [i,c] of claims.entries()) {
    const {id: claimId, personId: claimsPatientId} = verified.claims[i]!;
    const intake = decisions[i]!;
    let eligibility: MixedEligibility | undefined = directory && intake.status === 'passed'
      ? directory.assess(c, claimsPatientId) : undefined;
    if (directory && eligibility) {
      const pending = write?.command.claim === claimId ? write : undefined;
      try {
        await siteReview(tx, directory, c, claimId, eligibility, siteRole, pending);
      } catch (error) {
        // A targeted command must roll back even if an earlier line was already written.
        if (pending || followup?.request.claim === claimId ||
            !(error instanceof Error && error.message === 'SITE_HISTORY')) throw error;
        eligibility = {
          outcome: 'Site history unavailable', owner: 'Admin',
          lines: eligibility.lines.map(({lineNo, date}) => ({lineNo, date})),
        };
      }
      if (pending) recorded = true;
    }
    const request = followup?.request.claim === claimId ? followup : undefined;
    let follow;
    if (eligibility && eligibility.outcome !== 'Site history unavailable') {
      try {
        follow = await mixedWork(tx, original, claimId, eligibility, siteRole, request);
      } catch (error) {
        // Roll back a targeted site change or reply. Only known historical
        // discrepancies can be isolated without suppressing database errors.
        if (request || write?.command.claim === claimId || !(error instanceof Error) ||
            !['REQUEST_HISTORY', 'REPLY_HISTORY'].includes(error.message)) throw error;
        eligibility = {
          outcome: 'Follow-up history unavailable', owner: 'Admin',
          lines: eligibility.lines.map(({lineNo, date}) => ({lineNo, date})),
        };
      }
    }
    if (request && follow?.work) recorded = true;
    rows.push({intake, ...follow, eligibility: withCoverage ? eligibility : undefined,
      specialistHold: specialistHold(eligibility, siteRole), claimId, claimsPatientId,
      syntheticParties:c.syntheticParties, type:c.type, claimReference:c.claimReference,
      transaction:c.source.transaction, segment:c.source.claimSegment, billedCents:c.billedCents, lines:c.lines});
  }
  if ((write || followup) && !recorded) throw Error('STALE');
  return ReceivedFile.parse({format:'MIXED_837', envelope: JSON.parse(bytes.toString()).envelope, claims:rows});
}
