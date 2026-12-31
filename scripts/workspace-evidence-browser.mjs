import { responseDecision } from '@rez-claims/domain/review-readiness';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { createReceiptStore } from '@rez-claims/db';
import { createApiServer } from '@rez-claims/api';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

await browserSandbox((lab) =>
  stage(lab, 1, async ({ store, ids: [batch], rows: [claim] }) => {
    const intake = createReceiptStore(lab.url);
    const api = createApiServer(undefined, intake, store);
    const browser = await chromium.launch();
    let web;
    try {
      await store.command({ action: 'approve', id: claim.id, version: claim.version }, 'reviewer');
      const [run] = await store.list(undefined,batch);
      for(const c of run.claims){
        const result = responseDecision(run,c.id);
        assert.ok(result.owner && result.next);
        assert.equal(result.sendAllowed,false);
        assert.equal(result.paymentAllowed,false);
        if(c.claim==='REJECTED') assert.equal(result.status,'No 835 due',c.scenario);
        if(c.claim==='HELD') assert.equal(result.status,'835 on hold',c.scenario);
        if(c.scenario==='unlisted') assert.equal(result.owner,'Pricing');
        if(c.scenario==='zero-pay') assert.equal(result.owner,'Benefits & Claims');
        if(c.scenario==='ineligible') assert.equal(result.owner,'Benefits');
      }
      for(const [error,team] of [['submissionIssue','Operations'],['bankIssue','Finance'],['approvalAuditIssue','Finance'],['responseIssue','Integration']]){
        const copy = structuredClone(run);
        copy.claims.find(c=>c.id===claim.id)[error]=true;
        assert.equal(responseDecision(copy,claim.id).owner,team);
      }
      api.listen(0, '127.0.0.1');
      await once(api, 'listening');
      web = await preview({
        configFile: false,
        root: 'apps/web',
        preview: {
          host: '127.0.0.1',
          port: 0,
          strictPort: true,
          proxy: { '/api': 'http://127.0.0.1:' + api.address().port },
        },
      });
      const root = 'http://127.0.0.1:' + web.httpServer.address().port;
      const page = await browser.newPage({
        viewport: { width: 320, height: 760 },
        isMobile: true,
        hasTouch: true,
      });
      page.setDefaultTimeout(8000);
      const signIn = async (role) => {
        const response = await page.request.post(root + '/api/session', {
          headers: { 'x-synthetic-operator': role, 'x-synthetic-run': '1' },
        });
        assert.equal(response.status(), 200);
      };
      const held = async (pattern, role, trigger) => {
        // Let the API finish under the original role, then replace the session
        // without a cross-tab notification before delivering the valid bytes.
        const response = Promise.withResolvers();
        await page.route(
          pattern,
          async (route) => {
            try {
              const file = await route.fetch();
              assert.equal(file.status(), 200);
              assert.match(route.request().headers()['x-claims-workspace'], /^admin:/);
              await signIn(role);
              await route.fulfill({ response: file });
              response.resolve();
            } catch (error) {
              response.reject(error);
              await route.abort();
            }
          },
          { times: 1 },
        );
        await trigger();
        await response.promise;
        await page.getByText(/Access changed. Open the record again/).waitFor();
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          true,
        );
      };
      const failConfirmation = (path) =>
        page.route(
          path,
          async (route) => {
            const file = await route.fetch();
            assert.equal(file.status(), 200);
            await page.route(
              '**/api/session',
              (check) => check.fulfill({ status: 503, json: { error: 'unavailable' } }),
              { times: 1 },
            );
            await route.fulfill({ response: file });
          },
          { times: 1 },
        );
      const button = (name) => page.getByRole('button', { name, exact: true });
      await signIn('admin');
      await page.goto(root + '/operations/intake');
      const open = () => page.getByText(claim.receipt, { exact: true }).tap();
      await held('**/api/intake/' + claim.receipt, 'admin', open);
      await page.locator('.received-file').waitFor({ state: 'detached' });
      assert.equal(await page.getByText(claim.id, { exact: true }).count(), 0);
      await button('Dismiss').tap();
      await failConfirmation('**/api/intake/' + claim.receipt);
      await open();
      await page.getByText(/Could not verify this file/).waitFor();
      assert.equal(await button('File text').count(), 0);
      assert.equal(await page.getByText(claim.id, { exact: true }).count(), 0);
      await button('Retry').tap();
      await page.locator('.received-file').getByText(claim.id, { exact: true }).waitFor();
      await button('File text').tap();
      await page.locator('.received-file pre').waitFor();
      const transition = (type) => page.evaluate((name) => {
        window.dispatchEvent(new PageTransitionEvent(name, { persisted: true }));
      }, type);
      const raw = page.locator('.received-file pre').filter({ hasText: 'envelope' });
      // A native modal renders in the browser top layer. Verify the inspector
      // itself disappears while the employee workspace is being rechecked.
      await button('Analyze 837').tap();
      const inspector = page.getByRole('dialog', { name: 'Received 837' });
      const field = inspector.locator('.x12-detail').getByText(/CLM01 · Claim reference/);
      await field.waitFor();
      await inspector.getByRole('combobox', { name: 'Claim services' }).selectOption('0');
      await inspector.locator('.x12-detail').getByText(/LX01 · Line number/).waitFor();
      await inspector.getByRole('button', { name: 'Return to CLM01' }).tap();
      await field.waitFor();
      const pending = Promise.withResolvers();
      const release = Promise.withResolvers();
      await transition('pagehide');
      assert.equal(await raw.isVisible(), false);
      assert.equal(await field.isVisible(), false);
      await page.route('**/api/session', async (route) => {
        pending.resolve();
        await release.promise;
        await route.continue();
      }, { times: 1 });
      await transition('pageshow');
      await pending.promise;
      assert.equal(await raw.isVisible(), false);
      assert.equal(await field.isVisible(), false);
      release.resolve();
      await field.waitFor();
      await raw.waitFor();
      await transition('pagehide');
      await signIn('admin');
      // Check the first reveal, not just the eventual state after a re-render.
      await page.evaluate(() => {
        const observer = new MutationObserver(() => {
          if (document.body.hasAttribute('data-check-access')) return;
          window.staleReceipt = !!document.querySelector('.received-file pre, dialog.edi-evidence');
          observer.disconnect();
        });
        observer.observe(document.body, { attributeFilter: ['data-check-access'] });
      });
      await transition('pageshow');
      await raw.waitFor({ state: 'detached' });
      await inspector.waitFor({ state: 'detached' });
      assert.equal(await page.evaluate(() => window.staleReceipt), false);
      await page.getByText(claim.receipt, { exact: true }).waitFor();

      for (const width of [320,768,1440]) {
        await page.setViewportSize({width,height:800});
        await page.goto(root + '/runs?batch=' + batch + '&claim=' + claim.id);
        await page.locator('.review-checks summary').tap();
        await button('Claim response and plan').tap();
        const decision = page.getByRole('region',{name:'Claim response evidence'});
        await decision.getByText('835 pending',{exact:true}).waitFor();
        await decision.getByText(/CLM02/).waitFor();
        await decision.scrollIntoViewIfNeeded();
        assert.ok(await decision.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if(process.env.PLAN_SHOTS) await decision.screenshot({path:process.env.PLAN_SHOTS+'decision-'+width+'.png'});
      }
      await page.setViewportSize({width:320,height:760});
      const downloads = [];
      page.on('download', (item) => downloads.push(item.suggestedFilename()));
      await page.goto(root + '/runs?batch=' + batch);
      const showRegister = async () => {
        await button('Run tools').tap();
        await page.locator('.payment-register summary').tap();
      };
      await showRegister();
      const download = () => button('Export full register · cents').tap();
      await held('**/api/payment-register.csv?*', 'finance', download);
      await page.locator('.employee-trigger').getByText('Finance').waitFor();
      assert.deepEqual(downloads, []);
      await button('Dismiss').tap();
      await showRegister();
      await failConfirmation('**/api/payment-register.csv?*');
      await download();
      await page.getByText(/Download interrupted/).waitFor();
      assert.deepEqual(downloads, []);
      await Promise.all([page.waitForEvent('download'), download()]);
      assert.deepEqual(downloads, ['synthetic-payments-' + batch + '.csv']);
      const background = (hidden) => page.evaluate((value) => {
        if (value) Object.defineProperty(document, 'hidden', { configurable: true, value });
        else delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      }, hidden);
      await background(true);
      assert.equal(await button('Export full register · cents').isVisible(), false);
      await signIn('admin');
      await background(false);
      await page.locator('.employee-trigger').getByText('Admin', { exact: true }).waitFor();
      assert.equal(await button('Export full register · cents').count(), 0);
      await showRegister();
      await background(true);
      await page.context().setOffline(true);
      await page.waitForFunction(() => !navigator.onLine);
      await background(false);
      await page.getByText('Offline. Reconnect to verify employee access.').waitFor();
      assert.equal(await page.locator('.payment-register').count(), 0);
      await page.context().setOffline(false);
      await button('Run tools').waitFor();
      await page.goto(root + '/demo/queue');
      await page.locator('main').waitFor();
      await transition('pagehide');
      assert.equal(await page.locator('main').isVisible(), true);
      await transition('pageshow');
      console.log('Restored same-session evidence, cleared replaced or offline views and preserved Demo.');
      console.log(
        'Mobile file and payment handoffs withheld stale bytes and allowed fresh requests.',
      );
    } finally {
      await browser.close();
      await web?.close();
      api.close();
      api.closeAllConnections();
      await intake.close();
    }
  }),
);
