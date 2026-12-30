import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createApiServer, employeeGateway } from '@rez-claims/api';

// Use synthetic HTTPS hosts in Chromium. Only the ephemeral loopback API receives requests.
const origin = 'https://employee.invalid';
const events = [];
const grant = {
  employeeId: randomUUID(),
  grantId: randomUUID(),
  sub: 'user',
  role: 'reviewer',
  organization: 'test',
  group: 'one',
};
let assigned = true;
const gateway = employeeGateway(
  {
    origin,
    valid: () => true,
    async authorize({ state }) {
      return new URL('https://issuer.invalid/authorize?state=' + state);
    },
    async redeem() {
      return { subject: 'user', group: 'reviewers', expires: Date.now() + 60000 };
    },
  },
  {
    organization: 'test',
    group: 'one',
    grants: () => (assigned ? [grant] : []),
    assignments: { reviewers: 'Claims Review' },
    ledger: {
      async record(event) {
        events.push(event);
      },
      async revoked() {
        return false;
      },
      async end() {},
    },
  },
);
const server = createApiServer(
  undefined,
  undefined,
  undefined,
  gateway.access,
  undefined,
  undefined,
  undefined,
  () => ({
    async inbox() {
      return { active: null, choices: [], outstanding: 0, rows: [] };
    },
    async command() {
      throw Error('Read only');
    },
  }),
  undefined,
  undefined,
  gateway,
);
const browser = await chromium.launch();
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  for (const width of [1440, 768, 375]) {
    const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: width < 800 });
    page.setDefaultTimeout(7000);
    await page.route('**/*', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      // Playwright routes only the first request in a browser redirect chain.
      const redirect = (location) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<script>location.replace(' + JSON.stringify(location) + ')</script>',
        });
      if (url.origin === 'https://issuer.invalid')
        return redirect(
          origin + '/api/employee/callback?code=offline&state=' + url.searchParams.get('state'),
        );
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith('/api/')) {
        const res = await fetch(
          'http://127.0.0.1:' + server.address().port + url.pathname + url.search,
          { method: req.method(), headers: await req.allHeaders(), redirect: 'manual' },
        );
        if (res.status === 303) {
          for (const value of res.headers.getSetCookie()) {
            const [name, token] = value.split(';')[0].split('=');
            if (token)
              await page
                .context()
                .addCookies([
                  {
                    name,
                    value: token,
                    url: origin,
                    secure: true,
                    httpOnly: true,
                    sameSite: 'Lax',
                  },
                ]);
            else await page.context().clearCookies({ name });
          }
          return redirect(res.headers.get('location'));
        }
        const headers = Object.fromEntries(res.headers);
        if (res.headers.has('set-cookie'))
          headers['set-cookie'] = res.headers.getSetCookie().join('\n');
        return route.fulfill({ status: res.status, headers, body: await res.text() });
      }
      const asset = /^\/(assets\/[\w.-]+|logoWhite.svg)$/.test(url.pathname);
      return route.fulfill({ path: 'apps/web/dist' + (asset ? url.pathname : '/index.html') });
    });
    const check = async (stage) => {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.CLAIMS_SCREENSHOTS)
        await page.screenshot({
          path: process.env.CLAIMS_SCREENSHOTS + '/identity-' + stage + '-' + width + '.png',
        });
    };
    const button = (name) => page.getByRole('button', { name, exact: true });
    await page.goto(origin);
    const login = button('Sign in with Okta');
    await login.waitFor();
    await check('start');
    if (width < 800) await login.tap();
    else await login.press('Enter');
    await page.getByText('No claims awaiting your review.').waitFor();
    await check('employee');
    await button('Employee session').click();
    assert.equal(await page.getByLabel('Employee role').count(), 0);
    await button('Sign out of Claims').click();
    await page.getByText('Signed out of Claims').waitFor();
    assigned = false;
    await login.click();
    await page.getByText(/Access unavailable/).waitFor();
    await check('denied');
    assigned = true;
    await page.close();
  }
  assert.equal(events.filter((e) => e === 'LOGOUT').length, 3);
  assert.equal(events.filter((e) => e === 'DENIED').length, 3);
  console.log('Employee connector desktop, tablet and phone passed');
} finally {
  await gateway.stop();
  server.close();
  await browser.close();
}
