import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createLocalClaims, paymentRuntime } from '@rez-claims/db';
import { OpsCommand, localFundingExample } from '@rez-claims/contracts';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

import { chromium } from 'playwright';
import { preview } from 'vite';
import { operatorLab } from './operator-lab.mjs';
import { checkPhonePanel } from './phone-layout.mjs';

async function releaseInFinance(store, original) {
  const api = await operatorLab(store);
  let browser, web;
  try {
    const user = await api.issue('finance');
    browser = await chromium.launch();
    web = await preview({
      configFile: false,
      root: 'apps/web',
      build: { outDir: process.env.CLAIMS_TEST_DIST ?? 'dist' },
      preview: {
        host: '127.0.0.1',
        port: 0,
        proxy: {
          '/api/': {
            target: new URL(api.endpoint).origin,
            headers: { authorization: 'Bearer ' + user.jwt },
          },
        },
      },
    });
    const page = await browser.newPage({ hasTouch: true });
    page.setDefaultTimeout(8000);
    await page.goto(
      'http://127.0.0.1:' + web.httpServer.address().port + '/operations?tab=Payments&view=Finance',
    );
    const panel = page.getByRole('region', { name: 'Finance runs' });
    try {
      await panel.getByText(original.destination, { exact: false }).first().waitFor();
      await panel.getByRole('button', { name: 'Review release' }).click();
      await checkPhonePanel(page, panel);
      if (process.env.PLAN_SHOTS)
        for (const width of [1440, 390]) {
          await page.setViewportSize({ width, height: 950 });
          await panel.screenshot({ path: process.env.PLAN_SHOTS + 'enrolled' + width + '.png' });
        }
      await panel.getByRole('button', { name: 'Authorize release' }).click();
      await panel.getByText(/Release authorized/).waitFor();
    } catch (e) {
      console.log((await page.locator('body').innerText()).slice(0, 1100));
      throw e;
    }
  } finally {
    await browser?.close();
    await web?.close();
    api.close();
  }
}

const env = {
  CLAIMS_PAYMENT_REGISTRY: 'sandbox',
  CLAIMS_MANAGED_TEST: 'on',
  CLAIMS_ENV: 'local',
  CLAIMS_DATA_MODE: 'synthetic',
};
const scope = { organization: 'SYN-TEST', group: 'SYN-GROUP' };
const person = (role) => ({
  role,
  employeeId: randomUUID(),
  workspaceKey: randomUUID(),
  expiresAt: Date.now() + 180000,
});
const admin = person('admin'),
  finance = person('finance'),
  reviewer = person('reviewer');
const expected = {
  professional: 12500,
  facility: 40000,
  'multi-line': 15000,
  'multi-unit': 25000,
  modifier: 15000,
};

for (const trigger of ['INITIATION', 'SETTLEMENT'])
  await browserSandbox((lab) =>
    stage(
      lab,
      1,
      async ({ ids: [batch], worker }) => {
        const open = () =>
          paymentRuntime(env, lab.url, scope, () => ({ ...scope, accounts: [batch] }));
        let registry = await open(),
          store = createLocalClaims(lab.url, undefined, false, registry);
        const close = async () => {
          await store.close();
          await registry.close();
        };
        const read = async () => (await store.list(undefined, batch))[0];
        const claim = async (id) => (await read()).claims.find((c) => c.id === id);
        const board = () => registry.access(finance, async () => true);
        async function setup(index, actions = ['connect', 'test', 'verify', 'select']) {
          for (const action of actions) {
            const row = (await board())[index];
            assert.equal(row.fixtureRuns, true);
            await registry.access(action === 'verify' ? finance : admin, async () => true, {
              action,
              account: batch,
              connection: row.id,
              profileRevision: row.profileRevision,
              revision: row.revision,
              confirmed: true,
              ...(action === 'verify' && {
                fundingVerified: true,
                payeeVerified: true,
                payoutVerified: true,
              }),
            });
          }
          return (await board())[index];
        }
        try {
          const first = trigger === 'INITIATION' ? 0 : 1;
          const original = await setup(first);
          for (const c of (await read()).claims.filter((c) => c.claim === 'REVIEW'))
            await store.command(
              { action: 'approve', id: c.id, version: c.version },
              'reviewer',
              reviewer,
            );
          const items = (await read()).claims
            .filter((c) => c.claim === 'APPROVED')
            .map((c) => ({
              id: c.id,
              version: c.version,
              amount: expected[c.scenario],
              approvalRevision: c.events.find((e) => e.action === 'APPROVE').revision,
              payee: localFundingExample.payee,
              destination: original.destination,
            }));
          assert.equal(items.length, 5);
          const select = OpsCommand.parse({
            action: 'select_payments',
            batch,
            total: 107500,
            confirmed: true,
            items,
            employer: localFundingExample.employer,
            payer: localFundingExample.employer,
            currency: 'USD',
            limitCents: localFundingExample.runLimitCents,
            connector: original.id,
            routeRevision: original.revision,
          });
          await assert.rejects(
            store.operate({ ...select, routeRevision: original.revision - 1 }, finance),
            /BANK_MISMATCH/,
          );
          await assert.rejects(
            store.operate({ ...select, connector: 'local' }, finance),
            /BANK_MISMATCH/,
          );
          await assert.rejects(
            store.operate(
              { ...select, items: items.map((i) => ({ ...i, destination: 'wrong' })) },
              finance,
            ),
            /FINANCE_REVIEW_CHANGED/,
          );
          assert.equal((await read()).ledger.balances.reserved, 0);
          await store.operate(select, finance);
          const held = await read();
          assert.equal(held.ledger.balances.available, 392500);
          const group = held.reservationGroups[0];
          const release = OpsCommand.parse({
            action: 'release_payments',
            batch,
            total: 107500,
            confirmed: true,
            trace: group.trace,
          });
          const next = await setup(1 - first);
          await close();
          registry = await open();
          store = createLocalClaims(lab.url, undefined, false, registry);
          assert.equal((await board()).find((r) => r.current).id, next.id);
          if (trigger === 'INITIATION') await releaseInFinance(store, original);
          else await store.operate(release, finance);
          await assert.rejects(store.operate(release, finance), /INVALID_GROUP_TRACE/);
          const receipts = async () =>
            (await lab.db.query('SELECT * FROM sandbox_bank_receipts WHERE account=$1', [batch]))
              .rows;
          assert.equal((await receipts()).length, 0);
          for (const { id, version } of items) {
            await store.command(
              { action: 'initiate', id, version: version + 1 },
              'finance',
              finance,
            );
          }
          const records = await receipts();
          assert.equal(records.length, 5);
          assert.equal(new Set(records.map((r) => r.reference)).size, 5);
          assert.ok(records.every((r) => r.connection === original.id));
          await worker.tick();
          for (const { claim_id: id, reference, amount } of records) {
            const c = await claim(id);
            assert.equal(amount, expected[c.scenario]);
            assert.equal(
              c.documents.some((d) => d.kind === '835'),
              trigger === 'INITIATION',
            );
            const settle = {
              action: 'settle',
              id,
              version: c.version,
              confirmedCents: amount,
              bankReference: reference,
            };
            await assert.rejects(
              store.command({ ...settle, bankReference: randomUUID() }, 'finance', finance),
            );
            await store.command(settle, 'finance', finance);
          }
          await worker.tick();
          await worker.tick();
          for (const { claim_id: id, amount } of records) {
            const c = await claim(id);
            const docs = c.documents.filter((d) => d.kind === '835');
            assert.equal(docs.length, 1);
            assert.ok(docs[0].sent && docs[0].sha256);
            assert.equal(docs[0].summary.amount, amount);
            await assert.rejects(
              store.command({ action: 'reconcile', id, version: c.version }, 'finance', finance),
            );
            await store.command(
              {
                action: 'acknowledge',
                id,
                version: c.version,
                documentId: docs[0].id,
                response: '999_ACCEPTED',
              },
              'admin',
              admin,
            );
            await store.command(
              { action: 'reconcile', id, version: (await claim(id)).version },
              'finance',
              finance,
            );
          }
          const final = await read();
          assert.equal(final.claims.filter((c) => c.payment === 'RECONCILED').length, 5);
          const b = final.ledger.balances;
          assert.deepEqual(
            [b.funded, b.available, b.reserved, b.inFlight, b.netPaid],
            [500000, 392500, 0, 0, 107500],
          );
          assert.equal((await receipts()).length, 5);
          console.log(
            trigger,
            'five payments pinned across restart and switch, 835 and settlement verified',
          );
        } finally {
          await close();
        }
      },
      trigger,
    ),
  );
