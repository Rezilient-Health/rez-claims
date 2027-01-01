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

test('pending reassessment keeps independent evidence checks visible until each clears', () => {
  const held = { ...claim, claim: 'HELD', payment: 'NONE', remit: 'NONE', docs: [],
    reasons: ['ZERO_PAY_REVIEW'], reassessmentPending: true };
  const disputed = { ...held, submissionIssue: true, comparisonIssue: true };
  for (const row of [disputed, { ...disputed, documents: [], updates: [], events: [] }]) {
    assert.deepEqual(exceptionTeams(row), ['Operations', 'Reviewer']);
    assert.equal(exceptionAction(row, 'Operations').title, 'Verify prior comparison');
    assert.equal(exceptionAction(row, 'Reviewer').title, 'Reassess prior claim');
    assert.deepEqual(claimTasks({ ...row, comparisonIssue: false }).map(t => t.title),
      ['Check original 837', 'Reassess prior claim']);
    assert.deepEqual(claimTasks({ ...row, referenceIssues: ['SUBMISSION_MISMATCH'] }).map(t => t.title),
      ['Verify prior comparison', 'Reassess prior claim', 'Verify original 837']);
  }
  assert.deepEqual(exceptionTeams(held), ['Reviewer']);
  assert.equal(claimTasks({ ...held, reassessmentPending: false })[0].title, 'Investigate hold');
});

test('role checklists follow the active payment and exchange tasks independently', async () => {
  const { taskDecision } = await import('../apps/web/src/claimTasks.ts');
  const { inventory } = await import('./scenario-inventory.mjs');
  const library = new Map(inventory().decisions.map(row => [row.key, row.owner]));
  for (const [payment, remit, expected] of [
    ['NONE', 'NONE', ['local/reserve']],
    ['AWAITING_FUNDS', 'NONE', ['local/replenish']],
    ['RESERVED', 'NONE', ['local/review_payout']],
    ['INITIATED', 'SENT', ['local/acknowledge', 'local/settle']],
    ['SETTLED', 'ACKNOWLEDGED', ['local/reconcile']],
    ['RECONCILED', 'ACKNOWLEDGED', []],
  ]) {
    const tasks = claimTasks({ ...claim, payment, remit, docs: [] });
    assert.deepEqual(tasks.map(taskDecision).filter(Boolean), expected);
    for (const t of tasks.filter(taskDecision)) {
      assert.equal(library.get(taskDecision(t)), t.team === 'admin' ? 'Operations' : 'Finance');
      assert.equal(taskDecision({ ...t, setup: true }), undefined);
      assert.equal(taskDecision({ ...t, team: 'reviewer' }), undefined);
    }
  }
});

test('only the matching active payment route releases a new reservation to Finance', async () => {
  const { setupHold, routeTasks } = await import('../apps/web/src/paymentRouting.ts');
  const { taskDecision } = await import('../apps/web/src/claimTasks.ts');
  const approved = { ...claim, payment: 'NONE', remit: 'NONE', docs: [] };
  const active = { account: 'payer', id: 'bank', provider: 'sandbox-bank', current: true,
    status: 'selected', available: true, capabilities: ['funding','claimPayouts','lookup','settlement','returns'] };
  const stripe = { ...active, provider: 'stripe-connect-test', stripe: { claim: 'other', enabled: true } };
  const hold = rows => setupHold(rows, 'payer', claim.id);
  for (const board of [[], [{ ...active, account: 'other' }], [{ ...stripe, current: false }]]) {
    const missing = hold(board);
    assert.equal(missing.connection, null);
    assert.match(missing.url, /section=onboarding/);
    assert.equal(missing.owner, 'Integration');
    const [blocked] = routeTasks(claimTasks(approved), missing);
    assert.equal(blocked.team, 'admin');
    assert.equal(taskDecision(blocked), undefined);
  }
  assert.equal(hold([stripe]).title, 'Review payment routing');
  assert.equal(hold([{ ...active, available: false }]).owner, 'Integration');
  for (const status of ['new','connected','failed','disabled','tested','verified']) {
    const pending = hold([{ ...active, current: false, status }]);
    assert.equal(pending.owner, status === 'tested' ? 'Finance' : 'Integration');
    assert.equal(taskDecision(routeTasks(claimTasks(approved), pending)[0]), undefined);
  }
  assert.equal(hold([active]), undefined);
  assert.equal(taskDecision(routeTasks(claimTasks(approved), hold([active]))[0]), 'local/reserve');
  const reserved = claimTasks({ ...approved, payment: 'RESERVED' });
  assert.deepEqual(routeTasks(reserved, hold([])), reserved);
});

test('unresolved evidence stays actionable even on settled and reconciled claims', async () => {
  const { investigationStep } = await import('../apps/web/src/claimTasks.ts');
  for (const payment of ['RESERVED', 'INITIATED', 'SETTLED', 'RECONCILED']) {
    for (const issue of ['missingBatchApproval', 'missingPaymentActor', 'approvalAuditIssue']) {
      const tasks = claimTasks({ ...claim, payment, remit: 'ACKNOWLEDGED', docs: [], [issue]: true });
      assert.equal(tasks[0].team, 'finance');
      assert.match(investigationStep(tasks[0].title, []), /approval/);
      assert.equal(tasks.some(t => t.stage === 'Complete'), false);
    }
  }
  const held = { ...claim, claim: 'HELD', payment: 'NONE', remit: 'NONE', docs: [],
    reasons: ['CODE_NOT_ON_SCHEDULE', 'PRICING_REQUIRED'] };
  for (const escalated of [false, true]) {
    const [task] = claimTasks({ ...held, escalated, owner: escalated ? 'PRICING' : null });
    assert.equal(task.team, escalated ? 'pricing' : 'reviewer');
    assert.match(investigationStep(task.title, held.reasons), /unpaid/);
    const [first] = claimTasks({ ...held, escalated, referenceIssues: ['SUBMISSION_MISMATCH'] });
    assert.match(investigationStep(first.title, held.reasons), /archived 837/);
  }
  assert.equal(investigationStep('Investigate hold', ['ZERO_PAY_REVIEW']), undefined);
});

test('recovery routes preserve internal holds and distinguish clearinghouse and source corrections',async()=>{
  const {recoveryPaths}=await import('../apps/web/src/recoveryPaths.ts');
  const forRow=(input)=>claimTasks({...claim,...input}).flatMap(t=>recoveryPaths(t,input.reasons??[]));
  for(const code of ['INVALID_ISA','REUSED_CONTROL','EXACT_DUPLICATE']){
    const [path]=forRow({claim:'REJECTED',docs:[],reasons:[code]});
    assert.equal(path.partner,code==='EXACT_DUPLICATE'?undefined:'FinThrive');
  }
  const missing=forRow({claim:'HELD',docs:[],reasons:['CODE_NOT_ON_SCHEDULE','PRICING_REQUIRED']});
  assert.equal(missing.length,2);
  assert.equal(missing[0].partner,undefined);
  assert.equal(missing[1].partner,'WakeMed');
  assert.match(missing[1].next,/only if/i);
  const audit=forRow({approvalAuditIssue:true,auditReferredAt:'2026-12-30',docs:[]});
  assert.equal(audit.length,1);
  assert.equal(audit[0].partner,undefined);
  const parallel=forRow({payment:'INITIATED',remit:'SENT',docs:[{kind:'835',state:'Sent'}]});
  assert.deepEqual(parallel.map(p=>p.partner),['FinThrive','Bank']);
  assert.deepEqual(forRow({payment:'RECONCILED',remit:'ACKNOWLEDGED',docs:[]}),[]);
});

test('archive and acknowledgment holds start with internal recovery before partner follow-up', async () => {
  const {recoveryPaths} = await import('../apps/web/src/recoveryPaths.ts');
  for (const title of ['Verify original 837', 'Check original 837', 'Verify acknowledgment', 'Verify 999 acceptance']) {
    const paths = recoveryPaths({title, team:'admin', stage:'Intake'}, []);
    assert.deepEqual(paths.map(p=>p.partner), [undefined, 'FinThrive']);
    assert.match(paths[0].escalation, /Operations/);
    assert.match(paths[1].request, /Do not resubmit|Do not retransmit/i);
  }
});

import { TransactionQuery, transactionReport, transactionOwner } from '@rez-claims/contracts';
test('organization and UTC date filters keep each payment stage and net only money movements', () => {
  const row = {id:'txn', claim:'one', batch:'a', organization:'SYN-A', payer:'WakeMed',
    groupId:'SYN-1', kind:'PAYMENT_SETTLED', processedAt:'2026-12-31T00:00:00.000Z',cents:12500};
  const q = {org:transactionOwner(row).key, from:'2026-12-31', through:'2026-12-31', stage:''};
  const rows = [row,{...row,kind:'PAYMENT_RESERVED'},{...row,kind:'PAYMENT_INITIATED'},
    {...row,organization:'SYN-B',claim:'outside'},{...row,processedAt:'2027-01-01T00:00:00.000Z'},
    {...row,processedAt:'2026-12-30T23:59:59.999Z'}];
  const report=transactionReport(rows,q);
  assert.equal(report.net,12500);
  assert.equal(report.rows.length,3);
  assert.doesNotMatch(report.csv,/outside/);
  assert.equal(transactionReport([...rows,{...row,kind:'PAYMENT_RETURNED'}],q).net,0);
  assert.equal(transactionReport(rows,{...q,stage:'PAYMENT_INITIATED'}).net,0);
  assert.equal(transactionReport([{...row,discrepancy:true}],q).csv,null);
  assert.equal(TransactionQuery.safeParse({...q,from:'2027-01-01'}).success,false);
  assert.equal(transactionOwner({}).key,'unassigned');
});

import { ledgerGaps } from '@rez-claims/contracts';
test('ledger evidence separates claim settlement from shared funding problems', () => {
  const ledger = { issues: [
    {claim:'one', kind:'PAYMENT_SETTLED', gap:'SETTLEMENT_REFERENCE'},
    {claim:null, kind:'FUNDING_RECEIVED', gap:'SHORTFALL_ACTOR'},
    {claim:'two', kind:'PAYMENT_RESERVED'},
  ] };
  assert.deepEqual(ledgerGaps(ledger,'one'), ['SETTLEMENT_REFERENCE','SHORTFALL_ACTOR']);
  assert.deepEqual(ledgerGaps(ledger,'two'), ['SHORTFALL_ACTOR']);
  assert.deepEqual(ledgerGaps(null,'one'), []);
});

import { stripeStages } from '../apps/web/src/stripeStages.ts';
test('Stripe pipeline uses one current stage per claim and requires bank and ledger proof',()=>{
  const row={id:'c',batch:'b',claim:'APPROVED',payment:'RESERVED',amount:12500};
  const stripe={bound:true,offline:false,claim:'c',amount:12500,events:[],schedule:'s',payer:'p'};
  const route={account:'b',id:'k',organization:'o',provisionedGroup:'g',provider:'stripe-connect-test',stripe};
  const entry={claim:'c',batch:'b',adapter:route.provider,connection:'k',organization:'o',groupId:'g',schedule:'s',payer:'p',cents:12500};
  const entries=[{...entry,kind:'PAYMENT_RESERVED'}];
  const stage=()=>stripeStages([row],[route],entries)[0]?.stage;
  assert.equal(stage(),'waiting');
  stripe.recovery={stage:'rejected',request:'req_…abcd'};
  assert.equal(stage(),'review');
  delete stripe.recovery;
  stripe.events.push({stage:'sending',reference:null});
  assert.equal(stage(),'review');
  for (const [state,reason] of [
    ['review',/Match the Stripe rejection/],
    ['rejected',/Transfer rejected/],
    ['retrying',/without resending/],
    ['retry_rejected',/Integration must reconcile/],
  ]) {
    stripe.recovery={stage:state,request:'req_…abcd'};
    const [item]=stripeStages([row],[route],entries);
    assert.equal(item.stage,'review');
    assert.match(item.reason,reason);
  }
  stripe.events.push({stage:'transferred',reference:'tr_…abcd'});
  assert.equal(stage(),'review');
  delete stripe.recovery;
  assert.equal(stage(),'transferred');
  stripe.events.push({stage:'paying'},{stage:'pending',reference:'po_…abcd'});
  assert.equal(stage(),'transferred');
  stripe.events.push({stage:'paid',reference:'po_…abcd'});
  assert.equal(stage(),'paid');
  entries.push({...entry,kind:'PAYMENT_INITIATED'},{...entry,kind:'PAYMENT_SETTLED',bankReference:'ref'});
  assert.equal(stage(),'review');
  row.payment='SETTLED';
  row.dispatchOutcome='PENDING';
  assert.equal(stage(),'review');
  row.dispatchOutcome='ACCEPTED';
  assert.equal(stage(),'settled');
  row.payment='RECONCILED';
  assert.equal(stage(),'settled');
  for(const change of [{discrepancy:true},{cents:1},{connection:'wrong'},{groupId:'other'},{bankReference:null}]){
    assert.equal(stripeStages([row],[route],[...entries.slice(0,2),{...entries[2],...change}])[0].stage,'review');
  }
  assert.equal(stripeStages([row],[route,route],entries)[0].stage,'review');
  assert.deepEqual(stripeStages([{...row,batch:'other'}],[route],entries),[]);
  assert.deepEqual(stripeStages([row],[{...route,stripe:{...stripe,offline:true}}],entries),[]);
  assert.equal(stripeStages([{...row,returned:true}],[route],entries)[0].stage,'review');
  stripe.events.push({stage:'failed'});
  assert.equal(stage(),'review');
});

import { journalStages } from '../apps/web/src/stripeStages.ts';
test('Finance records count each approved claim once and isolate disputed settlements',()=>{
  const claim={claim:'APPROVED',batch:'run',amount:12500};
  const rows=['NONE','RESERVED','INITIATED','SETTLED','RECONCILED'].map((payment,i)=>({...claim,id:String(i),payment}));
  const entries=rows.flatMap((row,i)=>['PAYMENT_RESERVED','PAYMENT_INITIATED','PAYMENT_SETTLED'].slice(0,i)
    .map(kind=>({kind,batch:'run',claim:row.id,cents:12500})));
  assert.deepEqual(journalStages(rows,entries).map(r=>r.stage),['waiting','reserved','initiated','settled','settled']);
  rows[4].approvalAuditIssue=true;
  rows[1].dispatchOutcome='PENDING';
  assert.deepEqual(journalStages(rows,entries).map(r=>r.stage),['waiting','review','initiated','settled','review']);
  assert.equal(journalStages([rows[3]],[])[0].stage,'review');
  assert.equal(journalStages([{...rows[2],claim:'REJECTED'}],entries).length,0);
});

test('closing a duplicate review requires the current rejected claim and the same verified prior receipt link',()=>{
  const row={...claim,claim:'REJECTED',payment:'NONE',remit:'NONE',docs:[],reasons:['EXACT_DUPLICATE'],
    receipt:'receipt',version:3,duplicateOf:'original',exchangeReferrals:[{
      issue:'REJECTION',stage:'DUPLICATE_CONFIRMED',receipt:'receipt',version:3,document:null,priorClaim:'original'
    }]};
  assert.deepEqual(claimTasks(row),[{stage:'Complete',team:null,title:'Duplicate review complete'}]);
  for(const change of [{receipt:'other'},{version:4},{duplicateOf:undefined},{duplicateOf:'other'},
    {payment:'RESERVED'},{reasons:['REUSED_CONTROL']},{submissionIssue:true},{acknowledgmentIssue:true},
    {referenceIssues:['SUBMISSION_MISMATCH']},{remit:'SENT'},{docs:[{kind:'835',state:'Sent'}]}]){
    const [task]=claimTasks({...row,...change});
    assert.equal(task.team,'admin',JSON.stringify(change));
    assert.notEqual(task.stage,'Complete');
  }
});
