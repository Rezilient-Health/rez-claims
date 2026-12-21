import assert from 'node:assert/strict';
import { once } from 'node:events';
import { presentationActions } from './presentation-actions.mjs';
import { confirmEvidence } from './investigation-steps.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPreview, createApiServer } from '@rez-claims/api';
import { chromium } from 'playwright';
import { preview } from 'vite';

async function walkthrough(assisted) {
  const dir = await mkdtemp(join(tmpdir(), 'claims-parity-'));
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
    const url = 'http://127.0.0.1:' + web.httpServer.address().port + '/demo/flow?claim=WM-10481';
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      const path = new URL(r.url()).pathname;
      if (path.startsWith('/api/') && path != '/api/preview') errors.push(path);
    });
    const button = (name, root = page) => root.getByRole('button', { name, exact: true });
    const toggle = page.getByRole('switch', { name: 'Show AI investigation guidance' });
    await page.goto(url);
    if (!assisted) await toggle.click();
    const balances = page.locator('.bank-balances');
    for (const action of presentationActions) {
      if (assisted && ['Escalate review', 'Resolve hold'].includes(action)) {
        const refer = action === 'Escalate review';
        const before = structuredClone(demo.list());
        await button(refer ? 'Escalate with AI' : 'Investigate with AI').click();
        const dialog = page.getByRole('dialog', { name: 'AI investigation' });
        await confirmEvidence(dialog);
        await button('Approve suggestion', dialog).click();
        const next = button(refer ? 'Send demo escalation' : action, dialog);
        await next.waitFor();
        assert.deepEqual(demo.list(), before);
        await next.click();
        await dialog.waitFor({ state: 'detached' });
      } else {
        if (!assisted) {
          await button('Review manually').or(button(action)).first().waitFor();
          if (await button('Review manually').isVisible()) await button('Review manually').click();
        }
        await button(action).click();
      }
    }
    await button('Simulate bank return').waitFor();
    await balances.getByText('$1,060.00').waitFor();
    await button('Simulate bank return').click();
    await button('Record return review').click();
    await button('Resolve bank return').waitFor();
    demo = createPreview(dir);
    await page.reload();
    await button('Resolve bank return').click();
    await page.getByText('Resolved · Unpaid').waitFor();
    await balances.getByText('$5,000.00').waitFor();
    assert.equal(await balances.getByText('$0.00').count(), 2);
    const claim = demo.list().find((c) => c.id === 'WM-10481');
    const actions = claim.history.map((h) => h.action);
    assert.equal(claim.stage, 'returnResolved');
    assert.equal(
      Boolean(claim.history.find((h) => h.action === 'Escalate review')?.assisted),
      assisted,
    );
    for (const name of ['Record initiation', 'Send remittance', 'Resolve bank return'])
      assert.equal(actions.filter((a) => a === name).length, 1);
    const final = { actions, balances: await balances.innerText(), lines: claim.pricedLines };
    page.once('dialog', (d) => d.accept());
    await button('Restart demo').click();
    await button('Archive file').waitFor();
    const restarted = createPreview(dir)
      .list()
      .find((c) => c.id === claim.id);
    assert.equal(restarted.run, claim.run + 1);
    assert.deepEqual(restarted.history.slice(0, actions.length), claim.history);
    assert.deepEqual(errors, []);
    return final;
  } finally {
    await browser?.close();
    await web?.close();
    server.close();
    server.closeAllConnections();
    await rm(dir, { recursive: true, force: true });
  }
}
assert.deepEqual(await walkthrough(false), await walkthrough(true));
