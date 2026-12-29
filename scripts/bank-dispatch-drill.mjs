import { paymentRegister } from '@rez-claims/contracts';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { createLocalClaims } from '@rez-claims/db';
import { mockBank } from '@rez-claims/integrations';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';
import { browserSandbox } from './lab-db.mjs';

// The parent owns the bank. The child exits without learning whether the
// single submitted instruction was accepted. No credentials cross into the UI.
if (process.send) {
  const [{ url, command }] = await once(process, 'message');
  assert.match(
    url,
    /^postgresql:\/\/claims_local:claims_local_only@127\.0\.0\.1:\d+\/claims_drill_[a-f0-9]{32}$/,
  );
  const store = createLocalClaims(url, undefined, false, {
    kind: 'loopback-claims-bank',
    lookup: async () => null,
    availableCents: async () => 500000,
    async submit(payment) {
      process.send(payment);
      await once(process, 'message');
      process.exit(73);
    },
  });
  const api = await operatorLab(store);
  await api.run('finance', command);
  throw Error('Child unexpectedly completed dispatch');
} else
  await browserSandbox((lab) =>
    stage(
      lab,
      5,
      async ({ store, rows, ids, worker }) => {
        const bank = await mockBank();
        let visibility = 'unavailable', onBalance, onSubmit, onLookup;
        const connected = createLocalClaims(lab.url, undefined, false, {
          kind: 'loopback-claims-bank',
          async availableCents() {
            const cents = visibility === 'short' ? 0 : await bank.client.availableCents();
            onBalance?.();
            return cents;
          },
          async submit(payment) {
            try {
              return await bank.client.submit(payment);
            } finally {
              // The loopback bank drops its first response after accepting.
              onSubmit?.();
            }
          },
          async lookup(payment) {
            if (visibility === 'unavailable') throw Error('OFFLINE');
            if (visibility === 'delayed') return null;
            const record = await bank.client.lookup(payment);
            onLookup?.();
            if (visibility === 'conflict') return { ...record, outcome: 'REJECTED' };
            if (visibility === 'wrong') return { ...record, amountCents: 1 };
            return record;
          },
        });
        const api = await operatorLab(connected);
        try {
          const commands = [];
          for (const row of rows.slice(0, 3)) {
            await api.run('reviewer', { action: 'approve', id: row.id, version: row.version });
            await api.run('finance', { action: 'reserve', id: row.id, version: row.version + 1 });
            commands.push({ action: 'initiate', id: row.id, version: row.version + 2 });
          }
          const [lost, race, short] = commands;
          const child = fork(new URL(import.meta.url), [], { timeout: 30000 });
          const ended = once(child, 'exit');
          try {
            const submitted = once(child, 'message', { signal: AbortSignal.timeout(15000) });
            child.send({ url: lab.url, command: lost });
            const [payment] = await submitted;
            assert.deepEqual(payment, { clientReference: lost.id, amountCents: 12500 });
            const pending = await lab.db.query(
              'SELECT outcome FROM local_bank_dispatch WHERE claim_id=$1',
              [lost.id],
            );
            assert.deepEqual(pending.rows, [{ outcome: null }]);
            await assert.rejects(bank.client.submit(payment));
            assert.equal((await bank.client.lookup(payment)).state, 'ACCEPTED');
            child.send('exit');
            assert.deepEqual(await ended, [73, null]);
          } finally {
            if (child.exitCode === null && child.signalCode === null) child.kill();
            await ended;
          }
          const current = async (i) =>
            (await store.list(undefined, ids[i]))[0].claims.find((c) => c.id === rows[i].id);
          const pending = await current(0);
          assert.equal(pending.payment, 'RESERVED');
          assert.equal(pending.remit, 'NONE');
          assert.equal(pending.bankDispatch.state, 'PENDING');
          const financeAlerts = async () => store.alerts({ team: 'Finance', batch: ids[0] });
          assert.equal((await financeAlerts()).rows[0].kind, 'Bank confirmation pending');
          assert.equal(
            paymentRegister((await store.list(undefined, ids[0]))[0]).rows[0].issues,
            'Bank confirmation pending',
          );
          await assert.rejects(store.command(lost, 'finance'), /EMPLOYEE_EVIDENCE_REQUIRED/);
          const disconnected = await operatorLab(store);
          try {
            const signer = await disconnected.issue('finance');
            const response = await disconnected.request(signer.jwt, lost);
            assert.equal(response.status, 409);
            assert.equal((await response.json()).reason, 'bank_verification');
          } finally {
            disconnected.close();
          }
          for (visibility of ['unavailable', 'delayed', 'wrong', 'conflict']) {
            await assert.rejects(api.run('finance', lost), /command_conflict/);
            assert.deepEqual(await current(0), pending);
            assert.equal(bank.submissions(), 1);
          }
          visibility = 'normal';
          await assert.rejects(
            api.run('finance', { ...race, lookupOnly: true }),
            /command_conflict/,
          );
          assert.equal((await current(1)).bankDispatch, undefined);
          await api.run('finance', { ...lost, lookupOnly: true });
          assert.equal((await current(0)).bankDispatch.state, 'ACCEPTED');
          assert.equal((await financeAlerts()).total, 0);
          await assert.rejects(api.run('finance', lost), /command_conflict/);
          assert.equal(bank.submissions(), 1);
          const concurrent = await Promise.allSettled([
            api.run('finance', race),
            api.run('finance', race),
          ]);
          assert.equal(concurrent.filter((r) => r.status === 'fulfilled').length, 1);
          assert.equal(bank.submissions(), 2);
          visibility = 'short';
          await assert.rejects(api.run('finance', short), /command_conflict/);
          assert.equal((await current(2)).payment, 'RESERVED');
          assert.equal(
            (await lab.db.query('SELECT count(*)::int n FROM local_bank_dispatch')).rows[0].n,
            2,
          );
          visibility = 'normal';
          const before = await current(2);
          const interrupted = await api.issue('finance');
          onBalance = interrupted.revoke;
          assert.equal((await api.request(interrupted.jwt, short)).status, 401);
          onBalance = undefined;
          assert.deepEqual(await current(2), before);
          assert.equal(bank.submissions(), 2);
          assert.equal((await store.audit({search:interrupted.employeeId})).rows.length, 0);
          const sent = await api.issue('finance');
          onSubmit = sent.revoke;
          assert.equal((await api.request(sent.jwt, short)).status, 401);
          onSubmit = undefined;
          assert.equal((await current(2)).bankDispatch.state, 'ACCEPTED');
          await assert.rejects(api.run('finance', short), /command_conflict/);
          assert.equal(bank.submissions(), 3);
          await worker.tick();
          await worker.tick();
          for (const i of [0, 1, 2]) {
            const claim = await current(i);
            assert.equal(claim.payment, 'INITIATED');
            assert.equal(claim.events.filter((e) => e.action === 'INITIATE').length, 1);
            assert.equal(claim.documents.filter((d) => d.kind === '835' && d.sent).length, 1);
            assert.equal(
              (await store.audit({ search: claim.id })).rows.filter(
                (e) => e.action === 'BANK_DISPATCH_AUTHORIZED',
              ).length,
              1,
            );
          }
          assert.equal(bank.submissions(), 3);
          assert.equal(await bank.client.availableCents(), 462500);
          await assert.rejects(
            lab.db.query('UPDATE local_bank_dispatch SET amount=1 WHERE claim_id=$1', [lost.id]),
            /immutable/,
          );
          const initiated = await current(1);
          const settle = {
            action: 'settle', id: race.id, version: initiated.version, confirmedCents: 12500,
            bankReference: initiated.bankDispatch.reference,
          };
          bank.settle(race.id);
          visibility = 'conflict';
          await assert.rejects(api.run('finance', settle), /command_conflict/);
          assert.deepEqual(await current(1), initiated);
          visibility = 'normal';
          // A refreshed workspace may replace the selected employee while a
          // bank lookup is in flight. Attribution belongs to the original signer.
          const signer = (await api.issue('finance')).employeeId;
          const replacement = (await api.issue('finance')).employeeId;
          const actor = { role: 'finance', employeeId: signer };
          await assert.rejects(connected.command(settle, 'finance', actor, async () => false), /SERVICE_DENIED/);
          assert.deepEqual(await current(1), initiated);
          onLookup = () => { actor.employeeId = replacement; };
          await connected.command(settle, 'finance', actor);
          assert.equal(actor.employeeId, replacement);
          const postingActor = async action => (await lab.db.query(
            "SELECT employee_id FROM audit_events WHERE entity='local_claim' AND entity_id=$1 AND action=$2",
            [race.id, action],
          )).rows;
          assert.deepEqual(await postingActor('SETTLE'), [{ employee_id: signer }]);
          onLookup = undefined;
          await api.run('finance', settle);
          const settled = await current(1);
          assert.equal(settled.payment, 'SETTLED');
          assert.equal(settled.events.filter(e => e.action === 'SETTLE').length, 1);
          assert.equal(settled.documents.filter(d => d.kind === '835').length, 1);
          bank.returnFunds(race.id);
          const response = await bank.client.lookup({ clientReference: race.id, amountCents: 12500 });
          const reversal = {
            action: 'return_payment', id: race.id, version: settled.version, reference: response.returnReference,
          };
          await assert.rejects(connected.operate(reversal, actor, async () => false), /SERVICE_DENIED/);
          assert.deepEqual(await current(1), settled);
          const selection = { ...reversal };
          actor.employeeId = signer;
          onLookup = () => {
            actor.employeeId = replacement;
            selection.id = lost.id;
          };
          await connected.operate(selection, actor);
          assert.equal(selection.id, lost.id);
          assert.equal(actor.employeeId, replacement);
          onLookup = undefined;
          await connected.operate(reversal, { role: 'finance', employeeId: signer });
          assert.deepEqual(await postingActor('PAYMENT_RETURNED'), [{ employee_id: signer }]);
          assert.equal((await current(1)).events.filter(e => e.action === 'PAYMENT_RETURNED').length, 1);
          assert.equal((await current(1)).documents.filter(d => d.kind === '835').length, 1);
          // Even a second identical authorization invalidates the bank history.
          await lab.db.query(
            `INSERT INTO audit_events (entity,entity_id,action,actor,employee_id,employee_role)
             SELECT entity,entity_id,action,actor,employee_id,employee_role FROM audit_events
             WHERE entity_id=$1 AND action='BANK_DISPATCH_AUTHORIZED'`,
            [lost.id],
          );
          assert.equal((await current(0)).bankIssue, true);
          assert.equal((await current(1)).bankIssue, undefined);
          assert.match(
            paymentRegister((await store.list(undefined, ids[0]))[0]).rows[0].issues,
            /Check bank history/,
          );
          assert.equal(bank.submissions(), 3);
          // A caller can reuse a selection object while the bank checks
          // funds. Authorization, reply and audit must stay on one claim.
          {
            const pair = rows.slice(3);
            const [original, next] = pair;
            for (const item of pair) {
              await api.run('reviewer', { action: 'approve', id: item.id, version: item.version });
              await api.run('finance', { action: 'reserve', id: item.id, version: item.version + 1 });
            }
            const selection = { action: 'initiate', id: original.id, version: original.version + 2 };
            const actor = { role: 'finance', employeeId: (await api.issue('finance')).employeeId };
            const signer = actor.employeeId;
            const alternate = await api.issue('finance');
            const separate = await mockBank();
            const session = createLocalClaims(lab.url, undefined, false, {
              kind: 'loopback-claims-bank',
              async availableCents() {
                actor.employeeId = alternate.employeeId;
                Object.assign(selection, { id: next.id, version: next.version + 2 });
                return separate.client.availableCents();
              },
              lookup: payment => separate.client.lookup(payment),
              submit: payment => separate.client.submit(payment),
            });
            try {
              await session.command(selection, 'finance', actor);
              assert.equal(selection.id, next.id);
              const result = await lab.db.query(
                'SELECT claim_id, outcome FROM local_bank_dispatch WHERE claim_id IN ($1, $2)',
                [original.id, next.id],
              );
              assert.deepEqual(result.rows, [{ claim_id: original.id, outcome: 'ACCEPTED' }]);
              const approvals = await lab.db.query(
                "SELECT entity_id, employee_id FROM audit_events WHERE action='BANK_DISPATCH_AUTHORIZED' AND entity_id IN ($1,$2)",
                [original.id, next.id],
              );
              assert.deepEqual(approvals.rows, [{ entity_id: original.id, employee_id: signer }]);
              assert.equal(separate.submissions(), 1);
            } finally {
              await session.close();
              separate.close();
            }
          }
          console.log(
            'Process loss, unavailable, delayed and mismatched replies, concurrent initiation and funds recovery passed. Three claims, three submissions and three 835s.',
          );
        } finally {
          api.close();
          await connected.close();
          bank.close();
        }
      },
      'INITIATION',
    ),
  );

if (!process.send) {
  await import('./payment-routing-drill.mjs');
  await import('./payment-setup-drill.mjs');
  await import('./payment-runtime-drill.mjs');
}
