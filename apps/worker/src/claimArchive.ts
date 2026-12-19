import { createHash } from 'node:crypto';
import type { createReceiptStore } from '@rez-claims/db';
import type { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { indexClaimArchive, type ClaimRoute } from '@rez-claims/x12';

// Re-open the recorded archive only. This path cannot enqueue work or publish a response.
export async function preflight837(
  receipts: Pick<ReturnType<typeof createReceiptStore>, 'archiveMetadata'>,
  archive: Pick<LocalFolderExchangeAdapter, 'readVerifiedArchive'>,
  receiptId: string,
  route: ClaimRoute,
) {
  if (route.direction !== 'inbound' || route.usage !== 'T') throw Error('TEST_INBOUND_ONLY');
  const receipt = await receipts.archiveMetadata(receiptId);
  if (!receipt || receipt.receipt_id !== receiptId || !/^[a-f0-9]{64}$/.test(receipt.sha256) ||
      receipt.archive_ref !== receipt.sha256 + '.bin') throw Error('INVALID_RECEIPT');
  const bytes = await archive.readVerifiedArchive(receipt.sha256);
  if (!bytes || BigInt(bytes.length) !== receipt.size) throw Error('ARCHIVE_READ_FAILED');
  const index = indexClaimArchive(bytes, { size: bytes.length, sha256: receipt.sha256 }, route);
  if (receipt.duplicate_of) {
    const original = await receipts.archiveMetadata(receipt.duplicate_of);
    if (!original || original.receipt_id !== receipt.duplicate_of || original.duplicate_of ||
        original.archive_ref !== receipt.archive_ref || original.size !== receipt.size ||
        original.sha256 !== receipt.sha256) throw Error('INVALID_DUPLICATE_RECEIPT');
    return { status: 'duplicate' as const, receiptId, original: original.receipt_id };
  }
  return { status: 'indexed' as const, receiptId, index };
}

// Separate from read-only preflight. Scope ISA13 to the interchange parties,
// independent of group versions, application IDs and transaction order.
export async function register837(
  receipts: Pick<ReturnType<typeof createReceiptStore>, 'archiveMetadata' | 'registerTestControl'>,
  archive: Pick<LocalFolderExchangeAdapter, 'readVerifiedArchive'>,
  receiptId: string,
  route: ClaimRoute,
) {
  const profile = structuredClone(route);
  const result = await preflight837(receipts, archive, receiptId, profile);
  if (result.status === 'duplicate') return result;
  const scope = JSON.stringify([
    profile.direction, profile.usage,
    profile.sender.qualifier, profile.sender.interchangeId,
    profile.receiver.qualifier, profile.receiver.interchangeId,
    result.index.interchange,
  ]);
  const scopeHash = createHash('sha256').update(scope).digest('hex');
  const original = await receipts.registerTestControl(receiptId, result.index.sha256, scopeHash);
  if (original) return { status: 'conflict' as const, reason: 'REUSED_CONTROL' as const, receiptId, original };
  return result;
}
