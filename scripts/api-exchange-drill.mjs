import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { template, scenarios, assess } from '@rez-claims/contracts';
import { createLocalClaims, fixture } from '@rez-claims/db';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { LocalFolderExchangeAdapter, SyntheticApiExchange } from '@rez-claims/integrations';
import { InboundReceiptPoller } from '@rez-claims/domain';
import { createReceiptStore } from '@rez-claims/db';
import { sandbox } from './lab-db.mjs';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
await sandbox(async ({ url, root }) => {
  const id = randomUUID();
  const token = randomBytes(32).toString('hex');
  const paths = Object.fromEntries(
    ['inbound', 'outbound', 'remit'].map((flow) => [flow, template(flow, 'HTTPS').path]),
  );
  const sources = new Map(
    scenarios.map((name) => [id + '-' + name + '.json', Buffer.from(fixture(id, name))]),
  );
  const modifiedAt = new Date().toISOString();
  const responses = new Map();
  const responsePath = template('response', 'HTTPS').path;
  const sent = new Map();
  let lost = false;
  const server = createServer(async (req, res) => {
    const end = (code, data) => {
      res.writeHead(code);
      res.end(data);
    };
    if (req.headers.authorization !== 'Bearer ' + token) return end(401);
    const path = req.url.slice(1);
    const inbound = path.startsWith(responsePath) ? responsePath : paths.inbound;
    const items = inbound === responsePath ? responses : sources;
    if (req.method === 'GET' && path === inbound)
      return end(
        200,
        JSON.stringify(
          [...items].map(([key, b]) => ({
            key,
            size: b.length,
            revision: digest(b),
            modifiedAt,
          })),
        ),
      );
    if (req.method === 'GET' && path.startsWith(inbound)) {
      const bytes = items.get(path.slice(inbound.length));
      if (!bytes || req.headers['if-match'] !== '"' + digest(bytes) + '"') return end(412);
      return end(200, bytes);
    }
    if (!path.startsWith(paths.outbound) && !path.startsWith(paths.remit)) return end(404);
    if (req.method === 'GET') return end(sent.has(path) ? 200 : 404, sent.get(path));
    if (req.method !== 'PUT' || req.headers['if-none-match'] !== '*' || sent.has(path))
      return end(412);
    const chunks = [];
    for await (const part of req) chunks.push(part);
    sent.set(path, Buffer.concat(chunks));
    if (!lost && path.startsWith(paths.remit)) {
      const { documentId } = JSON.parse(sent.get(path));
      responses.set(
        documentId + '.json',
        Buffer.from(JSON.stringify({ documentId, response: '999_ACCEPTED' })),
      );
      lost = true;
      return res.destroy();
    }
    end(201);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const lab = { port: server.address().port, token, paths };
  const store = createLocalClaims(url);
  let worker;
  try {
    worker = await localRuns(url, root, lab);
    const get = async () => (await store.list(undefined, id))[0];
    const claim = async () => (await get()).claims.find((c) => c.scenario === 'professional');
    const move = async (action, options = {}) => {
      const c = await claim();
      await store.command({ id: c.id, version: c.version, action, ...options });
    };
    await store.command({ action: 'start', id, trigger: 'INITIATION' });
    await worker.tick();
    await worker.tick();
    const run = await get();
    assert.equal(run.claims.length, 14);
    assert.ok(assess(run).every((x) => x.status === 'Passed'));
    for (const bytes of sources.values()) {
      assert.deepEqual(
        await readFile(join(root, 'rehearsal', 'archive', digest(bytes) + '.bin')),
        bytes,
      );
    }
    for (const c of run.claims)
      for (const d of c.documents) assert.ok(sent.has(paths.outbound + d.id + '.json'));
    await move('approve');
    await move('reserve');
    await move('initiate');
    await worker.close();
    worker = await localRuns(url, root, lab);
    await worker.tick();
    const c = await claim();
    const documentId = c.documents.find((d) => d.kind === '835').id;
    const remit = JSON.parse(sent.get(paths.remit + documentId + '.json'));
    assert.equal(remit.documentId, documentId);
    assert.equal(remit.trace, c.id);
    assert.equal(remit.amount, 12500);
    assert.ok(lost);
    const archive = await LocalFolderExchangeAdapter.create(join(root, 'responses'));
    const api = new SyntheticApiExchange(
      { ...paths, inbound: responsePath },
      lab.port,
      token,
      archive,
    );
    const receipts = createReceiptStore(url);
    try {
      const poller = new InboundReceiptPoller(api, receipts);
      await poller.poll(Date.now());
      await poller.poll(Date.now());
      assert.equal(responses.size, 1);
      const hash = digest(responses.get(documentId + '.json'));
      const ack = JSON.parse(await archive.readVerifiedArchive(hash));
      assert.deepEqual(ack, { documentId, response: '999_ACCEPTED' });
      await move('acknowledge', ack);
    } finally {
      await receipts.close();
    }
    await assert.rejects(move('reconcile'));
    await move('settle', { confirmedCents: 12500, bankReference: randomUUID() });
    await move('reconcile');
    await worker.tick();
    assert.equal((await claim()).payment, 'RECONCILED');
    assert.equal([...sent.keys()].filter((k) => k.startsWith(paths.remit)).length, 1);
    console.log(
      'Synthetic API: 14 scenarios, verified archives, restart, lost PUT response, one 835, acknowledgment and reconciliation passed.',
    );
  } finally {
    server.close();
    server.closeAllConnections();
    await Promise.all([worker?.close(), store.close()]);
  }
});
