import assert from 'node:assert/strict';
import { preview } from 'vite';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { createLocalClaims, createReceiptStore } from '@rez-claims/db';
import { createApiServer, createPreview } from '@rez-claims/api';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { browserSandbox } from './lab-db.mjs';

// Serve the built web preview with a fresh, local-only API and database.
await browserSandbox(async ({ url, root, db }) => {
  console.log('Temporary Operations database', new URL(url).pathname.slice(1));
  const store = createLocalClaims(url);
  const intake = createReceiptStore(url);
  const worker = await localRuns(url, root);
  const server = createApiServer(createPreview(root), intake, store);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let running = true;
  const loop = (async () => {
    while (running) {
      await worker.tick();
      await delay(250);
    }
  })();
  let web;
  try {
    // Proxy the built app directly. Browser navigation can cancel in-flight requests.
    web = await preview({
      configFile: false,
      root: 'apps/web',
      preview: {
        host: '127.0.0.1',
        port: 0,
        strictPort: true,
        proxy: { '/api': 'http://127.0.0.1:' + server.address().port },
      },
    });
    process.env.CLAIMS_DRILL_PORT = String(web.httpServer.address().port);
    if (process.argv.includes('--employees-only')) {
      await import('./employee-browser.mjs');
      await import('./signed-employee-browser.mjs');
      await import('./employee-audit.mjs');
      return;
    }
    async function checkReports() {
      await import('./report-browser.mjs');
      const history = await store.audit({search:'report_export'});
      const event = history.rows.find(r=>r.report_receipt?.recipient === 'SYN-CARRIER-A');
      assert.equal(event?.action,'PREPARE_REPORT_CSV');
      assert.equal(event.report_receipt.purpose,'Claim reconciliation');
      assert.match(event.report_receipt.digest,/^[a-f0-9]{64}$/);
      assert.ok(!JSON.stringify(event.report_receipt).includes('SYN-MEMBER'));
      await assert.rejects(db.query("UPDATE audit_events SET actor='observer' WHERE id=$1",[event.id]));
      await assert.rejects(db.query("DELETE FROM audit_events WHERE id=$1",[event.id]));
      assert.equal((await db.query('SELECT actor FROM audit_events WHERE id=$1',[event.id])).rows[0].actor,event.actor);
    }
    if (process.argv.includes('--reports-only')) {
      await checkReports();
      return;
    }
    if (process.argv.includes('--recovery-only')) {
      await import('./recovery-status-browser.mjs');
      return;
    }
    if (!process.argv.includes('--replay-only')) {
      const { verifyPriorClaims } = await import('./prior-browser.mjs');
      if (process.argv.includes('--prior-only')) {
        await verifyPriorClaims(store, db);
        return;
      }
      await import('./operations-browser.mjs');
      if (process.argv.includes('--provider-audit')) return;
      await checkReports();
      await verifyPriorClaims(store, db);
    }
    const { verifyReplays } = await import('./replay-browser.mjs');
    await verifyReplays(store, db, worker, async () => {
      running = false;
      await loop;
    });
  } finally {
    running = false;
    await web?.close();
    server.close();
    server.closeAllConnections();
    try {
      await loop;
    } finally {
      await Promise.all([worker.close(), store.close(), intake.close()]);
    }
  }
});
