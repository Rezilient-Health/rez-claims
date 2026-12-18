import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createReceiptStore, familyExample, mixedFixture } from '@rez-claims/db';
import { InboundReceiptPoller } from '@rez-claims/domain';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { indexMixedReceipt } from '../apps/worker/dist/mixedReceipt.js';
import { loadMixedSample } from '../apps/worker/dist/mixedSample.js';

const hash = (data) => createHash('sha256').update(data).digest('hex');

// Only called on the fresh synthetic source. No fixture generation during restore.
export async function stageFamily(source) {
  const receipts = createReceiptStore(source.url);
  try {
    const family = await loadMixedSample(source.root, receipts, 'family');
    assert.equal(family.status, 'indexed');
    const directory = join(source.root, 'rehearsal');
    const files = await LocalFolderExchangeAdapter.create(directory);
    const child = familyExample().companions[0].companion.memberId;
    for (const control of ['000000202', '000000203']) {
      const sample = JSON.parse(mixedFixture().toString());
      sample.envelope = sample.envelope.replaceAll('000000001', control);
      for (const entry of sample.companions) entry.companion.memberId = child;
      const bytes = Buffer.from(JSON.stringify(sample));
      const key = 'repeat-' + control + '.json';
      await writeFile(join(directory, 'inbound', key), bytes, { flag: 'wx', mode: 0o600 });
      const poller = new InboundReceiptPoller(
        {
          listInbound: () => files.listExpectedInbound([key]),
          readInbound: (_, revision) => files.readInbound(key, revision),
          archive: (name, data) => files.archive(name, data),
        },
        receipts,
      );
      await poller.poll(Date.now());
      assert.equal((await poller.poll(Date.now())).recorded, 1);
      const row = await receipts.delivery(hash(key), hash(bytes));
      assert.equal((await indexMixedReceipt(receipts, files, row.receipt_id)).status, 'indexed');
    }
  } finally {
    await receipts.close();
  }
}

// Only a digest leaves this check. Compare the receipt view with both focused
// histories, including the second page and the held and rejected submissions.
export async function familyDigest(lab, store) {
  const receipts = createReceiptStore(lab.url);
  try {
    // Pin the complete mixed index, including rows that a scoped patient read
    // would otherwise omit. These encounters must remain outside adjudication.
    const counts = await lab.db.query(`
      SELECT count(*)::int AS claims, count(m.person_id)::int AS links,
        count(DISTINCT c.receipt_id)::int AS files, count(DISTINCT m.person_id)::int AS people,
        count(j.id)::int AS jobs
      FROM local_mixed_claims c
      LEFT JOIN local_mixed_people m ON m.claim_id=c.id
      LEFT JOIN claim_jobs j ON j.idempotency_key=c.job_key`);
    assert.deepEqual(counts.rows, [{ claims: 12, links: 12, files: 3, people: 2, jobs: 0 }]);
    const digest = hash(familyExample().bytes);
    const original = await receipts.delivery(hash('mixed-837-family-v1.json'), digest);
    const copy = await receipts.delivery(hash('mixed-837-family-v1-copy.json'), digest);
    assert.equal(original.duplicate_of, null);
    assert.equal(copy.duplicate_of, original.receipt_id);
    const detail = await receipts.detail(original.receipt_id);
    assert.deepEqual(await receipts.detail(copy.receipt_id), detail);
    assert.equal(detail.format, 'MIXED_837');
    const claims = detail.claims;
    assert.deepEqual(
      claims.map((c) => c.intake.status),
      ['passed', 'held', 'rejected', 'rejected', 'passed', 'passed'],
    );
    assert.equal(new Set(claims.map((c) => c.syntheticParties.subscriberId)).size, 1);
    const dependent = claims[0].claimsPatientId;
    const subscriber = claims[5].claimsPatientId;
    assert.notEqual(dependent, subscriber);
    assert.ok(claims.slice(0, 5).every((c) => c.claimsPatientId === dependent));
    const request = { mode: 'claim', claim: claims[2].claimId, historyPage: 0 };
    const first = await store.registryPage(request);
    const second = await store.registryPage({
      ...request,
      revision: first.revision,
      historyPage: 1,
    });
    const parent = await store.registryPage({ ...request, claim: claims[5].claimId });
    for (const page of [first, second, parent]) {
      assert.equal(page.total, 1);
      assert.equal(page.profile.coverage.length, 0);
      assert.equal(page.profile.id, page === parent ? subscriber : dependent);
    }
    assert.equal(first.historyTotal, 11);
    assert.equal(first.profile.claims.length, 10);
    assert.equal(first.profile.claims[0].id, request.claim);
    assert.equal(second.profile.claims.length, 1);
    assert.equal(parent.historyTotal, 1);
    assert.equal(parent.profile.claims[0].id, claims[5].claimId);
    const visits = [...first.profile.claims, ...second.profile.claims, ...parent.profile.claims];
    assert.equal(new Set(visits.map((c) => c.id)).size, 12);
    assert.equal(new Set(visits.map((c) => c.receipt)).size, 3);
    assert.ok(visits.every((c) => c.receipt !== copy.receipt_id && c.submittedPayerId === 'SYN-P'));
    assert.deepEqual(
      visits
        .filter((c) => c.receipt === original.receipt_id)
        .map((c) => c.id)
        .sort(),
      claims.map((c) => c.claimId).sort(),
    );
    return hash(JSON.stringify({ original, copy, detail, first, second, parent }));
  } finally {
    await receipts.close();
  }
}
