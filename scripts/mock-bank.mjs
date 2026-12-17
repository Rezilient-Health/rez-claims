import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { SyntheticBank } from '@rez-claims/integrations';

export async function mockBank() {
  const token = randomBytes(32).toString('hex');
  const prefix = '/rez-claims-demo/bank/';
  const records = new Map();
  let availableCents = 500000,
    submissions = 0;
  const server = createServer(async (req, res) => {
    const end = (code, data) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (req.headers.authorization !== 'Bearer ' + token) return end(401);
    if (req.method === 'GET' && req.url === prefix + 'funding/')
      return end(200, { currency: 'USD', availableCents });
    if (req.method === 'GET' && req.url.startsWith(prefix + 'status/')) {
      const record = records.get(req.url.slice((prefix + 'status/').length));
      return end(record ? 200 : 404, record);
    }
    if (req.method !== 'POST' || req.url !== prefix + 'payout/') return end(404);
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
    client: new SyntheticBank(server.address().port, token),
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
