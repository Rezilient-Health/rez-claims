import type { createReceiptStore } from '@rez-claims/db';
import type { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { mixedIntake, syntheticRouter, routingOwner } from '@rez-claims/domain';
import { decodeSyntheticBatch } from './fixtureDecoder.js';

type Assignment = {
  receiptId: string;
  claimSegment: number;
  claimReference: string;
  memberId: string;
  encounter: {
    group: string;
    system: string;
    location: string;
    eligibilityId: string;
    issuer?: string;
    individual?: string;
    verifiedPerson?: string;
  };
};

// Routing inputs are supplied separately from the archived file. Neither a file-wide
// default nor the first available enrollment can stand in for missing evidence.
export async function previewMixedReceipt(
  receipts: Pick<ReturnType<typeof createReceiptStore>, 'archiveMetadata'>,
  archive: Pick<LocalFolderExchangeAdapter, 'readVerifiedArchive'>,
  receiptId: string,
  directory: unknown,
  assignments: readonly Assignment[],
) {
  const decoded = await readMixed(receipts, archive, receiptId);
  if (decoded.status === 'duplicate') return decoded;
  const { claims } = decoded;
  const resolve = syntheticRouter(directory);
  const decisions = mixedIntake(claims, 'SYN-P');
  const rows = claims.map((claim, i) => {
    const intake = decisions[i]!;
    if (intake.status === 'rejected') return { claim, status: 'rejected' as const, intake };
    if (intake.status === 'held')
      return {
        claim,
        status: 'held' as const,
        intake,
        reason: intake.reasons[0]!,
        owner: 'Reviewer',
        evidence: [],
      };
    const candidates = assignments.filter(
      (a) => a.receiptId === receiptId && a.claimSegment === claim.source.claimSegment,
    );
    const entry = candidates[0];
    if (
      candidates.length !== 1 ||
      !entry ||
      entry.claimReference !== claim.claimReference ||
      entry.memberId !== claim.memberId ||
      (claim.syntheticParties && claim.syntheticParties.groupNumber !== entry.encounter.group)
    ) {
      const reason = candidates.length ? 'IDENTITY_CONFLICT' : 'IDENTITY_INCOMPLETE';
      return { claim, status: 'held' as const, reason, owner: routingOwner(reason), evidence: [] };
    }
    const result = resolve({
      ...entry.encounter,
      serviceDates: claim.lines.map((l) => l.serviceDate),
    });
    return result.status === 'held'
      ? { claim, ...result, owner: routingOwner(result.reason) }
      : { claim, ...result };
  });
  return { status: 'preview' as const, claims: rows };
}

async function readMixed(
  receipts: Pick<ReturnType<typeof createReceiptStore>, 'archiveMetadata'>,
  archive: Pick<LocalFolderExchangeAdapter, 'readVerifiedArchive'>,
  receiptId: string,
) {
  const receipt = await receipts.archiveMetadata(receiptId);
  if (
    !receipt ||
    receipt.receipt_id !== receiptId ||
    receipt.archive_ref !== receipt.sha256 + '.bin'
  )
    throw Error('INVALID_RECEIPT');
  if (receipt.duplicate_of)
    return { status: 'duplicate' as const, original: receipt.duplicate_of, claims: [] };
  const bytes = await archive.readVerifiedArchive(receipt.sha256);
  if (!bytes || BigInt(bytes.length) !== receipt.size) throw Error('ARCHIVE_READ_FAILED');
  const claims = decodeSyntheticBatch(bytes, { receiptId, sha256: receipt.sha256 });

  return { status: 'verified' as const, claims, sha256: receipt.sha256, size: bytes.length };
}

export async function indexMixedReceipt(
  receipts: Pick<ReturnType<typeof createReceiptStore>, 'archiveMetadata' | 'indexMixed'>,
  archive: Pick<LocalFolderExchangeAdapter, 'readVerifiedArchive'>,
  receiptId: string,
) {
  const decoded = await readMixed(receipts, archive, receiptId);
  if (decoded.status === 'duplicate') return decoded;
  return receipts.indexMixed(receiptId, decoded.sha256, decoded.size, decoded.claims);
}

export async function verifyMixedArchives(
  receipts: Pick<
    ReturnType<typeof createReceiptStore>,
    'archiveMetadata' | 'mixedReceipts' | 'verifyMixed'
  >,
  archive: Pick<LocalFolderExchangeAdapter, 'readVerifiedArchive'>,
) {
  for await (const id of receipts.mixedReceipts()) {
    try {
      const result = await readMixed(receipts, archive, id);
      if (result.status !== 'verified') throw Error('INVALID_RECEIPT');
      await receipts.verifyMixed(id, result.sha256, result.size, result.claims);
    } catch {
      throw Error('LOCAL_ARCHIVE_MISMATCH');
    }
  }
}
