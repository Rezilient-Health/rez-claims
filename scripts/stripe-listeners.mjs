// Readiness probe only. No Stripe creates or changes, no event persistence.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createHmac, randomUUID } from 'node:crypto';
import { merchantSecret } from './stripe-ssm.mjs';
import { connectGateway } from '@rez-claims/integrations';

const children = [];
// The npm CLI wrapper launches a native executable. Stop both in our own process group.
function stop() {
  for (const child of children.splice(0)) {
    if (!child.pid) continue;
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch (e) {
      if (e.code !== 'ESRCH') throw e;
    }
  }
}
process.on('exit', stop);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    stop();
    process.exit(1);
  });
const routes = { snapshot: '/webhook', thin: '/webhook/thin' };
function listen(format, base, key) {
  const url = base + routes[format];
  const args = [
    'listen',
    '--skip-update',
    '--events-from',
    'all',
    '--forward-to',
    url,
    ...(format === 'snapshot' ? ['--all-snapshot', '--forward-connect-to', url] : ['--all-thin']),
  ];
  const child = spawn('stripe', args, {
    detached: true,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, STRIPE_API_KEY: key },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(format + ' listener timed out')), 25000);
    let tail = '';
    function check(chunk) {
      // CLI output contains credentials and account details. Never echo raw lines.
      tail = (tail + chunk.toString()).slice(-4096);
      const secret = tail.match(/whsec_[a-zA-Z0-9_]+(?=\s|\()/)?.[0];
      if (secret) {
        clearTimeout(timer);
        resolve(secret);
      }
    }
    child.stdout.on('data', check);
    child.stderr.on('data', check);
    const fail = () => {
      clearTimeout(timer);
      reject(Error(format + ' listener unavailable'));
    };
    child.once('error', fail);
    child.once('exit', fail);
  });
}

async function check() {
  if (process.platform === 'win32') throw Error('Requires POSIX process groups');
  const key = merchantSecret();
  let gateway;
  const server = createServer(async (request, response) => {
    const format =
      request.url === routes.thin ? 'thin' : request.url === routes.snapshot ? 'snapshot' : null;
    try {
      if (!gateway || !format || request.method !== 'POST') throw Error();
      const chunks = [];
      let n = 0;
      for await (const chunk of request) {
        if ((n += chunk.length) > 512000) throw Error();
        chunks.push(chunk);
      }
      gateway.verify(Buffer.concat(chunks), request.headers['stripe-signature'], format);
      response.writeHead(200).end();
    } catch {
      response.writeHead(400).end();
    }
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const [snapshot, thin] = await Promise.all([
      listen('snapshot', base, key),
      listen('thin', base, key),
    ]);
    gateway = connectGateway({
      key,
      thin,
      snapshot,
      origin: 'https://sandbox.example.org',
      country: 'US',
      email: 'fixture@rezilienthealth.com',
      website: 'https://example.org',
      seller: randomUUID(),
      fee: 0,
    });
    for (const format of Object.keys(routes)) {
      const isThin = format === 'thin';
      const body = JSON.stringify({
        object: isThin ? 'v2.core.event' : 'event',
        id: 'evt_fixture',
        livemode: false,
        type: isThin ? 'v2.core.account.updated' : 'payment_intent.succeeded',
        related_object: { id: 'acct_fixture', type: 'v2.core.account' },
        account: 'acct_fixture',
        data: { object: { object: 'payment_intent', id: 'pi_fixture' } },
      });
      const t = Math.floor(Date.now() / 1000);
      const sig = createHmac('sha256', isThin ? thin : snapshot)
        .update(t + '.' + body)
        .digest('hex');
      for (const destination of Object.keys(routes)) {
        const response = await fetch(base + routes[destination], {
          method: 'POST',
          body,
          headers: { 'stripe-signature': 't=' + t + ',v1=' + sig },
        });
        if (response.status !== (format === destination ? 200 : 400)) throw Error();
      }
      if (children.some((child) => child.exitCode !== null || child.signalCode)) throw Error();
      console.log(
        format +
          ' listener connected. Locally signed fixture accepted only on ' +
          routes[format] +
          '.',
      );
    }
  } finally {
    stop();
    server.close();
    server.closeAllConnections();
  }
}
check().catch(() => {
  console.error('Listener check failed. Check test-sso, Stripe CLI and sandbox access.');
  process.exitCode = 1;
});
