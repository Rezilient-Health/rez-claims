// Run separately from the role simulator, behind an approved TLS terminator.
// No database, Stripe credentials, session, request logging or upstream proxy.
import { createServer } from 'node:http';

export function returnServer(env) {
  const origin = env.STRIPE_TEST_ORIGIN ?? '';
  if (
    env.CLAIMS_DIRECT_TEST !== 'on' ||
    env.CLAIMS_ENV !== 'local' ||
    env.CLAIMS_DATA_MODE !== 'synthetic' ||
    env.CLAIMS_MANAGED_TEST ||
    env.CLAIMS_STRIPE_REHEARSAL ||
    !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/.test(origin) ||
    origin.endsWith('.localhost')
  ) throw Error('Configure a dedicated HTTPS sandbox return origin.');
  const host = new URL(origin).host;
  const destinations = new Map([
    ['/sandbox/return', 'return'],
    ['/sandbox/refresh', 'refresh'],
    ['/sandbox/payment', 'payment'],
  ]);
  return createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    const route = destinations.get(req.url.split('?')[0]);
    if (
      req.method !== 'GET' ||
      req.headers.host !== host ||
      req.headers['x-forwarded-proto'] !== 'https' ||
      !route
    ) {
      res.writeHead(404).end();
      return;
    }
    // Never forward incoming parameters or treat a redirect as proof of readiness.
    res.writeHead(303, {
      Location: 'http://127.0.0.1:4311/operations?tab=Settings&section=payments&view=Finance&test=seller&connect=' + route,
    }).end();
  });
}

if (import.meta.main) returnServer(process.env).listen(44319, '127.0.0.1');
