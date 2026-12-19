import assert from 'node:assert/strict';
import test from 'node:test';
import { claimTasks, exceptionTeams, exceptionAction, localLedgerHold } from '../apps/web/src/claimTasks.ts';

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


test('exception filters expose both handoffs and keep the selected team on its own task', () => {
  const shared = { ...claim, returned: true, remit: 'SENT', pendingReply: true,
    docs: [{ kind: '835', state: 'Sent' }] };
  assert.deepEqual(exceptionTeams(shared), ['Operations', 'Finance']);
  assert.equal(exceptionAction(shared, 'Finance').title, 'Follow up on return');
  assert.equal(exceptionAction(shared, 'Operations').title, 'Confirm archived 835 reply');
  assert.equal(exceptionAction({ ...shared, pendingReply: false }, null).team, 'finance');
  assert.deepEqual(exceptionTeams({ ...shared, remit: 'ACKNOWLEDGED', pendingReply: false }), ['Finance']);
});

test('escalations change team after a transfer and a return, with evidence checks counted once', () => {
  const held = { ...claim, claim: 'HELD', reasons: ['ZERO_PAY_REVIEW'], escalated: true, owner: 'PRICING', docs: [] };
  assert.deepEqual(exceptionTeams(held), ['Pricing']);
  assert.deepEqual(exceptionTeams({ ...held, owner: 'BENEFITS' }), ['Benefits']);
  assert.deepEqual(exceptionTeams({ ...held, escalated: false, owner: 'REVIEWER' }), ['Reviewer']);
  assert.deepEqual(exceptionTeams({ ...held, acknowledgmentIssue: true, referenceIssues: ['SUBMISSION_MISMATCH'] }), ['Operations']);
});
