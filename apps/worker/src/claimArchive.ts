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
