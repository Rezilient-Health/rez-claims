import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { SyntheticBank } from './SyntheticBank.js';

export async function mockBank() {
  return createBank();
}

// A status check starts from a pre-existing instruction. The receiver enforces
// read-only access even if the client accidentally calls a different operation.
export async function bankRouteLab(flow, path) {
  if (!['status', 'payout', 'funding'].includes(flow) ||
      typeof path !== 'string' || path.length > 140 ||
      !/^rez-claims-demo\/(?:[a-z0-9_-]+\/){1,8}$/.test(path))
    throw Error('INVALID_TEST_BANK_PATH');
  const root = 'rez-claims-demo/' + randomUUID() + '/';
  const paths = { funding: root + 'funding/', payout: root + 'payout/', status: root + 'status/', [flow]: path };
  return createBank(flow, paths);
}

async function createBank(flow = undefined, paths = undefined) {
  const token = randomBytes(32).toString('hex');
  const url = (name) => paths ? '/' + paths[name] : '/rez-claims-demo/bank/' + name + '/';
  const requests = [];
  const existing = flow === 'status' ? { clientReference: randomUUID(), amountCents: 100 } : null;
  const records = new Map();
  let availableCents = 500000,
    submissions = 0;
  if (existing) {
    records.set(existing.clientReference, {
      ...existing, bankReference: randomUUID(), currency: 'USD', state: 'ACCEPTED',
    });
    availableCents -= existing.amountCents;
  }
  const server = createServer(async (req, res) => {
    const end = (code, data) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    if (req.headers.authorization !== 'Bearer ' + token) return end(401);
    if (flow) {
      requests.push([req.method, req.url]);
      if (flow !== 'payout' && (req.method !== 'GET' ||
          (flow === 'status' ? !req.url.startsWith(url('status')) : req.url !== url('funding'))))
        return end(403);
    }
    if (req.method === 'GET' && req.url === url('funding'))
      return end(200, { currency: 'USD', availableCents });
    if (req.method === 'GET' && req.url.startsWith(url('status'))) {
      const clientReference = req.url.slice((url('status')).length);
      const record = records.get(clientReference);
      return record ? end(200, record) : end(404, { state: 'NOT_FOUND', clientReference });
    }
    if (req.method !== 'POST' || req.url !== url('payout')) return end(404);
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const { clientReference, amountCents } = JSON.parse(Buffer.concat(chunks));
      if (
        !clientReference ||
        clientReference !== req.headers['idempotency-key'] ||
        !Number.isSafeInteger(amountCents) ||
        amountCents <= 0
      )
        return end(400);
      submissions++;
      const prior = records.get(clientReference);
      if (prior) return prior.amountCents === amountCents ? end(200, prior) : end(409);
      const state = amountCents > availableCents ? 'REJECTED' : 'ACCEPTED';
      const record = {
        clientReference,
        amountCents,
        state,
        currency: 'USD',
        bankReference: randomUUID(),
      };
      records.set(clientReference, record);
      if (state === 'REJECTED') return end(200, record);
      availableCents -= amountCents;
      // Lose confirmation after the simulated bank has accepted the instruction.
      res.destroy();
    } catch {
      end(400);
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    client: new SyntheticBank(server.address().port, token, fetch, paths),
    requests, existing,
    submissions: () => submissions,
    settle(key) {
      const record = records.get(key);
      if (record?.state !== 'ACCEPTED') throw Error('NOT_ACCEPTED');
      record.state = 'SETTLED';
    },
    returnFunds(key) {
      const record = records.get(key);
      if (record?.state !== 'SETTLED') throw Error('NOT_SETTLED');
      record.state = 'RETURNED';
      record.returnReference = randomUUID();
      availableCents += record.amountCents;
    },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
