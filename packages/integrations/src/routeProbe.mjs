import { webhookProbe } from './webhookProbe.mjs';
import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { submitReserved } from '@rez-claims/domain';
import { S3ExchangeAdapter } from './files/S3ExchangeAdapter.js';
import { SyntheticApiExchange } from './files/SyntheticApiExchange.js';
import { bankRouteLab } from './mock-bank.mjs';
import { sftpLab } from './sftp-lab.mjs';
const hash = (b) => createHash('sha256').update(b).digest('hex');

// Never resolve a configured hostname or alias. Every probe has a fresh receiver.
export async function routeProbe(flow, { transport, path, authentication }) {
  const inbound = ['inbound', 'response', 'roster', 'rates', 'status', 'funding'].includes(flow);
  const id = randomUUID(),
    key = id + '.json';
  const reply = flow === 'response';
  const trace = randomUUID();
  const remittance = Buffer.from(JSON.stringify({ synthetic: true, documentId: id, trace }));
  const acknowledgment = {
    synthetic: true,
    documentId: id,
    trace,
    sha256: hash(remittance),
    response: '999_ACCEPTED',
  };
  const bytes = reply
    ? Buffer.from(JSON.stringify(acknowledgment))
    : Buffer.from(JSON.stringify({ synthetic: true, id, flow }));
  const root = 'rez-claims-demo/' + id + '/';
  const remit = flow === 'remit';
  const paths = {
    inbound: inbound && !(reply && transport === 'SFTP') ? path : root + 'in/',
    outbound: inbound || remit ? root + 'out/' : path,
    remit: remit ? path : root + 'remit/',
    response: reply ? path : root + 'response/',
  };
  const results = ['Validated test path and authentication selection'];
  if (authentication === 'Signed webhook') {
    assert.ok(flow === 'status' ? transport === 'Bank API' :
      (flow === 'response' || flow === 'inbound') && transport === 'HTTPS');
    const payload = flow === 'status'
      ? Buffer.from(JSON.stringify({ synthetic: true, clientReference: id, state: 'SETTLED' }))
      : bytes;
    const event = JSON.parse(webhookProbe(flow, path, id, payload).toString());
    results.push(
      'Verified one signed test event on the selected path',
      'Rejected unsigned, altered, misrouted and out-of-window events',
      'Ignored an identical retry and blocked conflicting reuse of its event ID',
    );
    if (reply) {
      assert.deepEqual(event, acknowledgment);
      results.push('Matched the 835 document, trace and checksum to the test acknowledgment');
    } else if (flow === 'status') {
      assert.equal(event.clientReference, id);
      assert.equal(event.state, 'SETTLED');
      results.push('Matched the settlement notice to a test reference without submitting a payment');
    } else {
      assert.equal(event.id, id);
      results.push('Matched the inbound test receipt without polling for files');
    }
    return results;
  }
  const storage = new Map();
  if (transport === 'Bank API') {
    const lab = await bankRouteLab(flow, path);
    try {
      if (flow === 'funding') {
        assert.equal(await lab.client.availableCents(), 500000);
        assert.deepEqual(lab.requests, [['GET', '/' + path]]);
        results.push('Read the simulated USD balance only. No payout was submitted.');
      } else if (flow === 'status') {
        const request = lab.existing;
        const ref = request.clientReference;
        const accepted = await lab.client.lookup(request);
        assert.equal(accepted.state, 'ACCEPTED');
        lab.settle(ref);
        const settled = await lab.client.lookup(request);
        assert.equal(settled.state, 'SETTLED');
        assert.equal(settled.bankReference, accepted.bankReference);
        lab.returnFunds(ref);
        const returned = await lab.client.lookup(request);
        assert.equal(returned.state, 'RETURNED');
        assert.equal(returned.bankReference, accepted.bankReference);
        assert.deepEqual(lab.requests, Array(3).fill(['GET', '/' + path + ref]));
        results.push('Matched settlement and return to the same test payment.',
          'Read status only. No balance request or payout was submitted.');
      } else {
        const request = { clientReference: id, amountCents: 100 };
        const accepted = await submitReserved(lab.client, request);
        assert.equal(accepted.state, 'ACCEPTED');
        assert.deepEqual(await submitReserved(lab.client, request), accepted);
        assert.equal(lab.submissions(), 1);
        assert.deepEqual(lab.requests.filter(([method]) => method === 'POST'), [['POST', '/' + path]]);
        results.push('Confirmed a simulated $1 instruction by reference after timeout',
          'Verified the retry reused the original payment without resubmitting.');
      }
      if (flow !== 'payout') assert.equal(lab.submissions(), 0);
    } finally {
      lab.close();
    }
    return results;
  }
  let adapter, ssh;
  try {
    if (transport === 'SFTP') {
      ssh = await sftpLab(paths, new Map([[key, bytes]]), new Map(), (name, b) =>
        storage.set(name, b),
      );
      adapter = ssh.exchange(null);
      if (reply) {
        await adapter.publishOutbound(key, remittance, '835');
        await ssh.pickup(id);
        adapter = ssh.exchange(null, paths.response);
        results.push('Read back the 835 as the pickup partner and deposited a separate reply');
      }
      results.push('Verified temporary SSH keys and restricted partner access on loopback');
    } else if (transport === 'S3') {
      storage.set(paths.inbound + key, bytes);
      adapter = new S3ExchangeAdapter(
        {
          async send({ input, constructor }) {
            if (constructor.name === 'ListObjectsV2Command')
              return {
                Contents: [
                  {
                    Key: input.Prefix + key,
                    ETag: id,
                    Size: bytes.length,
                    LastModified: new Date(),
                  },
                ],
              };
            if (constructor.name === 'PutObjectCommand') {
              assert.equal(input.IfNoneMatch, '*');
              if (storage.has(input.Key))
                throw Object.assign(Error(), { $metadata: { httpStatusCode: 412 } });
              storage.set(input.Key, Buffer.from(input.Body));
              return { ChecksumSHA256: createHash('sha256').update(input.Body).digest('base64') };
            }
            const copy = storage.get(input.Key);
            return { ETag: id, ContentLength: copy.length, Body: { transformToByteArray: async () => copy } };
          },
        },
        {
          exchangeBucket: 'synthetic-exchange',
          archiveBucket: 'synthetic-archive',
          inboundPrefix: paths.inbound,
          outboundPrefix: remit ? paths.remit : paths.outbound,
          archivePrefix: path,
          maxBytes: 4096,
        },
      );
      results.push('Exercised the S3 adapter with an in-memory object store');
    } else if (transport === 'HTTPS') {
      storage.set(paths.inbound + key, bytes);
      adapter = new SyntheticApiExchange(paths, 12000, hash(bytes), null, async (url, init) => {
        const name = new URL(url).pathname.slice(1);
        if (name === paths.inbound)
          return Response.json([
            { key, size: bytes.length, revision: hash(bytes), modifiedAt: new Date() },
          ]);
        if (init.method === 'PUT') {
          assert.equal(init.headers.get('If-None-Match'), '*');
          if (storage.has(name)) return new Response(null, { status: 412 });
          storage.set(name, Buffer.from(init.body));
          return new Response(null, { status: 201 });
        }
        return new Response(storage.get(name));
      });
      results.push('Exercised HTTP requests with an in-memory receiver');
    } else throw Error('UNSUPPORTED_TRANSPORT');
    if (flow === 'archive') {
      const stored = await adapter.archive(hash(bytes) + '.bin', bytes);
      assert.equal(stored.sha256, hash(bytes));
      assert.deepEqual(await adapter.archive(hash(bytes) + '.bin', bytes), stored);
      assert.equal(hash(storage.get(path + stored.key)), stored.sha256);
      storage.delete(paths.inbound + key);
      assert.deepEqual(await adapter.readVerifiedArchive(stored.sha256), bytes);
      storage.set(path + stored.key, Buffer.alloc(bytes.length));
      await assert.rejects(adapter.readVerifiedArchive(stored.sha256), /ARCHIVE_READ_FAILED/);
      results.push('Verified archive checksum after readback and repeat storage');
    } else if (inbound) {
      const listed = await adapter.listInbound();
      assert.equal(listed.length, 1);
      const [item] = listed;
      assert.equal(item.key, key);
      assert.ok(item.revision);
      await assert.rejects(
        adapter.readInbound(key, 'stale-' + item.revision),
        /SOURCE_CHANGED|EXCHANGE_READ_FAILED/,
      );
      const retrieved = await adapter.readInbound(key, item.revision);
      assert.equal(hash(retrieved), hash(bytes));
      results.push('Rejected a stale file revision and verified the listed version');
      if (reply) {
        assert.deepEqual(JSON.parse(retrieved.toString()), acknowledgment);
        results.push('Matched the 835 document, trace and checksum to the test acknowledgment');
      }
      results.push('Listed and verified a generated inbound file');
    } else {
      const publish = () => adapter.publishOutbound(key, bytes, remit ? '835' : 'probe');
      const first = await publish();
      if (transport === 'S3') {
        await assert.rejects(publish(), /OUTBOUND_UNCONFIRMED/);
        results.push('Duplicate held for independent delivery verification');
      } else {
        assert.deepEqual(await publish(), first);
        results.push('Verified identical retry without replacing the file');
      }
      if (remit) results.push('Checked the separate 835 pickup directory');
      assert.equal(hash(storage.get(path + key)), hash(bytes));
      results.push('Verified generated outbound file at the test receiver');
    }
    return results;
  } finally {
    ssh?.close();
  }
}
