import assert from 'node:assert/strict';
import test from 'node:test';
import { claimTasks, localLedgerHold } from '../apps/web/src/claimTasks.ts';

const claim = {
  id: 'first', claim: 'APPROVED', payment: 'SETTLED', remit: 'READY',
  docs: [{ kind: '835', state: 'Queued' }],
};
const finance = { stage: 'Payment', team: 'finance', title: 'Verify run ledger' };

test('a claim posting dispute blocks publication but another claim can still deliver', () => {
  assert.deepEqual(claimTasks({ ...claim, ledgerIssue: true }), [finance]);
  assert.deepEqual(claimTasks({ ...claim, ledgerWait: true }), [
    finance, { stage: 'Remittance', team: 'automation', title: 'Publish 835' },
  ]);
});

test('Finance and Operations retain separate tasks after a disputed payment and a rejected 835', () => {
  assert.deepEqual(claimTasks({ ...claim, remit: 'REJECTED', ledgerIssue: true }), [
    finance, { stage: 'Remittance', team: 'admin', title: 'Investigate rejected 835' },
  ]);
  assert.equal(claimTasks({ ...claim, claim: 'REVIEW', ledgerIssue: true })[0].team, 'reviewer');
});

test('a run hold preserves completed sibling claims and their original return workflow', () => {
  const batch = { ledger: { entries: 6, reconstructed: 0, balances: null, issues: [{ claim: 'other' }] } };
  const local = { ...claim, events: [] };
  assert.equal(localLedgerHold(local, batch), 'run');
  const completed = { ...local, payment: 'RECONCILED' };
  assert.equal(localLedgerHold(completed, batch), undefined);
  assert.equal(localLedgerHold({ ...local, events: [{ action: 'PAYMENT_RETURNED' }] }, batch), undefined);
  assert.equal(localLedgerHold({ ...completed, id: 'other' }, batch), 'posting');
  batch.ledger.issues[0].claim = null;
  assert.equal(localLedgerHold(completed, batch), 'posting');
});
