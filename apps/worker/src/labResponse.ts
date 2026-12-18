import { createHash } from 'node:crypto';
import type { LocalRuns } from '@rez-claims/contracts';
import type { createReceiptStore } from '@rez-claims/db';
import type { LocalFolderExchangeAdapter } from '@rez-claims/integrations';

const digest = (input: string | Buffer) => createHash('sha256').update(input).digest('hex');
type Claim = LocalRuns[number]['claims'][number];

// Only the fixed loopback JSON envelope. Never spread received fields into a command.
export async function verifyLabResponse(
  claim: Pick<Claim, 'id' | 'documents' | 'responseIssue'>,
  key: string,
  revision: string,
  receipts: Pick<ReturnType<typeof createReceiptStore>, 'delivery' | 'archiveMetadata'>,
  archive: Pick<LocalFolderExchangeAdapter, 'readVerifiedArchive'>,
) {
  const documents = claim.documents.filter((doc) => doc.kind === '835');
  const doc = documents[0];
  if (
    claim.responseIssue ||
    documents.length !== 1 ||
    !doc?.sent ||
    !doc.sentAt ||
    doc.failed ||
    !doc.sha256 ||
    !/^[a-f0-9]{64}$/.test(doc.sha256) ||
    !/^[a-f0-9]{64}$/.test(revision) ||
    doc.summary?.trace !== claim.id ||
    key !== doc.id + '.json'
  )
    throw Error('UNMATCHED_RESPONSE');

  const delivery = await receipts.delivery(digest(key), revision).catch(() => {
    throw Error('UNVERIFIED_RESPONSE');
  });
  const receipt = await receipts.archiveMetadata(delivery.receipt_id);
  if (
    delivery.duplicate_of ||
    !receipt ||
    receipt.duplicate_of ||
    receipt.receipt_id !== delivery.receipt_id ||
    receipt.sha256 !== revision ||
    receipt.archive_ref !== revision + '.bin'
  )
    throw Error('UNVERIFIED_RESPONSE');

  const bytes = await archive.readVerifiedArchive(revision);
  if (!bytes || BigInt(bytes.length) !== receipt.size || digest(bytes) !== revision)
    throw Error('UNVERIFIED_RESPONSE');

  // Canonical lab bytes exclude ambiguous duplicate fields, extra commands and stale versions.
  const documentId = doc.id;
  for (const response of ['999_ACCEPTED', '999_REJECTED', 'TA1_REJECTED'] as const) {
    const expected = { synthetic: true, documentId, trace: claim.id, sha256: doc.sha256, response };
    if (bytes.equals(Buffer.from(JSON.stringify(expected)))) return { documentId, response };
  }
  throw Error('UNMATCHED_RESPONSE');
}
