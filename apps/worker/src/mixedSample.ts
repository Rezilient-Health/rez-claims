import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createReceiptStore, mixedFixture, familyExample } from '@rez-claims/db';
import { InboundReceiptPoller } from '@rez-claims/domain';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { indexMixedReceipt } from './mixedReceipt.js';

const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

// The rehearsal can only create or replay these two known generated objects.
export async function loadMixedSample(
  root: string,
  receipts: ReturnType<typeof createReceiptStore>,
  sample: 'standard' | 'family' = 'standard',
) {
  const folder = join(root, 'rehearsal');
  const files = await LocalFolderExchangeAdapter.create(folder);
  const family = sample === 'family';
  const prefix = family ? 'mixed-837-family-v1' : 'mixed-837-example-v1';
  const bytes = family ? familyExample().bytes : mixedFixture();
  const sha256 = hash(bytes);
  async function receive(key: string) {
    try {
      await writeFile(join(folder, 'inbound', key), bytes, { flag: 'wx', mode: 0o600 });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
    const poller = new InboundReceiptPoller(
      {
        listInbound: () => files.listExpectedInbound([key]),
        readInbound: async (_, revision) => {
          const current = await files.readInbound(key, revision);
          if (!bytes.equals(current)) throw Error('SAMPLE_MISMATCH');
          return current;
        },
        archive: (name, data) => files.archive(name, data),
      },
      receipts,
    );
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await poller.poll(Date.now());
      if (result.failed || result.verificationFailures) throw Error('SAMPLE_NOT_VERIFIED');
      if (result.recorded + result.replayed === 1) return receipts.delivery(hash(key), sha256);
    }
    throw Error('SAMPLE_NOT_RECEIVED');
  }
  const original = await receive(prefix + '.json');
  if (original.duplicate_of) throw Error('SAMPLE_ORIGINAL_CONFLICT');
  const index = await indexMixedReceipt(receipts, files, original.receipt_id);
  if (index.status === 'duplicate' || index.claims.length !== (family ? 6 : 3))
    throw Error('SAMPLE_INDEX_MISMATCH');
  const duplicate = await receive(prefix + '-copy.json');
  if (duplicate.duplicate_of !== original.receipt_id) throw Error('SAMPLE_DUPLICATE_MISMATCH');
  return { original: original.receipt_id, duplicate: duplicate.receipt_id, status: index.status };
}
