import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createReceiptStore } from '@rez-claims/db';
import { InboundReceiptPoller } from '@rez-claims/domain';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { preflight837 } from '@rez-claims/worker';

if (!process.send) throw Error('ISOLATED_DRILL_REQUIRED');
const [{ url, root, receiptId, route, expectedDigest }] = await once(process, 'message');
assert.match(url, /^postgresql:\/\/claims_local:claims_local_only@127\.0\.0\.1:\d+\/claims_drill_[a-f0-9]{32}$/);
const store = createReceiptStore(url);
try {
  const archive = await LocalFolderExchangeAdapter.create(root);
  // The drop has already been replaced. The original must still route by receipt.
  const original = await preflight837(store, archive, receiptId, route);
  assert.equal(original.status, 'indexed');
  assert.equal(original.index.sha256, expectedDigest);
  assert.deepEqual(original.index.entries.map((entry) => entry.format), ['837P', '837I']);
  const poller = new InboundReceiptPoller(archive, store);
  const now = Date.now();
  assert.equal((await poller.poll(now)).recorded, 0);
  assert.equal((await poller.poll(now + 1)).recorded, 1);
  const second = (await store.list()).find((entry) => entry.id !== receiptId);
  assert.ok(second);
  await assert.rejects(preflight837(store, archive, second.id, route), /TRANSACTION_ROUTE_MISMATCH/);
  assert.deepEqual(await preflight837(store, archive, receiptId, route), original);
} finally {
  await store.close();
  process.disconnect();
}
