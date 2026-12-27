import { mixedResponsePreview, SyntheticEncounter } from '@rez-claims/contracts';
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
    const hold = (reason: 'IDENTITY_CONFLICT' | 'IDENTITY_INCOMPLETE' | 'ROUTE_MISSING') =>
      ({ claim, status: 'held' as const, reason, owner: routingOwner(reason), evidence: [] });
    if (!entry) return hold('IDENTITY_INCOMPLETE');
    if (candidates.length !== 1 || entry.claimReference !== claim.claimReference ||
        entry.memberId !== claim.memberId) return hold('IDENTITY_CONFLICT');

    // Keep invalid assignment data local to its claim. Archive and directory errors
    // still invalidate the whole preview.
    const encounter = SyntheticEncounter.safeParse({
      ...entry.encounter,
      serviceDates: claim.lines.map((l) => l.serviceDate),
    });
    if (!encounter.success) {
      const siteOnly = encounter.error.issues.every(
        ({ path }) => path[0] === 'location' || path[0] === 'system',
      );
      return hold(siteOnly ? 'ROUTE_MISSING' : 'IDENTITY_INCOMPLETE');
    }
    if (claim.syntheticParties && claim.syntheticParties.groupNumber !== encounter.data.group)
      return hold('IDENTITY_CONFLICT');
    const result = resolve(encounter.data, claim.memberId);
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
    !/^[a-f0-9]{64}$/.test(receipt.sha256) ||
    receipt.archive_ref !== receipt.sha256 + '.bin'
  )
    throw Error('INVALID_RECEIPT');
  const bytes = await archive.readVerifiedArchive(receipt.sha256);
  if (!bytes || BigInt(bytes.length) !== receipt.size) throw Error('ARCHIVE_READ_FAILED');
  const claims = decodeSyntheticBatch(bytes, { receiptId, sha256: receipt.sha256 });

  if (receipt.duplicate_of) {
    const original = await receipts.archiveMetadata(receipt.duplicate_of);
    if (
      !original || original.receipt_id !== receipt.duplicate_of || original.duplicate_of ||
      original.receipt_id === receiptId || original.sha256 !== receipt.sha256 ||
      original.size !== receipt.size || original.archive_ref !== receipt.archive_ref
    ) throw Error('INVALID_DUPLICATE_RECEIPT');
    return { status: 'duplicate' as const, original: receipt.duplicate_of, claims: [] };
  }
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

// Read-only FIXTURE comparison. These are internal expectations, never X12
// payloads or delivery evidence. No transaction response can release a claim.
export async function inspectMixedResponses(
  receipts: Pick<ReturnType<typeof createReceiptStore>, 'archiveMetadata' | 'verifyMixed'>,
  archive: Pick<LocalFolderExchangeAdapter, 'readVerifiedArchive'>,
  receiptId: string,
) {
  const source = await readMixed(receipts, archive, receiptId);
  if (source.status === 'duplicate') return source;
  const { sha256, size, claims } = source;
  const verified = await receipts.verifyMixed(receiptId, sha256, size, claims);
  const decisions = mixedIntake(claims, 'SYN-P');
  const transactions = new Map<string, {
    interchange: string;
    group: string;
    transaction: string;
    syntax: '999';
    claims: {
      segment: number;
      id: string;
      intake: typeof decisions[number];
      response: '277CA' | null;
    }[];
  }>();
  for (const [i, claim] of claims.entries()) {
    const { interchange, group, transaction, claimSegment } = claim.source;
    const key = JSON.stringify([interchange, group, transaction]);
    const indexed = verified.claims[i];
    if (!indexed || indexed.segment !== claimSegment) throw Error('MIXED_INDEX_MISMATCH');
    if (!transactions.has(key))
      transactions.set(key, { interchange, group, transaction, syntax: '999', claims: [] });
    const intake = decisions[i]!;
    transactions.get(key)!.claims.push({
      segment: claimSegment,
      id: indexed.id,
      intake,
      response: mixedResponsePreview(intake.status).response,
    });
  }
  return {
    status: 'comparison' as const,
    receiptId,
    sha256,
    transactions: [...transactions.values()],
    releaseAllowed: false as const,
  };
}
