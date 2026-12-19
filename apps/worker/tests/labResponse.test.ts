import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { verifyLabResponse } from '@rez-claims/worker';

const digest = (input: Buffer | string) => createHash('sha256').update(input).digest('hex');
const documentId = randomUUID();
const trace = randomUUID();
const key = documentId + '.json';
const sha256 = digest('synthetic remittance');
const reply = { synthetic: true, documentId, trace, sha256, response: '999_ACCEPTED' };
const doc = {
  kind: '835',
  id: documentId,
  sha256,
  sent: true,
  failed: false,
  response: null,
  requested: null,
  responseFailed: false,
  failedAt: null,
  sentAt: '2026-12-18T00:00:00Z',
  summary: { trace, amount: 12500, claim: 'synthetic', lines: [] },
};
const claim = { id: trace, documents: [doc] };

function evidence(text = JSON.stringify(reply)) {
  const bytes = Buffer.from(text);
  const hash = digest(bytes);
  const record = {
    receipt_id: randomUUID(),
    duplicate_of: null as string | null,
    sha256: hash,
    archive_ref: hash + '.bin',
    size: BigInt(bytes.length),
  };
  const receipts = {
    async delivery(source: string, revision: string) {
      if (source !== digest(key) || hash !== revision) throw Error('missing');
      return record;
    },
    async archiveMetadata() {
      return record;
    },
  };
  const archive = {
    async readVerifiedArchive() {
      return bytes;
    },
  };
  return { record, bytes, verify: () => verifyLabResponse(claim, key, hash, receipts, archive) };
}

test('lab reply emits only the matched document and recognized disposition', async () => {
  for (const response of ['999_ACCEPTED', '999_REJECTED', 'TA1_REJECTED']) {
    const item = evidence(JSON.stringify({ ...reply, response }));
    assert.deepEqual(await item.verify(), { documentId, response });
  }
});

test('even correctly archived replies cannot substitute another claim, version or command', async () => {
  for (const change of [
    { synthetic: false },
    { documentId: randomUUID() },
    { trace: randomUUID() },
    { sha256: digest('other') },
    { action: 'settle' },
    { response: 'UNKNOWN' },
  ]) {
    await assert.rejects(
      evidence(JSON.stringify({ ...reply, ...change })).verify(),
      /UNMATCHED_RESPONSE/,
    );
  }
  const repeated = JSON.stringify(reply).replace('{', '{"response":"999_REJECTED",');
  await assert.rejects(evidence(repeated).verify(), /UNMATCHED_RESPONSE/);
});

test('reject duplicate receipts, wrong archive references and damaged response bytes', async () => {
  const duplicate = evidence();
  duplicate.record.duplicate_of = randomUUID();
  await assert.rejects(duplicate.verify(), /UNVERIFIED_RESPONSE/);
  const wrong = evidence();
  wrong.record.archive_ref = 'other.bin';
  await assert.rejects(wrong.verify(), /UNVERIFIED_RESPONSE/);
  const corrupt = evidence();
  corrupt.bytes.fill(0);
  await assert.rejects(corrupt.verify(), /UNVERIFIED_RESPONSE/);
});
