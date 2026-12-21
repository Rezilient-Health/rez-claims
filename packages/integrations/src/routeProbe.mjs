import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { submitReserved } from '@rez-claims/domain';
import { S3ExchangeAdapter } from './files/S3ExchangeAdapter.js';
import { SyntheticApiExchange } from './files/SyntheticApiExchange.js';
import { mockBank } from './mock-bank.mjs';
import { sftpLab } from './sftp-lab.mjs';
const hash = (b) => createHash('sha256').update(b).digest('hex');

// Never resolve a configured hostname or alias. Every probe has a fresh receiver.
export async function routeProbe(flow, { transport, path }) {
  const inbound = ['inbound', 'response', 'roster', 'rates', 'status', 'funding'].includes(flow);
  const id = randomUUID(),
    key = id + '.json';
  const bytes = Buffer.from(JSON.stringify({ synthetic: true, id, flow }));
  const root = 'rez-claims-demo/' + id + '/';
  const remit = flow === 'remit';
  const paths = {
    inbound: inbound ? path : root + 'in/',
    outbound: inbound || remit ? root + 'out/' : path,
    remit: remit ? path : root + 'remit/',
    response: root + 'response/',
  };
  const results = ['Validated test path and authentication selection'];
  const storage = new Map();
  if (transport === 'Bank API') {
    const lab = await mockBank();
    try {
      assert.equal(await lab.client.availableCents(), 500000);
      results.push('Read simulated USD balance');
      if (flow !== 'funding') {
        const request = { clientReference: id, amountCents: 100 };
        const accepted = await submitReserved(lab.client, request);
        assert.equal(accepted.state, 'ACCEPTED');
        assert.equal(lab.submissions(), 1);
        results.push('Confirmed a simulated $1 instruction by reference after timeout');
        if (flow === 'status') {
          lab.settle(id);
          assert.equal((await lab.client.lookup(request)).state, 'SETTLED');
          lab.returnFunds(id);
          assert.equal((await lab.client.lookup(request)).state, 'RETURNED');
          results.push('Matched settlement and return');
        }
      }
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
              if (storage.has(input.Key)) throw Object.assign(Error(), { $metadata: { httpStatusCode: 412 } });
              storage.set(input.Key, Buffer.from(input.Body));
              return { ChecksumSHA256: createHash('sha256').update(input.Body).digest('base64') };
            }
            const copy = storage.get(input.Key);
            return { ContentLength: copy.length, Body: { transformToByteArray: async () => copy } };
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
      results.push('Verified archive checksum after readback');
    } else if (inbound) {
      assert.equal((await adapter.listInbound())[0].key, key);
      assert.equal(hash(await adapter.readInbound(key)), hash(bytes));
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
