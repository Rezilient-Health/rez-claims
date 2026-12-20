import { createHash } from 'node:crypto';
import { ReceivedFile, parseCanonicalClaim, type EmployeeAudit, type Operator, type SiteConfirmation } from '@rez-claims/contracts';
import { mixedIntake } from '@rez-claims/domain';
import { mixedExample, familyExample } from './mixedFixture.js';
import { mixedIndex } from './mixedIndex.js';
import { receiptEligibility } from './mixedEligibility.js';
import { siteReview } from './siteReview.js';
import type { Prisma, PrismaClient } from './generated/prisma/client.js';

export async function mixedDetail(
  tx: Prisma.TransactionClient, db: PrismaClient, original: string, receipt: {size: bigint; sha256: string},
  withCoverage: boolean, siteRole?: Operator,
  write?: {command: SiteConfirmation; employee: EmployeeAudit | undefined},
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
  const directory = withCoverage
    ? await receiptEligibility(tx, new Set(verified.claims.map(c => c.personId)))
    : undefined;
  const rows = [];
  let recorded = false;
  for (const [i,c] of claims.entries()) {
    const {id: claimId, personId: claimsPatientId} = verified.claims[i]!;
    const intake = decisions[i]!;
    const eligibility = directory && intake.status === 'passed'
      ? directory.assess(c, claimsPatientId) : undefined;
    if (directory && eligibility) {
      const pending = write?.command.claim === claimId ? write : undefined;
      await siteReview(tx, directory, c, claimId, eligibility, siteRole, pending);
      if (pending) recorded = true;
    }
    rows.push({intake, eligibility, claimId, claimsPatientId,
      syntheticParties:c.syntheticParties, type:c.type, claimReference:c.claimReference,
      transaction:c.source.transaction, segment:c.source.claimSegment, billedCents:c.billedCents, lines:c.lines});
  }
  if (write && !recorded) throw Error('STALE');
  return ReceivedFile.parse({format:'MIXED_837', envelope: JSON.parse(bytes.toString()).envelope, claims:rows});
}
