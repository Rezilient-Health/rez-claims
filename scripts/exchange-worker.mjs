import { randomUUID, createHash } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { PutObjectCommand, GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import {
  scenarios,
  exchangeScenarios,
  parseLocalDatabaseUrl,
  LocalCommand,
} from '@rez-claims/contracts';
import {
  createLocalClaims,
  createReceiptStore,
  createRosterStore,
  createScheduleStore,
} from '@rez-claims/db';
import { InboundReceiptPoller } from '@rez-claims/domain';
import { fixture, decode, priceBatch } from '../apps/worker/dist/localRuns.js';
import { testClient } from './synthetic-exchange.mjs';

const root = 'rez-claims-demo/';
const hash = (b) => createHash('sha256').update(b).digest('hex');
const json = (data) => Buffer.from(JSON.stringify(data));

export function exchangeWorker(url, id, client, scope, extended = false) {
  const store = createLocalClaims(url, id, extended),
    receipts = createReceiptStore(url),
    rosters = createRosterStore(url),
    schedules = createScheduleStore(url, 'synthetic-fixtures');
  const prefix = root + 'exchange/inbound/' + id + '/';
  const work = root + 'processing/' + id + '/';
  async function pin(Key, Body) {
    if (!Body.length || Body.length > 65536) throw Error('INVALID_SIZE');
    const ChecksumSHA256 = createHash('sha256').update(Body).digest('base64');
    return store.object(Key, hash(Body), Body.length, async () => {
      const result = await client.send(
        new PutObjectCommand({
          ...scope,
          Key,
          Body,
          ChecksumSHA256,
          ServerSideEncryption: 'AES256',
          IfNoneMatch: '*',
        }),
      );
      if (
        !result.VersionId ||
        result.VersionId === 'null' ||
        !result.ETag ||
        result.ChecksumSHA256 !== ChecksumSHA256
      )
        throw Error('UNCONFIRMED_WRITE');
      return { version_id: result.VersionId, etag: result.ETag };
    });
  }
  async function verify(ref) {
    const { object_key: Key, version_id: VersionId, etag: IfMatch } = ref;
    const r = await client.send(new GetObjectCommand({ ...scope, Key, VersionId, IfMatch }));
    if (r.VersionId !== VersionId || r.ContentLength !== ref.size) {
      r.Body?.destroy?.();
      throw Error('SOURCE_CHANGED');
    }
    const bytes = Buffer.from(await r.Body.transformToByteArray());
    if (hash(bytes) !== ref.sha256) throw Error('CORRUPT_OBJECT');
    await store.verified(Key);
    return bytes;
  }
  async function drop(name, expected, source = undefined) {
    if (!source) source = await pin(prefix + name, expected);
    if (source.sha256 !== hash(expected) || source.object_key !== prefix + name)
      throw Error('INPUT_MISMATCH');
    let copy, receipt;
    const poller = new InboundReceiptPoller(
      {
        async listInbound() {
          const result = await client.send(
            new ListObjectsV2Command({ ...scope, Prefix: source.object_key, MaxKeys: 1 }),
          );
          const file = result.Contents?.[0];
          if (
            file?.Key !== source.object_key ||
            file.Size !== source.size ||
            file.ETag !== source.etag ||
            !file.LastModified
          )
            throw Error('UNEXPECTED_INPUT');
          return [
            {
              key: source.object_key,
              size: file.Size,
              revision: file.ETag,
              modifiedAt: file.LastModified,
            },
          ];
        },
        readInbound: () => verify(source),
        async archive(key, bytes) {
          const ref = await pin(root + 'archive/raw/' + key, bytes);
          copy = await verify(ref);
          return { key, size: copy.length, sha256: hash(copy) };
        },
      },
      {
        async record(item) {
          receipt = item;
          return 'recorded';
        },
      },
    );
    for (let n = 0; n < 2 && !receipt; n++) {
      if (n) await pause(250);
      const result = await poller.poll(Date.now());
      if (result.failed || result.verificationFailures) throw Error('ARCHIVE_FAILED');
    }
    if (!receipt || !copy || receipt.sha256 !== source.sha256) throw Error('UNVERIFIED_ARCHIVE');
    const staged = await verify(await pin(work + name, copy));
    await verify(
      await pin(
        work + name + '.receipt.json',
        json({
          synthetic: true,
          batch: id,
          source: source.object_key,
          version: source.version_id,
          ...receipt,
        }),
      ),
    );
    return { staged, receipt };
  }
  async function send(selected) {
    const batch = (await store.list(undefined, id))[0];
    if (!batch?.s3Demo || batch.ready) throw Error('INVALID_BATCH');
    const plan = batch.expectedClaims === 14 ? scenarios : exchangeScenarios;
    if (selected && !plan.includes(selected)) throw Error('UNKNOWN_SCENARIO');
    for (const scenario of plan) {
      if (selected && scenario !== selected) continue;
      const data = JSON.parse(fixture(id, scenario));
      await pin(prefix + scenario + '.837', Buffer.from(data.envelope));
    }
  }
  async function discover() {
    const found = new Set(),
      seen = new Set();
    let token;
    do {
      const page = await client.send(
        new ListObjectsV2Command({ ...scope, Prefix: prefix, ContinuationToken: token }),
      );
      for (const row of page.Contents ?? []) {
        if (!row.Key?.startsWith(prefix)) throw Error('INVALID_LIST');
        found.add(row.Key.slice(prefix.length));
      }
      if (!page.IsTruncated) break;
      token = page.NextContinuationToken;
      if (!token || seen.has(token)) throw Error('INVALID_PAGE');
      seen.add(token);
    } while (true);
    return found;
  }
  async function intake(scenario, source) {
    const generated = Buffer.from(fixture(id, scenario));
    const test = JSON.parse(generated.toString());
    const { staged, receipt } = await drop(scenario + '.837', Buffer.from(test.envelope), source);
    await receipts.record(receipt);
    // Companion data comes only from the generated scenario. Controls and charges come from verified bytes.
    await store.receive(id, scenario, receipt.sha256, (receiptId) =>
      decode(generated, receiptId, staged, { batch: id, scenario }),
    );
  }
  async function tick() {
    await store.exchangeTick();
    for (const batch of await store.pending()) {
      try {
        const found = await discover();
        const existing = new Set(
          (await store.list(undefined, id))[0].claims.map((c) => c.scenario),
        );
        for (const scenario of batch.extended_demo ? scenarios : exchangeScenarios) {
          if (existing.has(scenario) || !found.has(scenario + '.837')) continue;
          // Duplicate fixtures depend on the original encounter, even when deliveries are reordered.
          if (
            ['possible-duplicate', 'exact-duplicate', 'reused-control'].includes(scenario) &&
            !existing.has('professional')
          )
            continue;
          const ref = await store.source(prefix + scenario + '.837');
          if (!ref) continue;
          await intake(scenario, ref);
          existing.add(scenario);
        }
        if (!existing.size) continue;
        await priceBatch(store, batch.id, rosters, schedules);
      } catch {
        await store.block(id, 'ARCHIVE_FAILED', 'EXCHANGE');
        throw Error('INTAKE_STOPPED');
      }
    }
    for (const d of await store.unsent()) {
      try {
        await store.verifyOutbound(d);
        const data = json(d.payload);
        const key = root + 'exchange/outbound/' + id + '/' + d.kind + '-' + d.id + '.json';
        const pickup = await verify(await pin(key, data));
        await store.sent(d.id, hash(pickup));
      } catch {
        await store.publicationFailed(d.id);
      }
    }
    for (const doc of await store.requested()) {
      try {
        const reply = {
          synthetic: true,
          batch: id,
          documentId: doc.id,
          sha256: doc.sha256,
          response: doc.requested_response,
        };
        const { staged } = await drop('response-' + doc.id + '.json', json(reply));
        const parsed = JSON.parse(staged.toString());
        if (parsed.batch !== id || parsed.sha256 !== doc.sha256 || parsed.documentId !== doc.id)
          throw Error('WRONG_RESPONSE');
        await store.command(
          LocalCommand.parse({
            action: 'acknowledge',
            id: doc.claim_id,
            version: doc.claim.version,
            documentId: parsed.documentId,
            response: parsed.response,
          }),
        );
      } catch {
        await store.responseFailed(doc.id);
      }
    }
    await store.exchangeTick();
  }
  return {
    async start(trigger, empty) {
      await store.command(LocalCommand.parse({ action: 'start', id, trigger, empty }));
    },
    send,
    tick,
    close: () => Promise.all([store.close(), receipts.close(), rosters.close(), schedules.close()]),
  };
}

if (import.meta.main) {
  let service, client;
  try {
    const args = process.argv.slice(2);
    const sender = args[0] === '--send';
    const create = args[0] === '--create-synthetic' || args[0] === '--listen';
    if (
      create
        ? (args.length !== 3 && !(args.length === 4 && args[3] === '--full')) ||
          !['INITIATION', 'SETTLEMENT'].includes(args[1]) ||
          !['funded', 'empty'].includes(args[2])
        : sender
          ? args.length !== 2 && args.length !== 3
          : args.length !== 2 || args[0] !== '--resume'
    )
      throw Error('INVALID_ARGS');
    const id = create ? randomUUID() : args[1];
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)) throw Error('INVALID_ID');
    const url = parseLocalDatabaseUrl(
      process.env.DATABASE_URL ??
        'postgresql://claims_local:claims_local_only@127.0.0.1:54329/claims_local',
    );
    if (new URL(url).hostname !== '127.0.0.1') throw Error('INVALID_HOST');
    const aws = testClient();
    client = aws.client;
    service = exchangeWorker(url, id, client, aws.scope, args[3] === '--full');
    if (create) await service.start(args[1], args[2] === 'empty');
    console.log(JSON.stringify({ syntheticBatch: id }));
    if (sender || args[0] === '--create-synthetic')
      await service.send(sender ? args[2] : undefined);
    const signal = new AbortController();
    for (const name of ['SIGTERM', 'SIGINT']) process.once(name, () => signal.abort());
    while (!sender && !signal.signal.aborted) {
      await service.tick();
      await pause(3000, undefined, { signal: signal.signal }).catch(() => {});
    }
  } catch {
    console.error(
      'Demo worker stopped. Check arguments, database, SSO and run status before resuming.',
    );
    process.exitCode = 1;
  } finally {
    await service?.close();
    client?.destroy();
  }
}
