import { createHash, randomUUID, randomInt } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import {
  S3Client,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { InboundReceiptPoller } from '@rez-claims/domain';
import { indexClaimArchive } from '@rez-claims/x12';

const root = 'rez-claims-demo/';
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const json = (value) => Buffer.from(JSON.stringify(value, null, 2) + '\n');

// Transport fixture only. No partner codes, clinical data, adjudication or financial release.
function envelope(id) {
  const control = String(randomInt(1, 1000000000)).padStart(9, '0');
  const isa = [
    'ISA',
    '00',
    ' '.repeat(10),
    '00',
    ' '.repeat(10),
    'ZZ',
    'SYNTHETIC'.padEnd(15),
    'ZZ',
    'DEMO'.padEnd(15),
    '261216',
    '1200',
    '^',
    '00501',
    control,
    '0',
    'T',
    ':',
  ].join('*');
  return Buffer.from(
    [
      isa,
      'GS*FIX*SYNTHETIC*DEMO***9**FIXTURE',
      'ST*837*01*FIXTURE',
      'CLM*SYN-' + id + '*300.00',
      'LX*1',
      'SE*4*01',
      'GE*1*9',
      'IEA*1*' + control,
      '',
    ].join('~'),
  );
}

export function versionedTestFiles(client, scope) {
  const created = new Map();
  async function put(Key, Body) {
    if (!Key.startsWith(root) || Key.includes('..') || created.has(Key)) throw Error('INVALID_TEST_KEY');
    const ChecksumSHA256 = createHash('sha256').update(Body).digest('base64');
    const result = await client.send(
      new PutObjectCommand({
        ...scope,
        Key,
        Body,
        IfNoneMatch: '*',
        ChecksumSHA256,
        ServerSideEncryption: 'AES256',
      }),
    );
    if (
      !result.VersionId ||
      result.VersionId === 'null' ||
      !result.ETag ||
      result.ChecksumSHA256 !== ChecksumSHA256
    )
      throw Error('UNCONFIRMED_WRITE');
    created.set(Key, {
      VersionId: result.VersionId,
      IfMatch: result.ETag,
      size: Body.length,
      digest: hash(Body),
    });
  }
  async function read(Key) {
    const ref = created.get(Key);
    if (!ref) throw Error('UNKNOWN_OBJECT');
    const { VersionId, IfMatch, size, digest } = ref;
    const result = await client.send(new GetObjectCommand({ ...scope, Key, VersionId, IfMatch }));
    if (result.ContentLength !== size || result.VersionId !== VersionId) {
      result.Body?.destroy?.();
      throw Error('VERSION_MISMATCH');
    }
    const bytes = Buffer.from(await result.Body.transformToByteArray());
    if (hash(bytes) !== digest) throw Error('CHECKSUM_MISMATCH');
    return bytes;
  }
  return { created, put, read };
}

export async function exercise(client, scope) {
  const id = randomUUID();
  const name = id + '.837';
  const inbound = root + 'exchange/inbound/' + name;
  const expected = envelope(id);
  const {created, put, read} = versionedTestFiles(client, scope);
  await put(inbound, expected);
  let copy, receipt;
  const poller = new InboundReceiptPoller(
    {
      async listInbound() {
        const result = await client.send(
          new ListObjectsV2Command({ ...scope, Prefix: inbound, MaxKeys: 1 }),
        );
        const row = result.Contents?.[0];
        if (
          row?.Key !== inbound ||
          row.Size !== expected.length ||
          row.ETag !== created.get(inbound).IfMatch ||
          !row.LastModified
        )
          throw Error('SOURCE_CHANGED');
        return [{ key: name, size: row.Size, modifiedAt: row.LastModified, revision: row.ETag }];
      },
      async readInbound(key) {
        if (key !== name) throw Error('UNEXPECTED_KEY');
        return read(inbound);
      },
      async archive(key, bytes) {
        const target = root + 'archive/raw/' + key;
        await put(target, bytes);
        copy = await read(target);
        return { key, sha256: hash(copy), size: copy.length };
      },
    },
    {
      async record(item) {
        receipt = item;
        return 'recorded';
      },
    },
  );
  for (let i = 0; i < 2 && !receipt; i++) {
    if (i) await wait(250);
    const status = await poller.poll(Date.now());
    if (status.failed || status.verificationFailures) throw Error('INTAKE_FAILED');
  }
  if (!receipt || !copy || receipt.sha256 !== hash(expected)) throw Error('UNVERIFIED_ARCHIVE');
  const work = root + 'processing/' + id + '/';
  await put(work + name, copy);
  const staged = await read(work + name);
  const index = indexClaimArchive(staged, receipt, {
    usage: 'T', direction: 'inbound', interchangeVersion: '00501',
    sender: { qualifier: 'ZZ', interchangeId: 'SYNTHETIC', applicationId: 'SYNTHETIC' },
    receiver: { qualifier: 'ZZ', interchangeId: 'DEMO', applicationId: 'DEMO' },
    guides: [{ group: 'FIX', version: 'FIXTURE', format: '837P' }],
  });
  const transactions = index.entries.length;
  if (transactions !== 1) throw Error('INVALID_TEST_ENVELOPE');
  const manifest = work + 'receipt.json';
  await put(
    manifest,
    json({
      id,
      synthetic: true,
      source: inbound,
      index,
      sourceVersion: created.get(inbound).VersionId,
      archive: root + 'archive/raw/' + receipt.archiveRef,
      archiveVersion: created.get(root + 'archive/raw/' + receipt.archiveRef).VersionId,
      sha256: receipt.sha256,
      size: receipt.size,
    }),
  );
  await read(manifest);
  const output = root + 'exchange/outbound/' + id + '-receipt.json';
  await put(
    output,
    json({
      id,
      synthetic: true,
      kind: 'TRANSPORT_RECEIPT',
      transactions,
      sha256: receipt.sha256,
      status: 'ARCHIVE_VERIFIED',
    }),
  );
  await read(output);
  return {
    id,
    inbound,
    processing: work,
    archive: root + 'archive/raw/' + receipt.archiveRef,
    output,
    verified: true,
  };
}

export function testClient() {
  const profile = 'test-sso';
  const Bucket = 'rezilient-mirth-connect-files-test';
  const region = 'us-east-1';
  const ExpectedBucketOwner = execFileSync(
    'aws',
    ['sts', 'get-caller-identity', '--profile', profile, '--query', 'Account', '--output', 'text'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();
  if (!/^\d{12}$/.test(ExpectedBucketOwner)) throw Error('INVALID_ACCOUNT');
  const client = new S3Client({
    profile,
    region,
    ignoreConfiguredEndpointUrls: true,
    maxAttempts: 1,
  });
  return { client, scope: { Bucket, ExpectedBucketOwner } };
}
if (import.meta.main) {
  try {
    if (process.argv.length !== 3 || process.argv[2] !== '--create-synthetic')
      throw Error('EXPLICIT_OPT_IN_REQUIRED');
    const { client, scope } = testClient();
    try {
      console.log(JSON.stringify(await exercise(client, scope)));
    } finally {
      client.destroy();
    }
  } catch (e) {
    console.error(
      'Synthetic exchange stopped.',
      e?.$metadata?.httpStatusCode ??
        'Check test SSO, explicit opt-in and versioned bucket permissions.',
    );
    process.exitCode = 1;
  }
}
