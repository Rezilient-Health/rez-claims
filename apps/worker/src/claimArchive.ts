import { controlManifest } from './controlExamples.js';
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
  const trusted = testRoute(profile.sender.interchangeId);
  if (profile.usage !== trusted.usage || profile.direction !== trusted.direction ||
      profile.interchangeVersion !== trusted.interchangeVersion ||
      profile.sender.qualifier !== trusted.sender.qualifier ||
      profile.sender.applicationId !== trusted.sender.applicationId ||
      profile.receiver.qualifier !== trusted.receiver.qualifier ||
      profile.receiver.interchangeId !== trusted.receiver.interchangeId ||
      profile.receiver.applicationId !== trusted.receiver.applicationId ||
      !profile.guides.every((g) => trusted.guides.some((t) =>
        g.group === t.group && g.version === t.version && g.format === t.format)))
    throw Error('UNKNOWN_TEST_ROUTE');
  if (result.status === 'duplicate') return result;
  const scopeHash = controlScope(profile, result.index.interchange);
  const original = await receipts.registerTestControl(receiptId, result.index.sha256, scopeHash);
  if (original) return { status: 'conflict' as const, reason: 'REUSED_CONTROL' as const, receiptId, original };
  return result;
}

function controlScope(profile: ClaimRoute, interchange: string) {
  const scope = JSON.stringify([
    profile.direction, profile.usage,
    profile.sender.qualifier, profile.sender.interchangeId,
    profile.receiver.qualifier, profile.receiver.interchangeId,
    interchange,
  ]);
  return createHash('sha256').update(scope).digest('hex');
}

// These two generated routes are the entire local test allowlist. An archived
// ISA may select a profile, but may never define its own sender or guide.
function testRoute(sender: string): ClaimRoute {
  if (sender !== 'SYN' && sender !== 'ALT') throw Error('UNKNOWN_TEST_ROUTE');
  return {
    usage: 'T', direction: 'inbound', interchangeVersion: '00501',
    sender: { qualifier: 'ZZ', interchangeId: sender, applicationId: 'FROM' },
    receiver: { qualifier: 'ZZ', interchangeId: 'TEST', applicationId: 'TO' },
    guides: [
      { group: 'FIX', version: 'PRO', format: '837P' },
      { group: 'FIX', version: 'FAC', format: '837I' },
    ],
  };
}

export async function verifyTestControls(
  receipts: ReturnType<typeof createReceiptStore>,
  archive: Pick<LocalFolderExchangeAdapter, 'readVerifiedArchive'>,
) {
  try {
    for (const row of await receipts.testControlEvidence()) {
      const receipt = await receipts.archiveMetadata(row.receipt_id);
      if (!receipt || receipt.duplicate_of || receipt.sha256 !== row.sha256 ||
          receipt.archive_ref !== row.sha256 + '.bin') throw Error('INVALID_CONTROL_SOURCE');
      const bytes = await archive.readVerifiedArchive(row.sha256);
      if (!bytes || BigInt(bytes.length) !== receipt.size) throw Error('ARCHIVE_READ_FAILED');
      // ISA06 is fixed width. indexClaimArchive verifies the complete envelope.
      const route = testRoute(bytes.subarray(35, 50).toString('ascii').trimEnd());
      const index = indexClaimArchive(bytes, { size: bytes.length, sha256: row.sha256 }, route);
      if (controlScope(route, index.interchange) !== row.scope_hash)
        throw Error('CONTROL_EVIDENCE_MISMATCH');
    }
  } catch {
    throw Error('LOCAL_ARCHIVE_PREFLIGHT_FAILED');
  }
}

// The durable receipt is the retry point even if the sender removed the drop.
// Restrict automatic registration to the exact local rehearsal manifest.
export async function registerPendingExamples(
  receipts: ReturnType<typeof createReceiptStore>,
  archive: LocalFolderExchangeAdapter,
) {
  for (const row of await receipts.pendingTestControls(controlManifest))
    await register837(receipts, archive, row.receipt_id, testRoute('SYN'));
}
