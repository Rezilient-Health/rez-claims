import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  paymentChecks, paymentReadiness, setupChecklist, SetupAdvice, SetupQuestion,
  type PaymentSetupBoard,
} from '@rez-claims/contracts';

const row: PaymentSetupBoard[number] = {
  id: randomUUID(), organization: 'SYN-PRIVATE', destination: '•••• 0000',
  provider: 'sandbox-bank', account: randomUUID(), profileRevision: 'b'.repeat(64),
  revision: 4, status: 'tested', available: true, current: false, independent: true,
  environment: 'sandbox', capabilities: paymentChecks.map(([key]) => key), history: [],
};

test('setup handoff offers the next action only to its owner', () => {
  for (const [status, admin, finance] of [
    ['new','connect',null], ['connected','test',null], ['failed','test',null],
    ['tested',null,'verify'], ['verified','select',null], ['selected',null,null],
    ['disabled','reconnect',null],
  ] as const) {
    for (const [viewer, expected] of [['admin',admin],['finance',finance]] as const) {
      const evidence = paymentReadiness({...row, status}, viewer);
      assert.equal(evidence.action, expected);
      assert.ok(setupChecklist(evidence).length >= 2);
      if (expected === 'verify' || expected === 'select') {
        const conflict = paymentReadiness({...row, status, independent:false}, viewer);
        assert.equal(conflict.action, null);
        assert.match(setupChecklist(conflict).join(' '), /Another/);
      }
    }
  }
});

test('unavailable and incomplete banks require Integration, never Finance verification', () => {
  for (const change of [
    {available:false},
    ...row.capabilities.map(key => ({capabilities:row.capabilities.filter(value => value !== key)})),
  ]) {
    const evidence = paymentReadiness({...row, ...change}, 'finance');
    assert.equal(evidence.owner, 'admin');
    assert.equal(evidence.action, null);
    assert.match(setupChecklist(evidence).join(' '), /on hold/);
  }
});

test('diagnostic input excludes identifiers and output cannot confirm a command', () => {
  const packet = JSON.stringify(paymentReadiness(row,'finance'));
  for (const field of [row.organization,row.destination,row.provider,row.id,row.account,row.profileRevision])
    assert.ok(!packet.includes(field));
  assert.equal(SetupQuestion.safeParse(row).success, false);
  assert.equal(SetupAdvice.safeParse({first:'scope',finding:'unconfirmed',confirmed:true}).success,false);
  assert.equal(SetupAdvice.safeParse({first:'select',finding:'unconfirmed'}).success,false);
  assert.equal(SetupAdvice.safeParse({first:'scope',finding:'approved'}).success,false);
});
