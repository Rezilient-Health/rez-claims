import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createLocalClaims, paymentRuntime } from '@rez-claims/db';
import { stripeOperations } from '@rez-claims/integrations';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';

const env = {
  CLAIMS_PAYMENT_REGISTRY: 'sandbox',
  CLAIMS_MANAGED_TEST: 'on',
  CLAIMS_ENV: 'local',
  CLAIMS_DATA_MODE: 'synthetic',
  CLAIMS_OPERATIONS_STRIPE: 'test',
};
const scope = { organization: 'SYN-TEST', group: 'SYN-GROUP' };
const staff = (role) => ({
  role,
  employeeId: randomUUID(),
  workspaceKey: randomUUID(),
  expiresAt: Date.now() + 180000,
});

export function wire(grant) {
  const { account, platform, email, testBank, amount } = grant;
  const state = {
    deposits: 0,
    transfers: [],
    payouts: [],
    funds: 0,
    connected: 0,
    interval: 'manual',
    recipientStatus: 'active',
  };
  state.send = async (url, { headers, body }) => {
    const path = new URL(url).pathname.slice(4);
    const connected = headers.get('Stripe-Account');
    if (connected) assert.equal(connected, account);
    let data;
    if (path === 'account') data = { object: 'account', id: platform, percent_ownership: 25.5 };
    else if (path === 'core/accounts/' + account) {
      assert.equal(connected, null);
      assert.equal(new URL(url).searchParams.get('include[0]'), 'configuration.recipient');
      data = {
        object: 'v2.core.account', id: account, livemode: false, closed: false,
        applied_configurations: ['recipient'],
        configuration: { recipient: { applied: true, capabilities: { stripe_balance: { stripe_transfers: { status: state.recipientStatus } } } } },
      };
    }
    else if (path === 'accounts/' + account)
      data = {
        object: 'account',
        id: account,
        email,
        payouts_enabled: true,
        capabilities: { transfers: 'active' },
        settings: { payouts: { schedule: { interval: state.interval } } },
      };
    else if (path.endsWith('/' + testBank))
      data = {
        object: 'bank_account',
        id: testBank,
        status: 'verified',
        currency: 'usd',
        country: 'US',
      };
    else if (path === 'payment_intents') {
      assert.equal(connected, null);
      assert.equal(body.get('payment_method'), 'pm_card_bypassPending');
      const deposit = grant.fundingPolicy ? 1000000 : grant.fundingCents;
      assert.equal(body.get('amount'), String(deposit));
      if (grant.fundingPolicy) assert.equal(headers.get('Idempotency-Key'),'refresh-'+body.get('metadata[funding]'));
      else assert.ok(headers.get('Idempotency-Key').endsWith('-fund'));
      assert.equal(state.deposits++, 0);
      state.funds = deposit;
      data = {
        object: 'payment_intent',
        livemode: false,
        status: 'succeeded',
        currency: 'usd',
        amount: state.funds,
        amount_received: state.funds,
        id: 'pi_Funded1',
        metadata: { funding: body.get('metadata[funding]') },
      };
      if (grant.fundingPolicy) {
        state.lostReceipt = data;
        throw Error('Lost deposit response');
      }
    } else if (path === 'payment_intents/pi_Funded1') {
      assert.equal(body,undefined);
      assert.equal(connected,null);
      data = {...state.lostReceipt,latest_charge:{object:'charge',id:'ch_Funded1',livemode:false,
        payment_intent:'pi_Funded1',status:'succeeded',paid:true,captured:true,amount_captured:1000000,
        amount:1000000,currency:'usd',disputed:!!state.disputed,refunded:false,amount_refunded:state.refund??0,
        balance_transaction:{object:'balance_transaction',id:'txn_Funded1',source:'ch_Funded1',currency:'usd',
          amount:1000000,type:'charge',fee:0,net:1000000,status:state.pending?'pending':'available'}}};
    } else if (path === 'payment_intents/search') {
      assert.equal(body, undefined);
      assert.equal(connected, null);
      assert.ok(new URL(url).searchParams.get('query').includes(state.lostReceipt.metadata.funding));
      data = {object:'search_result',has_more:false,data:state.delay ? [] : [state.lostReceipt]};
    } else if (path === 'balance')
      data = {
        object: 'balance',
        livemode: false,
        available: [{ currency: 'usd', amount: connected ? state.connected : state.funds }],
      };
    else {
      assert.ok(['transfers', 'payouts'].includes(path));
      const rows = state[path];
      if (!body) data = { object: 'list', has_more: false, data: state.hideTransfer && path === 'transfers' ? [] : rows };
      else {
        if (path==='transfers' && state.legacy) {
          state.legacy=false;
          state.originalKey=headers.get('Idempotency-Key');
          return Response.json({error:{code:'insufficient_capabilities_for_transfer'}},{status:400});
        }
        if (path==='transfers' && state.rejectOnce) {
          state.rejectOnce=false;
          state.originalKey=headers.get('Idempotency-Key');
          return Response.json({error:{type:'invalid_request_error',code:'insufficient_capabilities_for_transfer'}},
            {status:400,headers:{'Request-Id':'req_Rejected1234'}});
        }
        if (path==='transfers' && state.originalKey) {
          assert.equal(headers.get('Idempotency-Key'),state.originalKey+'-retry-1');
          assert.equal(body.get('transfer_group'),state.originalKey);
        }
        assert.equal(rows.length, 0);
        assert.equal(body.get('amount'), String(amount));
        assert.ok(headers.has('Idempotency-Key'));
        for (const id of [grant.claim, grant.billingNpi, grant.schedule])
          assert.ok(!body.toString().includes(id));
        const base = { amount, currency: 'usd', livemode: false };
        data =
          path === 'transfers'
            ? {
                ...base,
                object: 'transfer',
                id: 'tr_example1',
                destination: account,
                reversed: false,
                amount_reversed: 0,
                transfer_group: body.get('transfer_group'),
              }
            : {
                ...base,
                object: 'payout',
                id: 'po_example1',
                destination: testBank,
                automatic: false,
                type: 'bank_account',
                method: 'standard',
                status: 'pending',
                metadata: {
                  transfer: body.get('metadata[transfer]'),
                  rehearsal: body.get('metadata[rehearsal]'),
                },
              };
        if (path === 'transfers') {
          assert.ok(state.funds >= amount);
          state.funds -= amount;
          state.connected += amount;
        } else {
          assert.ok(state.connected >= amount);
          state.connected -= amount;
        }
        rows.push(data);
        if (previewOnly && path === 'payouts')
          setTimeout(() => {
            data.status = 'paid';
          }, 2000);
        if (state.lost === path) throw Error('interrupted');
      }
    }
    return Response.json(data);
  };
  return state;
}

const previewOnly = process.env.CLAIMS_OFFLINE_PREVIEW === '1';
if (import.meta.main)
  for (const scenario of previewOnly ? ['professional'] : ['professional', 'facility'])
    await browserSandbox((lab) =>
      stage(lab, 2, async ({ ids: [batch, second], store, worker }) => {
        const snapshot = async () => (await store.list(undefined, batch))[0];
        const current = async () => (await snapshot()).claims.find((c) => c.scenario === scenario);
        const c = await current();
        const { id, version } = c;
        const sandboxOperator = scenario === 'facility' ? randomUUID() : undefined;
        const grant = {
          sandboxOperator,
          ...scope,
          claim: id,
          batch,
          schedule: c.review.schedule,
          amount: c.review.total,
          billingNpi: c.submission.billingNpi,
          payer: 'WakeMed',
          ...(scenario==='facility' && process.env.CLAIMS_PAYOUT_BROWSER==='1'
            ? {fundingPolicy:{initial:1000000,target:1000000,threshold:250000,formula:'restore',maxAgeMs:120000,
                approvals:1,noticeMs:3600000,recipients:['finance'],sandboxLimit:1000000}}
            : {fundingCents:c.review.total+500}),
          authorized: true,
          key: 'sk_test_' + 'x'.repeat(24),
          email: 'fixture@rezilienthealth.com',
          platform: 'acct_Platform1',
          account: 'acct_Recipient1',
          testBank: 'ba_Example1',
        };
        const mock = wire(grant);

        const open = () =>
          paymentRuntime(env, lab.url, scope, () => ({ ...scope, accounts: [batch] }), undefined, {
            read: () => grant,
            open: (cfg, cents) => ({ ...stripeOperations(cfg, cents, mock.send), offline: true }),
          });
        const admin = staff('admin'),
          finance = staff('finance');
        if (sandboxOperator) admin.employeeId = finance.employeeId = sandboxOperator;
        let registry = await open();
        let local = createLocalClaims(lab.url, undefined, false, registry);
        let api = await operatorLab(local, sandboxOperator);
        const close = async () => {
          api.close();
          await local.close();
          await registry.close();
        };
        const active = async () =>
          (await registry.access(finance, async () => true)).find((r) => r.stripe);
        try {
          await api.run('reviewer', { id, version, action: 'approve' });
          for (const action of ['connect', 'test', 'verify', 'select']) {
            const row = await active();
            if (action === 'verify') {
              const request = { action: 'balance', readiness: true, confirmed: true, account: batch,
                connection: row.id, revision: row.revision, profileRevision: row.profileRevision };
              await assert.rejects(registry.access(admin, async () => true, request));
              mock.recipientStatus = 'pending';
              await assert.rejects(registry.access(finance, async () => true, request), /CHECK_TEST_RECIPIENT/);
              assert.equal((await active()).status, 'tested');
              mock.recipientStatus = 'active';
              const [checked] = (await registry.access(finance, async () => true, request)).filter(r => r.stripe);
              assert.equal(checked.stripe.readinessCents, 0);
              assert.equal(checked.status, 'tested');
              assert.equal((await active()).stripe.readinessCents, undefined);
              mock.interval = 'daily';
              const {readiness, ...base} = request;
              await assert.rejects(registry.access(finance, async () => true, {
                ...base, action: 'verify', automatic: true,
              }));
              mock.interval = 'manual';
              assert.equal((await active()).status, 'tested');
              if (process.env.CLAIMS_PAYOUT_BROWSER === '1' && !previewOnly) {
                await browserFlow(api, batch, id, mock, current, worker, scenario, true);
                continue;
              }
            }
            await registry.access(action === 'verify' ? finance : admin, async () => true, {
              account: batch,
              connection: row.id,
              revision: row.revision,
              profileRevision: row.profileRevision,
              action,
              confirmed: true,
              ...(action === 'verify'
                ? { automatic: true }
                : {}),
            });
          }
          assert.equal((await active()).status, 'selected');
          if (grant.fundingPolicy) {
            const row = await active();
            const verify = {action:'balance',confirmed:true,account:batch,connection:row.id,
              revision:row.revision,profileRevision:row.profileRevision};
            const submit = (cmd,actor=finance)=>registry.access(actor,async()=>true,cmd);
            // A one-approval policy only allows the named sandbox operator to
            // confirm their own request. Merely having Finance access is insufficient.
            const colleague = staff('finance');
            const first = (await submit(verify,colleague)).find(x=>x.stripe).stripe.refresh.open;
            assert.equal(first.allowed,false);
            await assert.rejects(submit({...verify,action:'refresh_funds',request:first.id,cents:first.cents},colleague));
            assert.equal((await active()).stripe.refresh.open.allowed,true);
            mock.funds = 300000;
            await submit(verify);
            mock.funds = 0;
            const checks = await Promise.all([submit(verify),submit(verify)]);
            const ids = checks.map(rows=>rows.find(x=>x.stripe).stripe.refresh.open.id);
            assert.equal(ids[0],ids[1]);
            const approve = {...verify,action:'refresh_funds',request:ids[0],cents:1000000};
            await assert.rejects(submit(approve,admin), /ROLE_DENIED/);
            await assert.rejects(submit({...approve,cents:999999}));
            await assert.rejects(submit({...approve,cents:1000001}));
            mock.funds = 300000;
            await assert.rejects(submit(approve));
            await submit(verify);
            assert.equal((await active()).stripe.refresh.open,null);
            mock.funds = 0;
            await submit(verify);
            assert.notEqual((await active()).stripe.refresh.open.id,ids[0]);
            await assert.rejects(submit(approve));
            assert.equal(mock.deposits,0);
          }
          if (process.env.CLAIMS_PAYOUT_BROWSER === '1') {
            await browserFlow(api, batch, id, mock, current, worker, scenario);
            if (grant.fundingPolicy) {
              const entries = await lab.db.query(`
                SELECT d.net,d.refunded,d.disputed,d.cleared,a.action,a.employee_role
                FROM sandbox_deposit_evidence d JOIN audit_events a ON a.id=d.audit
                ORDER BY d.seq`);
              assert.deepEqual(entries.rows.map(r=>r.action),[
                'PAYER_REFRESH_PENDING','PAYER_REFRESH_DISPUTED','PAYER_REFRESH_CLEARED','PAYER_REFRESH_REFUNDED'
              ]);
              assert.ok(entries.rows.every(r=>r.employee_role==='finance' && r.net===1000000));
              assert.equal(entries.rows[0].cleared,false);
              assert.equal(entries.rows[1].disputed,true);
              assert.equal(entries.rows[2].cleared,true);
              assert.equal(entries.rows[3].refunded,mock.refund);
              await assert.rejects(lab.db.query('UPDATE sandbox_deposit_evidence SET refunded=0'));
              await assert.rejects(lab.db.query('DELETE FROM sandbox_deposit_evidence'));
            }
            return;
          }
          // A second run cannot silently spend a platform already dedicated to another payer.
          const other = (await store.list(undefined, second))[0].claims.find(
            (x) => x.scenario === scenario,
          );
          const otherGrant = {
            ...grant,
            claim: other.id,
            batch: second,
            schedule: other.review.schedule,
            billingNpi: other.submission.billingNpi,
            payer: 'Other employer',
          };
          const otherRegistry = await paymentRuntime(
            env,
            lab.url,
            scope,
            () => ({ ...scope, accounts: [second] }),
            undefined,
            {
              read: () => otherGrant,
              open: (cfg, cents) => ({ ...stripeOperations(cfg, cents, mock.send), offline: true }),
            },
          );
          try {
            const otherRow = (await otherRegistry.access(admin, async () => true)).find(
              (r) => r.stripe,
            );
            await assert.rejects(
              otherRegistry.access(admin, async () => true, {
                action: 'connect',
                account: second,
                connection: otherRow.id,
                revision: 0,
                profileRevision: otherRow.profileRevision,
                confirmed: true,
              }),
              /BANK_MISMATCH/,
            );
            assert.equal(
              (await otherRegistry.access(admin, async () => true)).find((r) => r.stripe).status,
              'new',
            );
          } finally {
            await otherRegistry.close();
          }
          const selected = await active();
          const funding = {
            action: 'fund',
            account: batch,
            connection: selected.id,
            profileRevision: selected.profileRevision,
            revision: selected.revision,
            cents: grant.fundingCents,
            confirmed: true,
          };
          const add = (cmd, who = finance) => registry.access(who, async () => true, cmd);
          assert.equal(!!selected.stripe.singleOperator, !!sandboxOperator);
          if (sandboxOperator) {
            assert.equal(selected.independent, false);
            await assert.rejects(api.run('finance', { id, version: version + 1, action: 'reserve' }));
            assert.equal((await current()).payment, 'NONE');
          }
          await assert.rejects(add(funding, admin));
          await assert.rejects(add({ ...funding, account: randomUUID() }));
          await assert.rejects(add({ ...funding, cents: 1 + grant.fundingCents }));
          mock.funds = grant.amount;
          await assert.rejects(add(funding));
          const request = { ...funding, action: 'request_funding', cents: grant.amount - 100 };
          await assert.rejects(add(request));
          mock.funds = 100;
          await assert.rejects(add(funding), /BANK_MISMATCH/);
          assert.equal(mock.deposits,0);
          await assert.rejects(add(request, admin));
          await assert.rejects(add({ ...request, cents: grant.amount }));
          const requests = await Promise.allSettled([add(request), add(request)]);
          assert.equal(requests.filter(r => r.status === 'fulfilled').length, 1);
          const recorded = (await active()).stripe;
          assert.equal(recorded.requestedShortfall, grant.amount - 100);
          assert.deepEqual(recorded.requestRecord.recipients,['finance']);
          assert.equal(recorded.requestRecord.id,(await active()).stripe.requestRecord.id);
          assert.equal((await current()).payment, 'NONE');
          mock.funds = 0;
          assert.equal(mock.deposits, 0);
          const deposits = await Promise.allSettled([add(funding), add(funding)]);
          assert.equal(deposits.filter((d) => d.status === 'fulfilled').length, 1);
          assert.equal(mock.deposits, 1);
          assert.equal((await active()).stripe.fundingState, 'confirmed');
          assert.equal(mock.transfers.length, 0);
          await api.run('finance', { id, version: version + 1, action: 'reserve' });
          const held = (await active()).stripe.position;
          assert.equal(held.reserved,grant.amount);
          assert.equal(held.available,500);
          mock.funds = 0;
          const init = { id, version: version + 2, action: 'initiate' };
          await assert.rejects(api.run('finance', init));
          const command = {
            ...init,
            stripeAuthorization: { leg: "transfer", confirmed: true, connection: (await active()).id },
          };
          await api.denied('reviewer', command);
          await assert.rejects(api.run('finance', command));
          assert.equal(mock.transfers.length, 0);
          mock.funds = grant.amount;
          mock.interval = 'daily';
          await assert.rejects(api.run('finance', command));
          assert.equal(mock.transfers.length, 0);
          mock.interval = 'manual';
          mock.recipientStatus = 'restricted';
          const blocked = await api.request((await api.issue('finance')).jwt, command);
          assert.equal(blocked.status, 409);
          assert.equal((await blocked.json()).reason, 'recipient_readiness');
          assert.equal(mock.transfers.length, 0);
          assert.equal((await current()).payment, 'RESERVED');
          mock.recipientStatus = 'active';
          const review={...command,stripeAuthorization:{...command.stripeAuthorization,leg:'review_rejection'}};
          const retry={...command,stripeAuthorization:{...command.stripeAuthorization,leg:'retry_transfer'}};
          if (sandboxOperator) {
            mock.legacy=true;
            await assert.rejects(api.run('finance',command));
            await assert.rejects(api.run('finance',review));
            await assert.rejects(api.run('finance',retry));
            assert.equal(mock.transfers.length,0);
            await close();
            grant.rejectedTransfer={request:'req_HostEvidence1',observed:new Date().toISOString(),
              group:mock.originalKey,destination:grant.account,platform:grant.platform,cents:grant.amount,
              currency:'usd',status:400,reason:'insufficient_capabilities_for_transfer'};
            registry=await open();
            local=createLocalClaims(lab.url, undefined, false, registry);
            api=await operatorLab(local,sandboxOperator);
            assert.equal((await active()).stripe.recovery.stage,'review');
            await assert.rejects(api.run('finance',retry));
            await api.run('finance',review);
            await assert.rejects(api.run('finance',review));
            assert.equal((await active()).stripe.recovery.stage,'rejected');
            assert.equal(mock.transfers.length,0);
          }
          mock.lost = 'transfers';
          await assert.rejects(api.run('finance',sandboxOperator?retry:command));
          assert.equal(mock.transfers.length, 1);
          assert.equal(mock.payouts.length, 0);
          await close();
          registry = await open();
          local = createLocalClaims(lab.url, undefined, false, registry);
          api = await operatorLab(local, sandboxOperator);
          await assert.rejects(add(funding));
          assert.equal(mock.deposits, 1);
          assert.equal((await active()).stripe.fundingState, 'confirmed');
          mock.connected = grant.amount;
          // A delayed index after a lost response must not authorize another attempt.
          mock.hideTransfer = true;
          await assert.rejects(api.run('finance',retry));
          await assert.rejects(api.run('finance',review));
          const missing = await api.request((await api.issue('finance')).jwt, { ...init, lookupOnly: true });
          assert.equal(missing.status, 409);
          assert.equal((await missing.json()).reason, 'transfer_not_located');
          await assert.rejects(api.run('finance', command));
          assert.equal(mock.transfers.length, 1);
          assert.equal(mock.payouts.length, 0);
          assert.equal((await current()).payment, 'RESERVED');
          mock.hideTransfer = false;
          await assert.rejects(api.run('finance', { ...init, lookupOnly: true }));
          assert.equal(mock.payouts.length, 0);
          await assert.rejects(api.run('finance', command));
          assert.equal(mock.payouts.length, 0);
          const payout = {...command,stripeAuthorization:{...command.stripeAuthorization,leg:'payout'}};
          const attempts = await Promise.allSettled([
            api.run('finance', payout),
            api.run('finance', payout),
          ]);
          assert.equal(attempts.filter((x) => x.status === 'fulfilled').length, 1);
          await assert.rejects(api.run('finance', command));
          const paid = await current();
          assert.equal(paid.payment, 'INITIATED');
          const settle = {
            id,
            version: paid.version,
            action: 'settle',
            confirmedCents: grant.amount,
            bankReference: paid.bankDispatch.reference,
          };
          await assert.rejects(api.run('finance', settle));
          mock.payouts[0].status = 'paid';
          await api.run('finance', settle);
          await worker.tick();
          await worker.tick();
          const settled = await current();
          assert.equal(settled.payment, 'SETTLED');
          const doc = settled.documents.find((d) => d.kind === '835');
          assert.equal(doc.summary.amount, grant.amount);
          await api.run('admin', {
            id,
            version: settled.version,
            action: 'acknowledge',
            documentId: doc.id,
            response: '999_ACCEPTED',
          });
          await api.run('finance', { id, version: (await current()).version, action: 'reconcile' });
          assert.equal((await current()).payment, 'RECONCILED');
          const audit = await lab.db.query(
            "SELECT employee_id FROM audit_events WHERE entity_id=$1 AND action='STRIPE_SINGLE_OPERATOR'", [id],
          );
          assert.deepEqual(audit.rows, sandboxOperator ? [{ employee_id: sandboxOperator }] : []);
          assert.equal((await snapshot()).ledger.balances.netPaid, grant.amount);
          assert.equal(mock.transfers.length, 1);
          assert.equal(mock.payouts.length, 1);
          assert.deepEqual(
            (await active()).stripe.events.map((e) => e.stage),
            ['sending', 'transferred', 'paying', 'pending', 'paid'],
          );
          console.log(scenario, 'offline Stripe transport verified through 835');
        } finally {
          await close();
        }
      }),
    );

async function browserFlow(api, batch, id, mock, current, worker, scenario, setup = false) {
  const { chromium } = await import('playwright');
  const { preview } = await import('vite');
  const viewer = await api.issue('finance');
  const browser = await chromium.launch();
  const web = await preview({
    configFile: false,
    root: 'apps/web',
    preview: {
      host: '127.0.0.1',
      port: 0,
      proxy: {
        '/api/': {
          target: new URL(api.endpoint).origin,
          configure(proxy) {
            proxy.on('proxyReq', (out) => out.setHeader('authorization', 'Bearer ' + viewer.jwt));
          },
        },
      },
    },
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(9000);
  page.on('pageerror',error=>console.error(error.message));
  const panel = page.getByRole('region', { name: 'Stripe sandbox payout' });
  const button = (name) => panel.getByRole('button', { name });
  async function capture(step) {
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 930 });
      if (step==='recovery' && width===320) {
        await page.getByRole('button',{name:'Claim actions',exact:true}).click();
        await page.getByRole('dialog',{name:'Claim actions'}).waitFor();
      }
      assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      if (process.env.SCOPE_SHOTS)
        await panel.screenshot({
          path: process.env.SCOPE_SHOTS + '/' + scenario + step + width + '.png',
        });
    }
  }
  try {
    if (setup) {
      await page.setViewportSize({ width: 1600, height: 950 });
      await page.goto('http://127.0.0.1:' + web.httpServer.address().port + '/runs?batch=' + batch + '&claim=' + id);
      await page.getByText('Payment on hold · Finance').waitFor();
      assert.equal(await page.locator('.claim-finance .payment-settings').count(), 0);
      await page.getByRole('link', {name:'Open payment configuration'}).click();
      const card = page.locator('.payment-settings');
      for (const width of [1600, 390]) {
        await page.setViewportSize({ width, height: 950 });
        if (width === 1600) await card.getByRole('button', {name: 'Check readiness'}).click();
        assert.equal(await card.getByRole('checkbox').count(), 0);
        await card.getByText(/Payment stays on hold/).waitFor();
        await card.getByText(/Bank verified/).waitFor();
        assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        if (process.env.SCOPE_SHOTS) await card.screenshot({path:process.env.SCOPE_SHOTS + '/' + scenario + 'ready' + width + '.png'});
      }
      await card.getByRole('button', {name:'Confirm verification'}).click();
      await card.getByText('Connection verified · Activation pending', {exact:true}).waitFor();
      await card.getByText('Payment on hold', {exact:true}).waitFor();
      await card.getByText(/Integration must activate it/).waitFor();
      await page.goto(new URL('/operations?tab=Claims&view=Integration',page.url()).href);
      const holds = page.getByRole('region', { name:'Payment connection queue' });
      await holds.getByText('Activate verified connection').waitFor();
      assert.match(await holds.innerText(), /Owner\s+Integration/);
      await holds.getByText(id.slice(0,8).toUpperCase(), {exact:true}).waitFor();
      for (const width of [320, 390, 1440]) {
        await page.setViewportSize({width, height:950});
        assert.ok(await holds.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      }
      assert.equal(mock.deposits + mock.transfers.length + mock.payouts.length, 0);
      return;
    }
    await page.goto(
      'http://127.0.0.1:' +
        web.httpServer.address().port +
        '/operations?tab=Payments&view=Finance&run=' +
        batch +
        '&claim=' +
        id,
    );
    if (previewOnly) {
      await button(/Request funding/).waitFor();
      console.log('Offline only', page.url(), id);
      const until = Date.now() + 235000;
      while (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        await worker.tick();
      }
      return;
    }
    const paymentUrl = page.url();
    await page.goto(new URL('/operations?tab=Payments&view=Finance', paymentUrl).href);
    await page.getByRole('searchbox', { name: 'Find approved claim' }).fill(id.toUpperCase());
    let reads = 0;
    await page.route('**/api/payment-integrations', route => {
      assert.equal(route.request().method(), 'GET');
      if (++reads === 1) return route.fulfill({status: 503, json: {}});
      return route.continue();
    });
    await page.locator('.finance-inbox a').click();
    await page.getByRole('heading', { name: 'Claim review', exact: true }).waitFor();
    await button(/Check payer balance/).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('claim'), id);
    assert.equal(reads, 2);
    await page.unroute('**/api/payment-integrations');
    await page.locator('.claim-tasks strong').filter({hasText: 'Finance'}).first().waitFor();
    assert.equal(await page.getByRole('link', { name: "My team's queue" }).count(), 0);
    await page.getByRole('button', { name: 'Audit trail', exact: true }).click();
    const setupHistory = page.locator('.payment-setup-audit');
    await setupHistory.locator('summary').click();
    await setupHistory.getByText('Finance · Readiness verified', {exact: true}).waitFor();
    await page.goto(paymentUrl);
    await button(/Check payer balance/).click();
    const automatic = scenario==='facility';
    if (automatic) {
      await panel.getByText('Funding request · $10,000.00').waitFor();
      assert.equal(mock.deposits,0);
      await button(/Review funding request/).click();
      await capture('refresh');
      await button(/Cancel/).click();
      await page.reload();
      await button(/Review funding request/).click();
      assert.equal(mock.deposits,0);
    } else {
      await button(/Request funding/).click();
      await panel.getByText(/Funding request recorded/).waitFor();
      assert.equal(mock.deposits, 0);
      await page.reload();
      await panel.getByText(/Funding request recorded/).waitFor();
      assert.equal(await button(/Request funding/).count(), 0);
      await button(/Fund test account/).click();
      await capture('fund');
      await button(/Cancel/).click();
      assert.equal(mock.deposits, 0);
      await button(/Fund test account/).click();
    }
    await button(/Confirm test funding/).click();
    if (automatic) {
      await panel.getByText(/Deposit unconfirmed/).waitFor();
      mock.delay = true;
      // Finance checks the original deposit automatically after a lost response.
      const read = await page.waitForResponse(r=>r.url().includes('/api/payment-integrations') &&
        r.request().method()==='POST' && r.request().postDataJSON().action==='balance');
      assert.ok(read.ok());
      assert.equal(mock.deposits,1);
      assert.equal(await button(/Review funding request/).count(),0);
      mock.delay = false;
      mock.pending = true;
      await button(/Check payer balance/).click();
      await panel.getByText(/Awaiting deposit clearance/).waitFor();
      assert.equal(await button(/Reserve /).count(),0);
      mock.pending = false;
      mock.disputed = true;
      await button(/Check payer balance/).click();
      await panel.getByText(/Deposit disputed/).waitFor();
      assert.equal(await button(/Reserve /).count(),0);
      mock.disputed = false;
      await button(/Check payer balance/).click();
    }
    await panel.getByText(/Test funding confirmed/).waitFor();
    assert.equal(mock.deposits, 1);
    assert.equal(mock.transfers.length, 0);
    await button(/Reserve /).click();
    await button(/Authorize/).waitFor();
    assert.ok(await button(/Authorize/).isDisabled());
    await capture('reserve');
    // A cleared deposit can leave the account after reservation. An existing
    // reservation is neither proof of cash nor a reason to reserve twice.
    const priorCash = mock.funds;
    mock.funds = (await current()).review.total - 100;
    if (automatic) mock.refund = priorCash-mock.funds;
    await panel.getByRole('checkbox').check();
    await button(/Check payer balance/).click();
    await panel.getByText(/short by .1.00/).waitFor();
    assert.equal(await button(/Authorize|Reserve /).count(),0);
    assert.equal((await current()).payment,'RESERVED');
    assert.equal(mock.transfers.length,0);
    assert.equal(mock.deposits,1);
    if (automatic) {
      await panel.getByText(/Deposit refund recorded/).waitFor();
      await panel.getByText('Funding request · $10,001.00').waitFor();
      await panel.getByText(/Above the .10,000.00 sandbox limit/).waitFor();
      await panel.getByText(/1.00 covers the shortfall/).waitFor();
      assert.equal(await button(/Review funding request/).count(),0);
    }
    await capture('shortfall');
    mock.funds = priorCash;
    await button(/Check payer balance/).click();
    await button(/Authorize/).waitFor();
    assert.ok(await button(/Authorize/).isDisabled());
    assert.equal(await panel.getByText(/Funding request ·/).count(),0);
    assert.equal(mock.deposits,1);
    await page.goto(new URL(`/runs?batch=${batch}&claim=${id}`, paymentUrl).href);
    await button(/Authorize/).waitFor();
    const fundingPanel = page.getByRole('region', { name: 'Payer funding' });
    await fundingPanel.getByText('Projected after transfer').waitFor();
    const expected = automatic ? new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format((1000000-(await current()).review.total)/100) : '$5.00';
    assert.equal(await fundingPanel.locator(':scope > dl dd').last().innerText(), expected);
    const visibleAmount = label => fundingPanel.locator(':scope > dl').getByText(label,{exact:true}).locator('..').locator('dd').innerText();
    assert.equal(await visibleAmount('Available for claims'),expected);
    assert.equal(await visibleAmount('Reserved for claims'),
      new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format((await current()).review.total/100));
    assert.equal(await page.locator('.local-claim-funding').count(),0);
    await fundingPanel.getByText('Funding breakdown').click();
    const breakdown = fundingPanel.locator('details');
    assert.equal(await breakdown.getByText('Reserved',{exact:true}).locator('..').locator('dd').innerText(),
      new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format((await current()).review.total/100));
    if (process.env.SCOPE_SHOTS) {
      for (const width of [390,1440]) {
        await page.setViewportSize({width,height:960});
        await fundingPanel.screenshot({path:process.env.SCOPE_SHOTS+'/'+scenario+'position'+width+'.png'});
        assert.ok(await fundingPanel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      }
    }
    await fundingPanel.getByText('Funding breakdown').click();
    await panel.getByRole('checkbox').check();
    mock.rejectOnce = scenario==='facility';
    await button(/Authorize .* transfer/).click();
    if (scenario==='facility') {
      await panel.getByText(/Original transfer rejected · req_…1234/).waitFor();
      assert.equal(mock.transfers.length+mock.payouts.length,0);
      assert.equal((await current()).payment,'RESERVED');
      const replacement=button(/Approve payment/);
      await replacement.waitFor();
      assert.ok(await replacement.isDisabled());
      // A new review must check the balance even when the previous snapshot
      // is still fresh. A failed check cannot expose the transfer action.
      let checks = 0;
      await page.route('**/api/payment-integrations', route => {
        const req = route.request();
        if (req.method() === 'POST' && req.postDataJSON().action === 'balance' && ++checks === 1)
          return route.fulfill({status: 503, json: {}});
        return route.continue();
      });
      await page.reload();
      const recheck = button(/Recheck payer balance/);
      await recheck.waitFor();
      assert.equal(await replacement.count(), 0);
      assert.equal(checks, 1);
      await recheck.click();
      await replacement.waitFor();
      assert.equal(checks, 2);
      assert.equal(mock.transfers.length + mock.payouts.length, 0);
      assert.ok(await replacement.isDisabled());
      await page.unroute('**/api/payment-integrations');
      await capture('recovery');
      await panel.getByRole('checkbox').check();
      await replacement.click();
    }
    const payout = button(/Authorize .* bank payout/);
    await payout.waitFor();
    assert.equal(mock.transfers.length, 1);
    assert.equal(mock.payouts.length, 0);
    assert.equal(await payout.isDisabled(),true);
    assert.equal((await current()).payment,'RESERVED');
    await panel.getByRole('checkbox').check();
    await payout.click();
    await button(/Check and record/).waitFor();
    assert.equal(await panel.getByText(/Payout confirmed paid/).count(), 0);
    assert.equal(await visibleAmount('Available for claims'), expected);
    assert.equal(await fundingPanel.getByText('Projected after transfer').count(), 0);
    mock.payouts[0].status = 'paid';
    await button(/Check and record/).click();
    await panel.getByText(/Review the linked/).waitFor();
    await worker.tick();
    await worker.tick();
    await page.reload();
    await panel.getByText(/Review the linked/).waitFor();
    await page.goto(paymentUrl);
    await panel.getByText(/Review the linked/).waitFor();
    await capture('settled');
    await page.goto(new URL('/operations?tab=Payments&view=Finance', paymentUrl).href);
    await page.getByRole('searchbox', { name: 'Find approved claim' }).fill(id);
    await page.getByLabel('Payment view', {exact:true}).selectOption('history');
    await page.locator('.finance-inbox a').filter({hasText:'Settled'}).click();
    await panel.getByText(/Offline test · Payout confirmed paid/).waitFor();
    assert.equal(await button(/Authorize/).count(), 0);
    assert.equal((await current()).payment, 'SETTLED');
    console.log(scenario, 'Finance UI test passed');
  } catch (e) {
    console.log((await page.locator('body').innerText()).slice(0, 1100));
    throw e;
  } finally {
    await browser.close();
    await web.close();
  }
}
