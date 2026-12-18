// A fresh worker process must recover the same IDs from the original bytes.
import assert from 'node:assert/strict';
import { createReceiptStore } from '@rez-claims/db';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { indexMixedReceipt } from '@rez-claims/worker';
import { once } from 'node:events';
if (!process.send) throw Error('ISOLATED_DRILL_REQUIRED');
const [{ url, root, receiptId, expected }] = await once(process, 'message');
assert.match(
  url,
  /^postgresql:\/\/claims_local:claims_local_only@127\.0\.0\.1:\d+\/claims_drill_[a-f0-9]{32}$/,
);
const store = createReceiptStore(url);
try {
  const archive = await LocalFolderExchangeAdapter.create(root);
  assert.deepEqual(await indexMixedReceipt(store, archive, receiptId), {
    status: 'replayed',
    claims: expected,
  });
} finally {
  await store.close();
  process.disconnect();
}
