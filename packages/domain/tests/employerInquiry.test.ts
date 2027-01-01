import {test} from 'node:test';
import assert from 'node:assert/strict';
import {routeEmployerInquiry,rejectionReport,type InquiryClaim,type RejectedItem} from '@rez-claims/domain';

const group={organization:'A',group:'WAKE'};
const other={...group,organization:'B'};
const access={grants:[group],verifiedCaller:group};
const key={reference:'CLM-01'};
const row:InquiryClaim={...group,...key,id:'C',receipt:'R',revision:3,owner:'Finance'};
const open={...group,id:'Q',claim:'C',receipt:'R',opened:'2026-12-31T10:00:00Z'};

test('employer calls can prioritize an individual claim without a batch or rejection',()=>{
  for(const owner of ['Finance','Integration','Claims Review','Benefits','Operations',null] as const){
    const claim={...row,owner};
    const route=routeEmployerInquiry(access,key,[claim,{...claim,...other,id:'X'}],[]);
    assert.deepEqual(route,{claim:'C',receipt:'R',revision:3,owner:owner??'Operations',action:'OPEN'});
  }
  assert.deepEqual(routeEmployerInquiry(access,key,[row],[open]),{
    claim:'C',receipt:'R',revision:3,owner:'Finance',action:'FOLLOW_UP',inquiry:'Q',opened:open.opened});
  for(const history of [[open,open],[{...open,...other}],[{...open,receipt:'X'}]])
    assert.deepEqual(routeEmployerInquiry(access,key,[row],history),{action:'VERIFY_HISTORY',owner:'Operations'});
});

test('unverified, inaccessible and ambiguous calls disclose no claim identifiers',()=>{
  for(const verifiedCaller of [null,other,{...group,group:'X'}])
    assert.deepEqual(routeEmployerInquiry({...access,verifiedCaller},key,[row],[]),{action:'VERIFY_CALLER',owner:'Operations'});
  const second={...row,id:'D',receipt:'S'};
  for(const rows of [[],[{...row,...other}],[row,second],[row,{...second,receipt:'R'}]])
    assert.deepEqual(routeEmployerInquiry(access,key,rows,[]),{action:'VERIFY_RECEIPT',owner:'Operations'});
  assert.equal(routeEmployerInquiry(access,{...key,receipt:'S'},[row,second],[]).action,'OPEN');
});

test('batch grouping retains priority claims, deduplicates evidence and isolates receipt, envelope and employer',()=>{
  const item:RejectedItem={...group,partner:'FT',receipt:'R',level:'INTERCHANGE',position:'1',
    reason:'REUSED_CONTROL',claim:'C',acknowledgment:'TA1'};
  const rows=[item,item,{...item,claim:'D'},{...item,...other,claim:'X'},{...item,receipt:'S'},
    {...item,position:'2'},{...item,partner:'OTHER'},{...item,reason:'INVALID_HEADER',acknowledgment:null}];
  const report=rejectionReport([group],rows);
  assert.equal(report.length,5);
  assert.deepEqual(report[0]?.claims,['C','D']);
  assert.deepEqual(report[0]?.acknowledgments,['TA1']);
  assert.equal(report.at(-1)?.requiresReview,true);
  assert.deepEqual(rejectionReport([],rows),[]);
  assert.throws(()=>rejectionReport([group],[{...item,receipt:''}]),/INCOMPLETE_REJECTION_SCOPE/);
});
