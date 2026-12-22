import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { backupDemo, rehearseDemo } from './demo-recovery.mjs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPreview, createApiServer } from '@rez-claims/api';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { checkPhonePanel } from './phone-layout.mjs';

const dir = await mkdtemp(join(tmpdir(), 'claims-handoff-'));
let demo = createPreview(dir);
const server = createApiServer({
  list: () => demo.list(),
  update: (command) => demo.update(command),
});
let web;
let browser;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  web = await preview({
    configFile: false,
    root: 'apps/web',
    preview: {
      host: '127.0.0.1',
      port: 0,
      proxy: { '/api': 'http://127.0.0.1:' + server.address().port },
    },
  });
  const url = 'http://127.0.0.1:' + web.httpServer.address().port + '/demo/flow?claim=WM-10479';
  browser = await chromium.launch();
  const first = await browser.newPage();
  const second = await browser.newPage({ viewport: { width: 390, height: 800 } });
  const errors = [];
  for (const page of [first, second]) {
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
  }
  let loseReply = false;
  let failRead = false;
  const posts = [];
  await second.route('**/api/preview', async (route) => {
    const req = route.request();
    if (req.method() === 'POST') {
      const response = await route.fetch();
      posts.push([req.postDataJSON().action, response.status()]);
      if (loseReply) return route.abort('failed');
      return route.fulfill({ response });
    }
    if (failRead) return route.fulfill({ status: 503, json: { error: 'offline' } });
    await route.continue();
  });
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const request = 'Request updated provider roster';
  const accept = 'Confirm provider match';
  const reject = 'Reject provider match';
  const read = () => demo.list().find((c) => c.id === 'WM-10479');
  await first.goto(url);
  await button(first, request).click();
  await button(first, accept).waitFor();
  await second.goto(url);
  await button(second, 'Claim actions').click();
  await button(second, accept).waitFor();
  for(const page of [first,second]){
    const panel=page.getByRole('region',{name:'Exception resolution'});
    assert.equal(await panel.getByText(/DEMO-CLINICIAN-/).count(),2);
    if (process.env.PROVIDER_SHOTS) {
      const side = page.locator('.workflow-panel:visible').filter({has:panel}).last();
      await side.screenshot({path:process.env.PROVIDER_SHOTS+'sidebar-'+page.viewportSize().width+'.png'});
    }
  }
  await button(first, reject).click();
  await button(first, request).waitFor();
  const rejected = read();
  assert.equal(rejected.history.at(-1).action, reject);
  failRead = true;
  await button(second, accept).click();
  await second.getByText('Claim status unavailable', { exact: true }).waitFor();
  for (const action of [accept, reject]) assert.ok(await button(second, action).isDisabled());
  await checkPhonePanel(second, second.locator('.command-alert'));
  assert.deepEqual(read(), rejected);
  assert.deepEqual(posts, [[accept, 409]]);
  failRead = false;
  await button(second, 'Refresh claim').click();
  await second.getByText(/Last recorded action · Reject provider match/).waitFor();
  await button(second, request).waitFor();
  assert.equal(await button(second, accept).count(), 0);
  // The server stores the new request, but its HTTP response does not reach the reviewer.
  loseReply = true;
  await button(second, request).click();
  await second.getByText(/Last recorded action · Request updated provider roster/).waitFor();
  await button(second, accept).waitFor();
  assert.equal(read().stage, 'held');
  const journal = () => readFile(join(dir, 'review-history.json'));
  const before = await journal();
  const digest = await backupDemo(
    createHash('sha256').update(before).digest('hex'),
    dir,
    journal,
    demo.list,
  );
  await rehearseDemo(digest, dir, async (restored, copyDir) => {
    demo = restored;
    loseReply = false;
    await button(second, accept).click();
    await second.getByRole('dialog', { name: 'Claim actions' }).waitFor({ state: 'detached' });
    await button(second, 'Claim actions').click();
    await button(second, 'Price claim').waitFor();
    assert.deepEqual(posts, [
      [accept, 409],
      [request, 200],
      [accept, 200],
    ]);
    assert.equal(read().stage, 'pricing');
    assert.deepEqual(
      read()
        .history.slice(-4)
        .map((e) => e.action),
      [request, reject, request, accept],
    );
    assert.deepEqual(createPreview(copyDir).list(), demo.list());
  });
  assert.deepEqual(await journal(), before);
  assert.deepEqual(errors, []);
  console.log(
    'Two reviewers, conflicting decisions, failed refresh, lost response, isolated recovery and exactly one confirmed match passed.',
  );
} finally {
  await browser?.close();
  await web?.close();
  server.close();
  server.closeAllConnections();
  await rm(dir, { recursive: true, force: true });
}
